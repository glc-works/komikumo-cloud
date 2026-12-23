//! Admin allowlist and read-only Umami client behind the `/v1/admin` endpoints.

use std::collections::HashSet;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde_json::Value;
use uuid::Uuid;

use crate::models::{AdminTelemetryResponse, AdminTelemetrySite, TelemetryEventCount};

const UMAMI_TIMEOUT: Duration = Duration::from_secs(8);
const MAX_EVENTS: usize = 15;
const DAY_MS: i64 = 86_400_000;

#[derive(Default)]
pub struct AdminConfig {
    subs: HashSet<String>,
    umami: Option<UmamiStats>,
}

impl AdminConfig {
    /// `admin_subs` is a comma-separated list of GLC ID `sub`s. An empty list means nobody is an admin.
    pub fn new(admin_subs: &str, umami: Option<UmamiStats>) -> Self {
        Self {
            subs: split_list(admin_subs).map(str::to_string).collect(),
            umami,
        }
    }

    pub fn from_env() -> Self {
        let var = |name: &str| std::env::var(name).unwrap_or_default();
        Self::new(
            &var("ADMIN_SUBS"),
            UmamiStats::new(
                &var("UMAMI_BASE_URL"),
                &var("UMAMI_STATS_TOKEN"),
                &var("UMAMI_WEBSITES"),
            ),
        )
    }

    pub fn is_admin(&self, sub: &str) -> bool {
        self.subs.contains(sub)
    }

    pub fn admin_count(&self) -> usize {
        self.subs.len()
    }

    pub fn telemetry_configured(&self) -> bool {
        self.umami.is_some()
    }

    pub async fn telemetry(&self, days: u16) -> AdminTelemetryResponse {
        let mut sites = Vec::new();
        if let Some(umami) = &self.umami {
            for site in &umami.sites {
                sites.push(umami.site_summary(site, days).await);
            }
        }
        AdminTelemetryResponse {
            configured: self.umami.is_some(),
            days,
            sites,
        }
    }
}

struct UmamiSite {
    label: String,
    website_id: Uuid,
}

pub struct UmamiStats {
    base_url: String,
    token: String,
    sites: Vec<UmamiSite>,
    http: reqwest::Client,
}

impl UmamiStats {
    /// `websites` is a comma-separated list of `label=website-uuid`. Returns `None` unless every part is set.
    pub fn new(base_url: &str, token: &str, websites: &str) -> Option<Self> {
        let base_url = base_url.trim().trim_end_matches('/');
        let token = token.trim();
        let sites: Vec<UmamiSite> = split_list(websites)
            .filter_map(|entry| {
                let site = entry.split_once('=').and_then(|(label, id)| {
                    Some(UmamiSite {
                        label: label.trim().to_string(),
                        website_id: Uuid::parse_str(id.trim()).ok()?,
                    })
                });
                if site.is_none() {
                    tracing::warn!(entry, "Skipping UMAMI_WEBSITES entry, expected label=uuid");
                }
                site
            })
            .collect();
        if base_url.is_empty() || token.is_empty() || sites.is_empty() {
            return None;
        }
        Some(Self {
            base_url: base_url.to_string(),
            token: token.to_string(),
            sites,
            http: reqwest::Client::builder()
                .timeout(UMAMI_TIMEOUT)
                .redirect(reqwest::redirect::Policy::none())
                .build()
                .expect("reqwest client"),
        })
    }

    async fn site_summary(&self, site: &UmamiSite, days: u16) -> AdminTelemetrySite {
        let end_at = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0);
        let range = [
            ("startAt", (end_at - i64::from(days) * DAY_MS).to_string()),
            ("endAt", end_at.to_string()),
        ];
        let mut event_query = range.to_vec();
        event_query.push(("type", "event".to_string()));

        let (stats, events) = tokio::join!(
            self.get(site.website_id, "stats", &range),
            self.get(site.website_id, "metrics", &event_query),
        );
        let summary = match (stats, events) {
            (Ok(stats), Ok(events)) => {
                let summary = parse_summary(&site.label, &stats, &events);
                if summary.is_none() {
                    tracing::warn!(site = %site.label, "Unexpected Umami stats response");
                }
                summary
            }
            (Err(err), _) | (_, Err(err)) => {
                tracing::warn!(error = %err, site = %site.label, "Umami stats request failed");
                None
            }
        };
        summary.unwrap_or_else(|| AdminTelemetrySite {
            label: site.label.clone(),
            available: false,
            visitors: 0,
            visits: 0,
            pageviews: 0,
            events: Vec::new(),
        })
    }

    async fn get(
        &self,
        website_id: Uuid,
        report: &str,
        query: &[(&str, String)],
    ) -> Result<Value, reqwest::Error> {
        self.http
            .get(format!(
                "{}/api/websites/{website_id}/{report}",
                self.base_url
            ))
            .bearer_auth(&self.token)
            .query(query)
            .send()
            .await?
            .error_for_status()?
            .json()
            .await
    }
}

fn split_list(raw: &str) -> impl Iterator<Item = &str> {
    raw.split(',').map(str::trim).filter(|s| !s.is_empty())
}

/// Umami v3 returns plain numbers; v2 wraps each one as `{ "value": n, "prev": n }`.
fn stat_value(stats: &Value, key: &str) -> Option<u64> {
    let raw = stats.get(key)?;
    raw.as_u64().or_else(|| raw.get("value")?.as_u64())
}

fn parse_summary(label: &str, stats: &Value, events: &Value) -> Option<AdminTelemetrySite> {
    Some(AdminTelemetrySite {
        label: label.to_string(),
        available: true,
        visitors: stat_value(stats, "visitors")?,
        visits: stat_value(stats, "visits")?,
        pageviews: stat_value(stats, "pageviews")?,
        events: events
            .as_array()?
            .iter()
            .filter_map(|row| {
                Some(TelemetryEventCount {
                    name: row.get("x")?.as_str()?.to_string(),
                    count: row.get("y")?.as_u64()?,
                })
            })
            .take(MAX_EVENTS)
            .collect(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::extract::{Path, Query};
    use axum::http::{HeaderMap, StatusCode};
    use axum::routing::get;
    use axum::{Json, Router};
    use serde_json::json;
    use std::collections::HashMap;

    const APP_ID: &str = "11111111-1111-4111-8111-111111111111";
    const WEB_ID: &str = "22222222-2222-4222-8222-222222222222";

    #[test]
    fn admin_allowlist_fails_closed() {
        assert!(!AdminConfig::default().is_admin(""));
        assert!(!AdminConfig::new(" , ", None).is_admin(""));
        let cfg = AdminConfig::new("sub-1, sub-2", None);
        assert!(cfg.is_admin("sub-1") && cfg.is_admin("sub-2"));
        assert!(!cfg.is_admin("sub-3"));
    }

    #[test]
    fn umami_needs_url_token_and_a_valid_website() {
        let site = format!("App={APP_ID}");
        assert!(UmamiStats::new("https://stats.example", "t", &site).is_some());
        assert!(UmamiStats::new("", "t", &site).is_none());
        assert!(UmamiStats::new("https://stats.example", "", &site).is_none());
        assert!(UmamiStats::new("https://stats.example", "t", "App=../../admin").is_none());
    }

    #[test]
    fn reads_both_umami_response_shapes() {
        let events = json!([{ "x": "app_open", "y": 9 }]);
        let v3 = json!({ "pageviews": 30, "visitors": 7, "visits": 12, "comparison": {} });
        let v2 = json!({
            "pageviews": { "value": 30, "prev": 1 },
            "visitors": { "value": 7, "prev": 1 },
            "visits": { "value": 12, "prev": 1 }
        });
        for stats in [v3, v2] {
            let site = parse_summary("App", &stats, &events).unwrap();
            assert_eq!((site.visitors, site.visits, site.pageviews), (7, 12, 30));
            assert_eq!(site.events[0].name, "app_open");
            assert_eq!(site.events[0].count, 9);
        }
        assert!(parse_summary("App", &json!({ "error": "nope" }), &events).is_none());
    }

    #[tokio::test]
    async fn telemetry_marks_a_failing_site_unavailable_instead_of_zero() {
        async fn umami(
            Path((id, report)): Path<(String, String)>,
            Query(query): Query<HashMap<String, String>>,
            headers: HeaderMap,
        ) -> Result<Json<Value>, StatusCode> {
            assert_eq!(headers["authorization"], "Bearer stats-token");
            if id != APP_ID {
                return Err(StatusCode::NOT_FOUND);
            }
            let start: i64 = query["startAt"].parse().unwrap();
            let end: i64 = query["endAt"].parse().unwrap();
            assert_eq!(end - start, 7 * DAY_MS);
            Ok(Json(if report == "stats" {
                json!({ "pageviews": 30, "visitors": 7, "visits": 12 })
            } else {
                assert_eq!(query["type"], "event");
                json!([{ "x": "app_open", "y": 9 }])
            }))
        }
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let app = Router::new().route("/api/websites/{id}/{report}", get(umami));
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });

        let websites = format!("App={APP_ID},Web={WEB_ID}");
        let cfg = AdminConfig::new("", UmamiStats::new(&base, "stats-token", &websites));
        let res = cfg.telemetry(7).await;
        assert!(res.configured);
        assert!(res.sites[0].available);
        assert_eq!(res.sites[0].visitors, 7);
        assert_eq!(res.sites[1].label, "Web");
        assert!(!res.sites[1].available);
    }
}
