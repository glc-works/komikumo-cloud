use std::collections::{HashMap, VecDeque};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use axum::http::HeaderMap;

pub const RATE_LIMITER_MAX_BUCKETS: usize = 10_000;

pub fn client_ip_key(headers: &HeaderMap) -> String {
    if let Some(ip) = headers
        .get("cf-connecting-ip")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        return ip.chars().take(64).collect();
    }
    if let Some(ip) = headers
        .get("x-forwarded-for")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.split(',').next())
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        return ip.chars().take(64).collect();
    }
    if let Some(ip) = headers
        .get("x-real-ip")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        return ip.chars().take(64).collect();
    }
    "direct".to_string()
}

struct RateBucket {
    timestamps: VecDeque<Instant>,
    window: Duration,
}

#[derive(Clone)]
pub struct WriteRateLimiter {
    buckets: Arc<Mutex<HashMap<String, RateBucket>>>,
    max_buckets: usize,
}

impl Default for WriteRateLimiter {
    fn default() -> Self {
        Self::with_max_buckets(RATE_LIMITER_MAX_BUCKETS)
    }
}

impl WriteRateLimiter {
    pub fn with_max_buckets(max_buckets: usize) -> Self {
        Self {
            buckets: Arc::new(Mutex::new(HashMap::new())),
            max_buckets: max_buckets.max(1),
        }
    }

    pub fn allow(&self, key: &str, max_in_window: usize, window: Duration) -> bool {
        self.allow_at(key, max_in_window, window, Instant::now())
    }

    pub fn bucket_count(&self) -> usize {
        self.buckets.lock().expect("rate limiter lock").len()
    }

    pub(crate) fn allow_at(
        &self,
        key: &str,
        max_in_window: usize,
        window: Duration,
        now: Instant,
    ) -> bool {
        let mut guard = self.buckets.lock().expect("rate limiter lock");
        if guard.len() >= self.max_buckets && !guard.contains_key(key) {
            // Evict only buckets expired under their own configured window.
            guard.retain(|_, b| {
                b.timestamps
                    .back()
                    .is_some_and(|t| now.saturating_duration_since(*t) < b.window)
            });
            if guard.len() >= self.max_buckets {
                let target_drop = (self.max_buckets / 10).max(1);
                let mut by_age: Vec<(String, Option<Instant>)> = guard
                    .iter()
                    .map(|(k, b)| (k.clone(), b.timestamps.back().copied()))
                    .collect();
                by_age.sort_by_key(|(_, last)| *last);
                for (old_key, _) in by_age.into_iter().take(target_drop) {
                    guard.remove(&old_key);
                }
            }
        }
        let bucket = guard.entry(key.to_string()).or_insert_with(|| RateBucket {
            timestamps: VecDeque::new(),
            window,
        });
        bucket.window = window;
        while bucket
            .timestamps
            .front()
            .is_some_and(|t| now.saturating_duration_since(*t) >= window)
        {
            bucket.timestamps.pop_front();
        }
        if bucket.timestamps.len() >= max_in_window {
            return false;
        }
        bucket.timestamps.push_back(now);
        true
    }
}
