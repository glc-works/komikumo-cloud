use std::sync::atomic::{AtomicI64, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Instant;

use axum::extract::{Request, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::middleware::Next;
use axum::response::Response;

/// Lightweight, lock-free HTTP & PostgreSQL pool telemetry exported via `GET /metrics`.
pub struct ApiMetrics {
    started_at: Instant,
    requests_total: AtomicU64,
    responses_2xx: AtomicU64,
    responses_4xx: AtomicU64,
    responses_5xx: AtomicU64,
    rate_limit_hits: AtomicU64,
    in_flight: AtomicI64,
    request_duration_ms_sum: AtomicU64,
}

impl Default for ApiMetrics {
    fn default() -> Self {
        Self::new()
    }
}

impl ApiMetrics {
    pub fn new() -> Self {
        Self {
            started_at: Instant::now(),
            requests_total: AtomicU64::new(0),
            responses_2xx: AtomicU64::new(0),
            responses_4xx: AtomicU64::new(0),
            responses_5xx: AtomicU64::new(0),
            rate_limit_hits: AtomicU64::new(0),
            in_flight: AtomicI64::new(0),
            request_duration_ms_sum: AtomicU64::new(0),
        }
    }

    pub fn render_prometheus(
        &self,
        pool_stats: Option<(u32, usize)>,
        rate_limiter_buckets: usize,
    ) -> String {
        let uptime = self.started_at.elapsed().as_secs();
        let total = self.requests_total.load(Ordering::Relaxed);
        let r2xx = self.responses_2xx.load(Ordering::Relaxed);
        let r4xx = self.responses_4xx.load(Ordering::Relaxed);
        let r5xx = self.responses_5xx.load(Ordering::Relaxed);
        let rate_limited = self.rate_limit_hits.load(Ordering::Relaxed);
        let in_flight = self.in_flight.load(Ordering::Relaxed).max(0);
        let duration_ms_sum = self.request_duration_ms_sum.load(Ordering::Relaxed);

        let mut out = String::with_capacity(1024);
        out.push_str("# HELP komikumo_api_uptime_seconds Process uptime in seconds.\n");
        out.push_str("# TYPE komikumo_api_uptime_seconds gauge\n");
        out.push_str(&format!("komikumo_api_uptime_seconds {uptime}\n"));

        out.push_str("# HELP komikumo_api_http_requests_total Total HTTP requests handled.\n");
        out.push_str("# TYPE komikumo_api_http_requests_total counter\n");
        out.push_str(&format!("komikumo_api_http_requests_total {total}\n"));

        out.push_str("# HELP komikumo_api_http_responses_total HTTP responses by status class.\n");
        out.push_str("# TYPE komikumo_api_http_responses_total counter\n");
        out.push_str(&format!(
            "komikumo_api_http_responses_total{{class=\"2xx\"}} {r2xx}\n"
        ));
        out.push_str(&format!(
            "komikumo_api_http_responses_total{{class=\"4xx\"}} {r4xx}\n"
        ));
        out.push_str(&format!(
            "komikumo_api_http_responses_total{{class=\"5xx\"}} {r5xx}\n"
        ));

        out.push_str("# HELP komikumo_api_rate_limit_hits_total HTTP 429 responses returned.\n");
        out.push_str("# TYPE komikumo_api_rate_limit_hits_total counter\n");
        out.push_str(&format!(
            "komikumo_api_rate_limit_hits_total {rate_limited}\n"
        ));

        out.push_str("# HELP komikumo_api_http_in_flight_requests In-flight HTTP requests.\n");
        out.push_str("# TYPE komikumo_api_http_in_flight_requests gauge\n");
        out.push_str(&format!(
            "komikumo_api_http_in_flight_requests {in_flight}\n"
        ));

        out.push_str(
            "# HELP komikumo_api_http_request_duration_ms_sum Cumulative HTTP request duration in ms.\n",
        );
        out.push_str("# TYPE komikumo_api_http_request_duration_ms_sum counter\n");
        out.push_str(&format!(
            "komikumo_api_http_request_duration_ms_sum {duration_ms_sum}\n"
        ));

        out.push_str(
            "# HELP komikumo_api_rate_limiter_buckets Active in-memory rate limit buckets.\n",
        );
        out.push_str("# TYPE komikumo_api_rate_limiter_buckets gauge\n");
        out.push_str(&format!(
            "komikumo_api_rate_limiter_buckets {rate_limiter_buckets}\n"
        ));

        if let Some((size, idle)) = pool_stats {
            out.push_str(
                "# HELP komikumo_api_db_pool_connections Open PostgreSQL pool connections.\n",
            );
            out.push_str("# TYPE komikumo_api_db_pool_connections gauge\n");
            out.push_str(&format!("komikumo_api_db_pool_connections {size}\n"));
            out.push_str(
                "# HELP komikumo_api_db_pool_idle_connections Idle PostgreSQL pool connections.\n",
            );
            out.push_str("# TYPE komikumo_api_db_pool_idle_connections gauge\n");
            out.push_str(&format!("komikumo_api_db_pool_idle_connections {idle}\n"));
        }

        out
    }
}

struct InFlightGuard<'a>(&'a AtomicI64);

impl Drop for InFlightGuard<'_> {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::Relaxed);
    }
}

pub async fn track_http_metrics(
    State(metrics): State<Arc<ApiMetrics>>,
    req: Request,
    next: Next,
) -> Response {
    let method = req.method().clone();
    let path = req.uri().path().to_string();
    let started = Instant::now();
    metrics.in_flight.fetch_add(1, Ordering::Relaxed);
    let _guard = InFlightGuard(&metrics.in_flight);

    let res = next.run(req).await;
    let status = res.status();
    let elapsed_ms = started.elapsed().as_millis().min(u128::from(u64::MAX)) as u64;

    metrics.requests_total.fetch_add(1, Ordering::Relaxed);
    metrics
        .request_duration_ms_sum
        .fetch_add(elapsed_ms, Ordering::Relaxed);
    let code = status.as_u16();
    if (200..300).contains(&code) {
        metrics.responses_2xx.fetch_add(1, Ordering::Relaxed);
    } else if (400..500).contains(&code) {
        metrics.responses_4xx.fetch_add(1, Ordering::Relaxed);
        if status == StatusCode::TOO_MANY_REQUESTS {
            metrics.rate_limit_hits.fetch_add(1, Ordering::Relaxed);
        }
    } else if code >= 500 {
        metrics.responses_5xx.fetch_add(1, Ordering::Relaxed);
    }

    if code >= 500 {
        tracing::error!(method = %method, path = %path, status = code, elapsed_ms, "http_request_error");
    } else if status == StatusCode::TOO_MANY_REQUESTS {
        tracing::warn!(method = %method, path = %path, status = code, elapsed_ms, "http_request_rate_limited");
    }

    res
}

/// Optional bearer token guard for `/metrics`: if `expected` is empty/None, allow unauthenticated scrapes.
pub fn is_metrics_authorized(headers: &HeaderMap, expected: Option<&str>) -> bool {
    let Some(expected) = expected.map(str::trim).filter(|s| !s.is_empty()) else {
        return true;
    };
    let Some(raw) = headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
    else {
        return false;
    };
    let Some(token) = raw.strip_prefix("Bearer ").map(str::trim) else {
        return false;
    };
    constant_time_eq(token.as_bytes(), expected.as_bytes())
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}
