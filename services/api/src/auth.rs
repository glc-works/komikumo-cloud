use std::collections::HashMap;
use std::sync::Arc;
use std::time::{Duration, Instant};

use axum::http::HeaderMap;
use jsonwebtoken::{decode, decode_header, jwk::JwkSet, Algorithm, DecodingKey, Validation};
use serde::Deserialize;
use tokio::sync::RwLock;

#[derive(Debug, Clone)]
pub struct ActorIdentity {
    pub sub: String,
    pub handle: String,
}

#[derive(Debug, Clone)]
pub struct OidcConfig {
    pub jwks_url: Option<String>,
    pub issuer: Option<String>,
    pub audience: Option<String>,
    pub userinfo_url: Option<String>,
    pub allow_dev_bearer: bool,
}

impl OidcConfig {
    pub fn from_env() -> Self {
        let jwks_url = std::env::var("GLC_OIDC_JWKS_URL")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let issuer = std::env::var("GLC_OIDC_ISSUER")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let audience = std::env::var("GLC_OIDC_AUDIENCE")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let userinfo_url = std::env::var("GLC_OIDC_USERINFO_URL")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .or_else(|| {
                issuer
                    .as_deref()
                    .map(|iss| format!("{}/oauth/userinfo", iss.trim_end_matches('/')))
            });
        let allow_dev_bearer = match std::env::var("ALLOW_DEV_BEARER_AUTH") {
            Ok(v) => matches!(v.to_lowercase().as_str(), "1" | "true" | "yes"),
            Err(_) => false,
        };
        Self {
            jwks_url,
            issuer,
            audience,
            userinfo_url,
            allow_dev_bearer,
        }
    }

    #[cfg(test)]
    pub fn dev_only() -> Self {
        Self {
            jwks_url: None,
            issuer: None,
            audience: None,
            userinfo_url: None,
            allow_dev_bearer: true,
        }
    }
}

struct CachedJwks {
    jwks: JwkSet,
    fetched_at: Instant,
}

#[derive(Clone)]
struct CachedHandle {
    handle: String,
    fetched_at: Instant,
}

#[derive(Clone)]
pub struct AuthVerifier {
    config: OidcConfig,
    http: reqwest::Client,
    cache: Arc<RwLock<Option<CachedJwks>>>,
    last_refresh_attempt: Arc<RwLock<Option<Instant>>>,
    handle_cache: Arc<RwLock<HashMap<String, CachedHandle>>>,
}

#[derive(Debug, Deserialize)]
struct OidcClaims {
    sub: String,
    #[serde(default)]
    preferred_username: Option<String>,
    #[serde(default)]
    name: Option<String>,
}

#[derive(Debug, Deserialize)]
struct UserinfoResponse {
    #[serde(default)]
    preferred_username: Option<String>,
    #[serde(default)]
    name: Option<String>,
}

fn short_sub_prefix(sub: &str) -> String {
    sub.chars().take(8).collect()
}

fn sanitize_handle(raw: Option<String>, sub: &str) -> String {
    let cleaned = raw
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .map(|s| {
            // Strip email domain when preferred_username is an email address (e.g. dexa@glmail.id -> dexa)
            let local = s.split('@').next().unwrap_or(&s);
            local
                .chars()
                .filter(|c| c.is_alphanumeric() || matches!(c, '_' | '-' | '.'))
                .take(32)
                .collect::<String>()
        })
        .filter(|s| !s.is_empty());
    cleaned.unwrap_or_else(|| format!("reader_{}", short_sub_prefix(sub)))
}

fn parse_audiences(raw: Option<&str>) -> Vec<&str> {
    raw.map(|s| {
        s.split(',')
            .map(str::trim)
            .filter(|part| !part.is_empty())
            .collect()
    })
    .unwrap_or_default()
}

impl AuthVerifier {
    pub fn new(config: OidcConfig) -> Self {
        if config.jwks_url.is_some() && parse_audiences(config.audience.as_deref()).is_empty() {
            tracing::warn!(
                "GLC_OIDC_AUDIENCE is not set; JWT audience validation is disabled for this instance"
            );
        }
        Self {
            config,
            http: reqwest::Client::builder()
                .timeout(Duration::from_secs(8))
                .build()
                .expect("reqwest client"),
            cache: Arc::new(RwLock::new(None)),
            last_refresh_attempt: Arc::new(RwLock::new(None)),
            handle_cache: Arc::new(RwLock::new(HashMap::new())),
        }
    }

    pub fn oidc_issuer(&self) -> Option<&str> {
        self.config.issuer.as_deref()
    }

    #[cfg(test)]
    pub fn configured_audiences(&self) -> Vec<&str> {
        parse_audiences(self.config.audience.as_deref())
    }

    pub async fn authenticate(&self, headers: &HeaderMap) -> Option<ActorIdentity> {
        let auth = headers.get("authorization")?.to_str().ok()?.trim();
        let (scheme, rest) = auth.split_once(' ')?;
        if !scheme.eq_ignore_ascii_case("bearer") {
            return None;
        }
        let token = rest.trim();
        if token.len() < 8 {
            return None;
        }

        if let Some(jwks_url) = self.config.jwks_url.as_deref() {
            return self.verify_oidc_jwt(token, jwks_url).await;
        }

        if self.config.allow_dev_bearer {
            return Some(dev_actor_from_token(token));
        }

        None
    }

    async fn verify_oidc_jwt(&self, token: &str, jwks_url: &str) -> Option<ActorIdentity> {
        let header = match decode_header(token) {
            Ok(h) => h,
            Err(err) => {
                tracing::warn!(error = %err, "rejected malformed JWT header");
                return None;
            }
        };
        let kid = header.kid.as_deref();
        let jwk = self.find_jwk(jwks_url, kid).await?;
        let decoding_key = match DecodingKey::from_jwk(&jwk) {
            Ok(k) => k,
            Err(err) => {
                tracing::warn!(error = %err, "failed to construct decoding key from JWK");
                return None;
            }
        };

        let alg = match header.alg {
            Algorithm::RS256
            | Algorithm::RS384
            | Algorithm::RS512
            | Algorithm::ES256
            | Algorithm::ES384
            | Algorithm::EdDSA => header.alg,
            other => {
                tracing::warn!(alg = ?other, "rejected unsupported JWT signing algorithm");
                return None;
            }
        };

        let mut validation = Validation::new(alg);
        if let Some(iss) = self.config.issuer.as_deref() {
            validation.set_issuer(&[iss]);
        }
        let audiences = parse_audiences(self.config.audience.as_deref());
        if !audiences.is_empty() {
            validation.set_audience(&audiences);
        } else {
            validation.validate_aud = false;
        }

        let data = match decode::<OidcClaims>(token, &decoding_key, &validation) {
            Ok(d) => d,
            Err(err) => {
                tracing::warn!(error = %err, "JWT signature/claims verification failed");
                return None;
            }
        };
        let sub = data.claims.sub.trim().to_string();
        if sub.is_empty() {
            return None;
        }
        let claim_handle = data.claims.preferred_username.or(data.claims.name);
        let handle = if claim_handle
            .as_deref()
            .is_some_and(|s| !s.trim().is_empty())
        {
            sanitize_handle(claim_handle, &sub)
        } else {
            self.resolve_userinfo_handle(token, &sub).await
        };
        Some(ActorIdentity { sub, handle })
    }

    async fn resolve_userinfo_handle(&self, token: &str, sub: &str) -> String {
        const HANDLE_TTL: Duration = Duration::from_secs(900);
        const MAX_CACHE_ENTRIES: usize = 5_000;

        {
            let guard = self.handle_cache.read().await;
            if let Some(entry) = guard.get(sub) {
                if entry.fetched_at.elapsed() < HANDLE_TTL {
                    return entry.handle.clone();
                }
            }
        }

        let Some(url) = self.config.userinfo_url.as_deref() else {
            return sanitize_handle(None, sub);
        };

        let fetched = match self
            .http
            .get(url)
            .bearer_auth(token)
            .header("Accept", "application/json")
            .send()
            .await
        {
            Ok(resp) if resp.status().is_success() => resp
                .json::<UserinfoResponse>()
                .await
                .ok()
                .and_then(|u| u.preferred_username.or(u.name)),
            Ok(resp) => {
                tracing::debug!(status = %resp.status(), "OIDC userinfo returned non-200");
                None
            }
            Err(err) => {
                tracing::debug!(error = %err, "OIDC userinfo lookup failed");
                None
            }
        };

        let handle = sanitize_handle(fetched, sub);
        let mut guard = self.handle_cache.write().await;
        if guard.len() >= MAX_CACHE_ENTRIES {
            guard.retain(|_, v| v.fetched_at.elapsed() < HANDLE_TTL);
            if guard.len() >= MAX_CACHE_ENTRIES {
                guard.clear();
            }
        }
        guard.insert(
            sub.to_string(),
            CachedHandle {
                handle: handle.clone(),
                fetched_at: Instant::now(),
            },
        );
        handle
    }

    async fn find_jwk(&self, jwks_url: &str, kid: Option<&str>) -> Option<jsonwebtoken::jwk::Jwk> {
        const TTL: Duration = Duration::from_secs(900);
        const REFRESH_COOLDOWN: Duration = Duration::from_secs(30);
        {
            let guard = self.cache.read().await;
            if let Some(cached) = guard.as_ref() {
                if cached.fetched_at.elapsed() < TTL {
                    if let Some(found) = select_jwk(&cached.jwks, kid) {
                        return Some(found);
                    }
                    // Prevent unknown-kid amplification DoS against the IdP JWKS endpoint.
                    let last = self.last_refresh_attempt.read().await;
                    if last.is_some_and(|t| t.elapsed() < REFRESH_COOLDOWN) {
                        return None;
                    }
                }
            }
        }

        {
            let mut last = self.last_refresh_attempt.write().await;
            if last.is_some_and(|t| t.elapsed() < REFRESH_COOLDOWN) {
                let guard = self.cache.read().await;
                return guard
                    .as_ref()
                    .and_then(|cached| select_jwk(&cached.jwks, kid));
            }
            *last = Some(Instant::now());
        }

        let resp = match self.http.get(jwks_url).send().await {
            Ok(r) => r,
            Err(err) => {
                tracing::warn!(error = %err, "failed to fetch OIDC JWKS");
                return None;
            }
        };
        if !resp.status().is_success() {
            tracing::warn!(status = %resp.status(), "OIDC JWKS endpoint returned error status");
            return None;
        }
        let jwks: JwkSet = match resp.json().await {
            Ok(j) => j,
            Err(err) => {
                tracing::warn!(error = %err, "failed to parse OIDC JWKS JSON");
                return None;
            }
        };
        let found = select_jwk(&jwks, kid);
        let mut guard = self.cache.write().await;
        *guard = Some(CachedJwks {
            jwks,
            fetched_at: Instant::now(),
        });
        found
    }
}

fn select_jwk(set: &JwkSet, kid: Option<&str>) -> Option<jsonwebtoken::jwk::Jwk> {
    if let Some(k) = kid {
        set.find(k).cloned()
    } else {
        set.keys.first().cloned()
    }
}

fn dev_actor_from_token(token: &str) -> ActorIdentity {
    let mut hash: u64 = 0xcbf29ce484222325;
    for b in token.as_bytes() {
        hash ^= *b as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    let sub = format!("{hash:016x}");
    let handle = format!("reader_{}", &sub[..8]);
    ActorIdentity { sub, handle }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::{header::AUTHORIZATION, HeaderValue};

    #[tokio::test]
    async fn auth_fails_closed_by_default_without_jwks() {
        let verifier = AuthVerifier::new(OidcConfig {
            jwks_url: None,
            issuer: None,
            audience: None,
            userinfo_url: None,
            allow_dev_bearer: false,
        });
        let mut headers = HeaderMap::new();
        headers.insert(
            AUTHORIZATION,
            HeaderValue::from_static("Bearer some-dev-token-1234"),
        );
        assert!(verifier.authenticate(&headers).await.is_none());
    }

    #[test]
    fn sanitize_handle_strips_email_domain_and_falls_back() {
        assert_eq!(
            sanitize_handle(Some("dexa@glmail.id".into()), "sub12345678"),
            "dexa"
        );
        assert_eq!(
            sanitize_handle(Some("   ".into()), "sub12345678"),
            "reader_sub12345"
        );
        assert_eq!(
            sanitize_handle(Some("Alice_99!".into()), "sub12345678"),
            "Alice_99"
        );
    }

    #[tokio::test]
    async fn auth_accepts_case_insensitive_bearer_in_explicit_dev_mode() {
        let verifier = AuthVerifier::new(OidcConfig::dev_only());
        let mut headers = HeaderMap::new();
        headers.insert(
            AUTHORIZATION,
            HeaderValue::from_static("bearer local-token-9999"),
        );
        let actor = verifier.authenticate(&headers).await.expect("dev actor");
        assert!(actor.handle.starts_with("reader_"));

        // Short tokens must still be rejected
        let mut short_headers = HeaderMap::new();
        short_headers.insert(AUTHORIZATION, HeaderValue::from_static("Bearer short"));
        assert!(verifier.authenticate(&short_headers).await.is_none());

        // Non-bearer schemes must be rejected
        let mut basic_headers = HeaderMap::new();
        basic_headers.insert(
            AUTHORIZATION,
            HeaderValue::from_static("Basic dXNlcjpwYXNz"),
        );
        assert!(verifier.authenticate(&basic_headers).await.is_none());
    }

    #[test]
    fn short_sub_prefix_handles_multibyte_utf8_safely() {
        assert_eq!(
            short_sub_prefix("日本語ユーザー名テスト"),
            "日本語ユーザー名"
        );
        assert_eq!(short_sub_prefix("abc"), "abc");
    }

    #[test]
    fn parse_audiences_supports_single_and_comma_separated_values() {
        let verifier = AuthVerifier::new(OidcConfig {
            jwks_url: None,
            issuer: Some("https://account.glcode.id".into()),
            audience: Some(
                "https://account.glcode.id/oauth/userinfo, https://api.komikumo.com/mcp , ".into(),
            ),
            userinfo_url: None,
            allow_dev_bearer: false,
        });
        assert_eq!(verifier.oidc_issuer(), Some("https://account.glcode.id"));
        assert_eq!(
            verifier.configured_audiences(),
            vec![
                "https://account.glcode.id/oauth/userinfo",
                "https://api.komikumo.com/mcp"
            ]
        );
        assert!(parse_audiences(None).is_empty());
        assert!(parse_audiences(Some(" ,  ")).is_empty());
    }
}
