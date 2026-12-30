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
    /// Resource identifier of `/mcp` (RFC 8707), the audience its tokens must carry.
    pub mcp_resource: String,
    pub allow_dev_bearer: bool,
}

const DEFAULT_PUBLIC_API_ORIGIN: &str = "https://api.komikumo.com";

pub fn mcp_resource_for(public_api_origin: Option<&str>) -> String {
    let origin = public_api_origin
        .map(|raw| raw.trim().trim_end_matches('/'))
        .filter(|origin| {
            url::Url::parse(origin)
                .is_ok_and(|url| matches!(url.scheme(), "http" | "https") && url.path() == "/")
                && !origin.contains(['"', '\\', '?', '#', '@'])
        })
        .unwrap_or(DEFAULT_PUBLIC_API_ORIGIN);
    format!("{origin}/mcp")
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
            mcp_resource: mcp_resource_for(std::env::var("PUBLIC_API_ORIGIN").ok().as_deref()),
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
            mcp_resource: mcp_resource_for(None),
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

#[derive(Clone, Copy)]
enum TokenUse {
    Rest,
    Mcp,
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

    pub fn mcp_resource(&self) -> &str {
        &self.config.mcp_resource
    }

    #[cfg(test)]
    pub fn configured_audiences(&self) -> Vec<&str> {
        parse_audiences(self.config.audience.as_deref())
    }

    pub async fn authenticate(&self, headers: &HeaderMap) -> Option<ActorIdentity> {
        self.authenticate_for(headers, TokenUse::Rest).await
    }

    /// Accepts only tokens issued for the MCP resource, as the MCP authorization spec requires.
    pub async fn authenticate_mcp(&self, headers: &HeaderMap) -> Option<ActorIdentity> {
        self.authenticate_for(headers, TokenUse::Mcp).await
    }

    async fn authenticate_for(
        &self,
        headers: &HeaderMap,
        token_use: TokenUse,
    ) -> Option<ActorIdentity> {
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
            return self.verify_oidc_jwt(token, jwks_url, token_use).await;
        }

        if self.config.allow_dev_bearer {
            return Some(dev_actor_from_token(token));
        }

        None
    }

    async fn verify_oidc_jwt(
        &self,
        token: &str,
        jwks_url: &str,
        token_use: TokenUse,
    ) -> Option<ActorIdentity> {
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
        match token_use {
            TokenUse::Mcp => {
                validation.set_audience(&[self.mcp_resource()]);
                // Without this a token that has no `aud` at all would pass.
                validation.set_required_spec_claims(&["exp", "aud"]);
            }
            TokenUse::Rest => {
                if self.config.audience.is_none() {
                    validation.validate_aud = false;
                } else {
                    let mut audiences = parse_audiences(self.config.audience.as_deref());
                    // Tokens a user grants to an MCP client must not open the rest of the API.
                    audiences.retain(|aud| *aud != self.mcp_resource());
                    if audiences.is_empty() {
                        tracing::warn!("GLC_OIDC_AUDIENCE lists no REST audience; rejecting token");
                        return None;
                    }
                    validation.set_audience(&audiences);
                }
            }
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
            mcp_resource: mcp_resource_for(None),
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
            mcp_resource: mcp_resource_for(None),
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

    // PKCS#8 wrapping of the fixed Ed25519 seed [7; 32], and its public key.
    const TEST_KEY_PREFIX: [u8; 16] = [
        0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04,
        0x20,
    ];
    const TEST_KEY_X: &str = "6kpsY-KcUgq-9VB7Ey7F-ZVHdq6-vnuSQh7qaRRG0iw";
    const USERINFO: &str = "https://account.glcode.id/oauth/userinfo";
    const MCP: &str = "https://api.komikumo.com/mcp";

    fn token(aud: Option<serde_json::Value>) -> HeaderMap {
        let mut der = TEST_KEY_PREFIX.to_vec();
        der.extend([7u8; 32]);
        let mut claims = serde_json::json!({
            "sub": "user-1",
            "iss": "https://account.glcode.id",
            "exp": 4_102_444_800u64,
            "preferred_username": "alice",
        });
        if let Some(aud) = aud {
            claims["aud"] = aud;
        }
        let jwt = jsonwebtoken::encode(
            &jsonwebtoken::Header::new(Algorithm::EdDSA),
            &claims,
            &jsonwebtoken::EncodingKey::from_ed_der(&der),
        )
        .unwrap();
        let mut headers = HeaderMap::new();
        headers.insert(AUTHORIZATION, format!("Bearer {jwt}").parse().unwrap());
        headers
    }

    async fn verifier(audience: Option<&str>) -> AuthVerifier {
        let verifier = AuthVerifier::new(OidcConfig {
            jwks_url: Some("http://jwks.invalid".into()),
            issuer: Some("https://account.glcode.id".into()),
            audience: audience.map(str::to_string),
            userinfo_url: None,
            mcp_resource: mcp_resource_for(None),
            allow_dev_bearer: false,
        });
        *verifier.cache.write().await = Some(CachedJwks {
            jwks: serde_json::from_value(serde_json::json!({
                "keys": [{ "kty": "OKP", "crv": "Ed25519", "alg": "EdDSA", "x": TEST_KEY_X }]
            }))
            .unwrap(),
            fetched_at: Instant::now(),
        });
        verifier
    }

    #[tokio::test]
    async fn mcp_and_rest_accept_only_tokens_issued_for_them() {
        let both = format!("{USERINFO},{MCP}");
        for (configured, aud, rest, mcp) in [
            (
                Some(both.as_str()),
                Some(serde_json::json!(USERINFO)),
                true,
                false,
            ),
            (
                Some(both.as_str()),
                Some(serde_json::json!(MCP)),
                false,
                true,
            ),
            (
                Some(both.as_str()),
                Some(serde_json::json!([USERINFO, MCP])),
                true,
                true,
            ),
            (
                Some(both.as_str()),
                Some(serde_json::json!("https://other.example")),
                false,
                false,
            ),
            (Some(USERINFO), Some(serde_json::json!(MCP)), false, true),
            (Some(MCP), Some(serde_json::json!(MCP)), false, true),
            (None, Some(serde_json::json!(USERINFO)), true, false),
            (None, None, true, false),
            (
                Some(","),
                Some(serde_json::json!("https://other.example")),
                false,
                false,
            ),
        ] {
            let verifier = verifier(configured).await;
            let headers = token(aud.clone());
            assert_eq!(
                verifier.authenticate(&headers).await.is_some(),
                rest,
                "REST, configured {configured:?}, aud {aud:?}"
            );
            assert_eq!(
                verifier.authenticate_mcp(&headers).await.is_some(),
                mcp,
                "MCP, configured {configured:?}, aud {aud:?}"
            );
        }
        assert!(verifier(Some(&both))
            .await
            .authenticate_mcp(&token(None))
            .await
            .is_none());
    }

    #[test]
    fn mcp_resource_comes_from_a_clean_public_origin() {
        assert_eq!(
            mcp_resource_for(Some(" https://custom.komikumo.com/ ")),
            "https://custom.komikumo.com/mcp"
        );
        assert_eq!(
            mcp_resource_for(Some("http://localhost:8080")),
            "http://localhost:8080/mcp"
        );
        for bad in [
            None,
            Some(""),
            Some("ftp://x"),
            Some("https://x\"y"),
            Some("https://x/api"),
        ] {
            assert_eq!(mcp_resource_for(bad), MCP, "{bad:?}");
        }
    }
}
