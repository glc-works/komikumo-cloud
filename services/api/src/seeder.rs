use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use crate::anilist::{fetch_anilist_catalog_page, AnilistPageFetchError};
use crate::store::CatalogBackend;

const DEFAULT_PER_PAGE: i32 = 50;
const DEFAULT_REFRESH_DAYS: i64 = 7;
const PAGE_DELAY_MS: u64 = 3_200;

#[derive(Debug, Clone, Copy)]
pub struct SeedSlice {
    pub key: &'static str,
    pub sort: &'static str,
    pub genre: Option<&'static str>,
    pub country: Option<&'static str>,
    pub max_pages: i32,
}

/// Multi-slice AniList catalog plan (~1,200-1,600 unique Manga, Manhwa & Manhua after dedup)
/// ensuring dense coverage across major genres, regional formats, and sub-genres.
pub const SEED_SLICES: &[SeedSlice] = &[
    SeedSlice {
        key: "global_popular",
        sort: "POPULARITY_DESC",
        genre: None,
        country: None,
        max_pages: 16,
    },
    SeedSlice {
        key: "genre_sports",
        sort: "POPULARITY_DESC",
        genre: Some("Sports"),
        country: None,
        max_pages: 3,
    },
    SeedSlice {
        key: "origin_kr_popular",
        sort: "POPULARITY_DESC",
        genre: None,
        country: Some("KR"),
        max_pages: 4,
    },
    SeedSlice {
        key: "origin_cn_popular",
        sort: "POPULARITY_DESC",
        genre: None,
        country: Some("CN"),
        max_pages: 2,
    },
    SeedSlice {
        key: "global_top_score",
        sort: "SCORE_DESC",
        genre: None,
        country: None,
        max_pages: 4,
    },
    SeedSlice {
        key: "genre_action",
        sort: "POPULARITY_DESC",
        genre: Some("Action"),
        country: None,
        max_pages: 2,
    },
    SeedSlice {
        key: "genre_fantasy",
        sort: "POPULARITY_DESC",
        genre: Some("Fantasy"),
        country: None,
        max_pages: 2,
    },
    SeedSlice {
        key: "genre_romance",
        sort: "POPULARITY_DESC",
        genre: Some("Romance"),
        country: None,
        max_pages: 2,
    },
    SeedSlice {
        key: "genre_comedy",
        sort: "POPULARITY_DESC",
        genre: Some("Comedy"),
        country: None,
        max_pages: 1,
    },
    SeedSlice {
        key: "genre_drama",
        sort: "POPULARITY_DESC",
        genre: Some("Drama"),
        country: None,
        max_pages: 1,
    },
    SeedSlice {
        key: "genre_mystery",
        sort: "POPULARITY_DESC",
        genre: Some("Mystery"),
        country: None,
        max_pages: 1,
    },
    SeedSlice {
        key: "genre_scifi",
        sort: "POPULARITY_DESC",
        genre: Some("Sci-Fi"),
        country: None,
        max_pages: 1,
    },
    SeedSlice {
        key: "genre_horror",
        sort: "POPULARITY_DESC",
        genre: Some("Horror"),
        country: None,
        max_pages: 1,
    },
    SeedSlice {
        key: "genre_slice_of_life",
        sort: "POPULARITY_DESC",
        genre: Some("Slice of Life"),
        country: None,
        max_pages: 1,
    },
    SeedSlice {
        key: "genre_psychological",
        sort: "POPULARITY_DESC",
        genre: Some("Psychological"),
        country: None,
        max_pages: 1,
    },
    SeedSlice {
        key: "genre_supernatural",
        sort: "POPULARITY_DESC",
        genre: Some("Supernatural"),
        country: None,
        max_pages: 1,
    },
];

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// Computes the next 1-based page to fetch for a slice, or `None` if already completed
/// within the refresh window.
pub fn next_page_for_slice(
    state: Option<(i32, Option<i64>)>,
    max_pages: i32,
    now_epoch_ms: i64,
    refresh_interval_ms: i64,
) -> Option<i32> {
    match state {
        None => Some(1),
        Some((_, Some(completed_at_ms))) => {
            if now_epoch_ms.saturating_sub(completed_at_ms) < refresh_interval_ms {
                None
            } else {
                Some(1)
            }
        }
        Some((last_page, None)) => {
            let next = last_page.saturating_add(1).max(1);
            if next > max_pages {
                None
            } else {
                Some(next)
            }
        }
    }
}

/// Background worker that steadily seeds the canonical catalog from AniList's public
/// GraphQL API while staying well below AniList rate limits and checkpointing progress.
pub fn spawn_anilist_catalog_seeder(store: Arc<CatalogBackend>) {
    if std::env::var("MSYNC_DISABLE_ANILIST_SEEDER")
        .ok()
        .as_deref()
        == Some("1")
    {
        tracing::info!("AniList catalog seeder disabled via MSYNC_DISABLE_ANILIST_SEEDER=1");
        return;
    }

    let refresh_days = std::env::var("MSYNC_ANILIST_SEED_REFRESH_DAYS")
        .ok()
        .and_then(|v| v.parse::<i64>().ok())
        .filter(|&d| d >= 1)
        .unwrap_or(DEFAULT_REFRESH_DAYS);
    let refresh_interval_ms = refresh_days * 24 * 3600 * 1000;

    tokio::spawn(async move {
        // Delay briefly so container startup and /health pass immediately.
        tokio::time::sleep(Duration::from_secs(8)).await;

        let Ok(client) = reqwest::Client::builder()
            .timeout(Duration::from_secs(12))
            .user_agent("komikumo-api/0.2 (+https://komikumo.com)")
            .build()
        else {
            tracing::warn!("Failed to initialize HTTP client for AniList catalog seeder");
            return;
        };

        const SEEDER_ADVISORY_LOCK_KEY: i64 = 0x4B4D_5345_4544_0001;

        loop {
            let worker_lock = match store
                .try_acquire_worker_lock(SEEDER_ADVISORY_LOCK_KEY)
                .await
            {
                Ok(Some(guard)) => guard,
                Ok(None) => {
                    tracing::debug!("Another replica holds AniList seeder lock; skipping pass");
                    tokio::time::sleep(Duration::from_secs(600)).await;
                    continue;
                }
                Err(err) => {
                    tracing::warn!(error = %err, "Failed to acquire AniList seeder advisory lock");
                    tokio::time::sleep(Duration::from_secs(300)).await;
                    continue;
                }
            };

            let mut total_upserted = 0usize;
            let mut pages_fetched = 0usize;
            let mut hit_transient_error = false;

            for slice in SEED_SLICES {
                let state = match store.get_seed_slice_state(slice.key).await {
                    Ok(s) => s,
                    Err(err) => {
                        tracing::warn!(slice = slice.key, error = %err, "Failed to load seed slice checkpoint");
                        hit_transient_error = true;
                        break;
                    }
                };

                let Some(mut page) =
                    next_page_for_slice(state, slice.max_pages, now_ms(), refresh_interval_ms)
                else {
                    continue;
                };

                while page <= slice.max_pages {
                    let mut attempts = 0u8;
                    let page_res = loop {
                        attempts += 1;
                        match fetch_anilist_catalog_page(
                            &client,
                            page,
                            DEFAULT_PER_PAGE,
                            slice.sort,
                            slice.genre,
                            slice.country,
                        )
                        .await
                        {
                            Ok(res) => break Ok(res),
                            Err(AnilistPageFetchError::RateLimited { retry_after_secs })
                                if attempts <= 3 =>
                            {
                                let wait = retry_after_secs.saturating_add(5);
                                tracing::warn!(
                                    slice = slice.key,
                                    page,
                                    wait_secs = wait,
                                    "AniList rate limited seeder; backing off"
                                );
                                tokio::time::sleep(Duration::from_secs(wait)).await;
                            }
                            Err(AnilistPageFetchError::Http(msg)) if attempts <= 2 => {
                                tracing::warn!(
                                    slice = slice.key,
                                    page,
                                    error = %msg,
                                    "AniList catalog page HTTP error; retrying"
                                );
                                tokio::time::sleep(Duration::from_secs(10)).await;
                            }
                            Err(err) => break Err(err),
                        }
                    };

                    let res = match page_res {
                        Ok(r) => r,
                        Err(err) => {
                            tracing::warn!(
                                slice = slice.key,
                                page,
                                error = ?err,
                                "Deferring AniList catalog seed sweep until next cycle"
                            );
                            hit_transient_error = true;
                            break;
                        }
                    };

                    let mut page_upserted = 0i32;
                    for item in res.items {
                        match store.upsert_seeded_work(item).await {
                            Ok(Some(_)) => {
                                page_upserted += 1;
                                total_upserted += 1;
                            }
                            Ok(None) => {}
                            Err(err) => {
                                tracing::warn!(
                                    slice = slice.key,
                                    page,
                                    error = %err,
                                    "Failed to upsert seeded AniList work"
                                );
                            }
                        }
                    }

                    let completed = !res.has_next_page || page >= slice.max_pages;
                    if let Err(err) = store
                        .save_seed_slice_progress(slice.key, page, page_upserted, completed)
                        .await
                    {
                        tracing::warn!(
                            slice = slice.key,
                            page,
                            error = %err,
                            "Failed to persist seed slice checkpoint"
                        );
                    }

                    pages_fetched += 1;
                    if completed {
                        tracing::info!(
                            slice = slice.key,
                            last_page = page,
                            "Completed AniList catalog seed slice"
                        );
                        break;
                    }

                    page += 1;
                    let delay_ms = match res.rate_limit_remaining {
                        Some(rem) if rem <= 4 => 15_000,
                        Some(rem) if rem <= 8 => 6_000,
                        _ => PAGE_DELAY_MS,
                    };
                    tokio::time::sleep(Duration::from_millis(delay_ms)).await;
                }

                if hit_transient_error {
                    break;
                }
            }

            if pages_fetched > 0 {
                tracing::info!(
                    pages_fetched,
                    total_upserted,
                    hit_transient_error,
                    "AniList catalog seeder pass finished"
                );
            }

            worker_lock.release().await;

            // Retry sooner after transient errors; otherwise re-check every 6 hours.
            let next_sleep = if hit_transient_error {
                Duration::from_secs(300)
            } else {
                Duration::from_secs(6 * 3600)
            };
            tokio::time::sleep(next_sleep).await;
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::anilist::parse_anilist_page_response;
    use crate::store::CatalogBackend;

    #[test]
    fn computes_resumable_and_refreshable_slice_pages() {
        let week_ms = 7 * 24 * 3600 * 1000;
        let now = 1_760_000_000_000;

        assert_eq!(next_page_for_slice(None, 5, now, week_ms), Some(1));
        assert_eq!(
            next_page_for_slice(Some((2, None)), 5, now, week_ms),
            Some(3)
        );
        assert_eq!(next_page_for_slice(Some((5, None)), 5, now, week_ms), None);
        assert_eq!(
            next_page_for_slice(Some((5, Some(now - 60_000))), 5, now, week_ms),
            None
        );
        assert_eq!(
            next_page_for_slice(Some((5, Some(now - week_ms - 1))), 5, now, week_ms),
            Some(1)
        );
    }

    #[tokio::test]
    async fn seeded_works_deduplicate_merge_subgenres_and_rank_by_popularity() {
        let store = CatalogBackend::memory();
        let page_json = r#"{
            "data": {
                "Page": {
                    "pageInfo": { "currentPage": 1, "hasNextPage": false },
                    "media": [
                        {
                            "id": 106130,
                            "idMal": 114745,
                            "countryOfOrigin": "JP",
                            "popularity": 128646,
                            "averageScore": 82,
                            "title": { "romaji": "Blue Lock", "english": "Blue Lock" },
                            "genres": ["Action", "Sports"],
                            "tags": [
                                { "name": "Football", "rank": 92, "isMediaSpoiler": false, "isGeneralSpoiler": false, "isAdult": false },
                                { "name": "Male Protagonist", "rank": 95, "isMediaSpoiler": false, "isGeneralSpoiler": false, "isAdult": false }
                            ],
                            "coverImage": { "large": "https://s4.anilist.co/file/anilistcdn/media/manga/cover/large/bx106130.jpg" }
                        },
                        {
                            "id": 30051,
                            "idMal": 51,
                            "countryOfOrigin": "JP",
                            "popularity": 76010,
                            "averageScore": 90,
                            "title": { "romaji": "Slam Dunk", "english": "Slam Dunk" },
                            "genres": ["Comedy", "Drama", "Sports"],
                            "tags": [
                                { "name": "Basketball", "rank": 96, "isMediaSpoiler": false, "isGeneralSpoiler": false, "isAdult": false }
                            ],
                            "coverImage": { "large": "https://s4.anilist.co/file/anilistcdn/media/manga/cover/large/bx30051.jpg" }
                        }
                    ]
                }
            }
        }"#;

        let (_, items) = parse_anilist_page_response(page_json).expect("page");
        for item in items.clone() {
            store.upsert_seeded_work(item).await.expect("upsert");
        }
        // Re-seeding identical entries deduplicates cleanly without creating duplicates.
        for item in items {
            store.upsert_seeded_work(item).await.expect("re-upsert");
        }

        let stats = store.stats().await.expect("stats");
        assert_eq!(stats.work_count, 2);

        let subgenres = store
            .list_genres(Some("sports"), 20)
            .await
            .expect("subgenres");
        assert!(subgenres
            .iter()
            .any(|g| g.tag == "football" && g.count == 1));
        assert!(subgenres
            .iter()
            .any(|g| g.tag == "basketball" && g.count == 1));
        assert!(!subgenres.iter().any(|g| g.tag == "male protagonist"));

        let top_sports = store
            .list_rankings(Some("sports"), None, None, 10, None)
            .await
            .expect("rankings");
        assert_eq!(top_sports.len(), 2);
        assert_eq!(top_sports[0].work.canonical_title, "Blue Lock");

        let top_football = store
            .list_rankings(Some("sports"), Some("football"), None, 10, None)
            .await
            .expect("football rankings");
        assert_eq!(top_football.len(), 1);
        assert_eq!(top_football[0].work.canonical_title, "Blue Lock");
    }
}
