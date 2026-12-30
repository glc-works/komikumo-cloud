mod admin;
mod anilist;
mod auth;
mod creators;
mod dedup;
mod mcp;
mod media;
mod metrics;
mod models;
mod normalize;
mod pg_store;
mod proposals;
mod rate_limit;
mod routes;
mod seeder;
mod site_inspect;
mod store;

use std::net::SocketAddr;
use std::sync::Arc;

use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

use crate::admin::AdminConfig;
use crate::auth::{AuthVerifier, OidcConfig};
use crate::creators::{creator_quota_from_env, CreatorBackend};
use crate::media::MediaStore;
use crate::metrics::ApiMetrics;
use crate::pg_store::PgCatalogStore;
use crate::routes::{build_router, AppState, WriteRateLimiter, INSPECT_SITE_MAX_CONCURRENT};
use crate::site_inspect::InspectSiteCache;
use crate::store::CatalogBackend;

#[tokio::main]
async fn main() {
    tracing_subscriber::registry()
        .with(tracing_subscriber::EnvFilter::new(
            std::env::var("RUST_LOG")
                .unwrap_or_else(|_| "msync_cloud_api=info,tower_http=info".into()),
        ))
        .with(tracing_subscriber::fmt::layer())
        .init();

    let port: u16 = std::env::var("PORT")
        .ok()
        .and_then(|p| p.parse().ok())
        .unwrap_or(8080);
    let addr = SocketAddr::from(([0, 0, 0, 0], port));

    let (backend, creators) = match std::env::var("DATABASE_URL")
        .ok()
        .filter(|s| !s.trim().is_empty())
    {
        Some(url) => {
            tracing::info!("Connecting to PostgreSQL catalog backend...");
            let pg = PgCatalogStore::connect(&url)
                .await
                .expect("connect PostgreSQL and run migrations");
            let pool = pg.pool();
            (CatalogBackend::postgres(pg), CreatorBackend::postgres(pool))
        }
        None => {
            tracing::warn!("DATABASE_URL not set; running with ephemeral in-memory catalog store");
            (CatalogBackend::memory(), CreatorBackend::memory())
        }
    };

    let media = MediaStore::from_env().expect("initialize creator media store");

    let oidc_cfg = OidcConfig::from_env();
    tracing::info!(
        jwks_configured = oidc_cfg.jwks_url.is_some(),
        userinfo_configured = oidc_cfg.userinfo_url.is_some(),
        dev_bearer_allowed = oidc_cfg.allow_dev_bearer,
        "Configured authentication verifier"
    );

    let admin = AdminConfig::from_env();
    tracing::info!(
        admin_count = admin.admin_count(),
        telemetry_configured = admin.telemetry_configured(),
        "Configured admin access"
    );

    let enable_auto_enrich = std::env::var("MSYNC_DISABLE_ANILIST_ENRICH")
        .ok()
        .as_deref()
        != Some("1");

    let store = Arc::new(backend);
    let media = Arc::new(media);

    if enable_auto_enrich {
        crate::seeder::spawn_anilist_catalog_seeder(Arc::clone(&store));
        spawn_cover_backfill_worker(Arc::clone(&store), Arc::clone(&media));
    }

    let state = AppState {
        store,
        creators: Arc::new(creators),
        media,
        creator_quota_bytes: creator_quota_from_env(),
        auth: AuthVerifier::new(oidc_cfg),
        rate_limiter: WriteRateLimiter::default(),
        inspect_semaphore: Arc::new(tokio::sync::Semaphore::new(INSPECT_SITE_MAX_CONCURRENT)),
        inspect_cache: InspectSiteCache::default(),
        enable_auto_enrich,
        admin: Arc::new(admin),
        metrics: Arc::new(ApiMetrics::new()),
    };
    let app = build_router(state);

    tracing::info!("komikumo-api listening on http://{addr}");
    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("bind TCP listener");
    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await
        .expect("serve axum");
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };

    #[cfg(unix)]
    let terminate = async {
        if let Ok(mut sig) =
            tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        {
            sig.recv().await;
        } else {
            std::future::pending::<()>().await;
        }
    };

    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => tracing::info!("komikumo-api received SIGINT, shutting down gracefully"),
        _ = terminate => tracing::info!("komikumo-api received SIGTERM, shutting down gracefully"),
    }
}

/// Slowly mirrors existing external/broken covers to local MediaStore
/// so user browsers never hotlink upstream CDNs while staying far below AniList rate limits.
fn spawn_cover_backfill_worker(store: Arc<CatalogBackend>, media: Arc<MediaStore>) {
    tokio::spawn(async move {
        use std::collections::HashMap;
        use std::time::{Duration, Instant};

        tokio::time::sleep(Duration::from_secs(20)).await;
        let mut attempted: HashMap<String, Instant> = HashMap::new();
        let retry_cooldown = Duration::from_secs(12 * 3600);

        const COVER_BACKFILL_LOCK_KEY: i64 = 0x4B4D_434F_5652_0002;

        loop {
            let worker_lock = match store.try_acquire_worker_lock(COVER_BACKFILL_LOCK_KEY).await {
                Ok(Some(guard)) => guard,
                Ok(None) => {
                    tracing::debug!("Another replica holds cover backfill lock; skipping sweep");
                    tokio::time::sleep(Duration::from_secs(300)).await;
                    continue;
                }
                Err(err) => {
                    tracing::warn!(error = %err, "Failed to acquire cover backfill advisory lock");
                    tokio::time::sleep(Duration::from_secs(300)).await;
                    continue;
                }
            };

            let now = Instant::now();
            attempted.retain(|_, ts| now.duration_since(*ts) < retry_cooldown);

            let mut had_backlog = false;
            match store.list_works_needing_cover_mirror(80).await {
                Ok(works) => {
                    let mut fast_mirrored = 0usize;
                    let mut anilist_fetched = 0usize;
                    for (work_id, title, existing_cover) in works {
                        if attempted.contains_key(&work_id) {
                            continue;
                        }
                        attempted.insert(work_id.clone(), Instant::now());

                        // Fast path: existing cover is already on an allowlisted metadata CDN -> mirror directly
                        // without consuming AniList GraphQL rate-limit budget.
                        if let Some(url) = existing_cover.as_deref() {
                            if let Some(hosted) = media.mirror_cover_from_trusted_url(url).await {
                                let _ = store.set_mirrored_cover_url(&work_id, &hosted).await;
                                fast_mirrored += 1;
                                tokio::time::sleep(Duration::from_millis(350)).await;
                                if fast_mirrored >= 60 {
                                    had_backlog = true;
                                    break;
                                }
                                continue;
                            }
                        }

                        if anilist_fetched >= 20 {
                            had_backlog = true;
                            continue;
                        }

                        // Otherwise fetch AniList once, mirror cover locally, and persist enriched metadata.
                        if let Some(mut enrichment) =
                            crate::anilist::fetch_anilist_metadata(&title).await
                        {
                            if let Some(raw_cover) = enrichment.cover_url.as_deref() {
                                if let Some(hosted) =
                                    media.mirror_cover_from_trusted_url(raw_cover).await
                                {
                                    enrichment.cover_url = Some(hosted);
                                }
                            }
                            if let Err(err) =
                                store.enrich_work_metadata(&work_id, enrichment, None).await
                            {
                                tracing::warn!(work_id = %work_id, error = %err, "Enriching work failed");
                            }
                        }
                        anilist_fetched += 1;
                        tokio::time::sleep(Duration::from_millis(2500)).await;
                    }
                    if fast_mirrored > 0 || anilist_fetched > 0 {
                        tracing::info!(
                            fast_mirrored,
                            anilist_fetched,
                            had_backlog,
                            "Cover mirror backfill sweep completed"
                        );
                    }
                }
                Err(err) => {
                    tracing::warn!(error = %err, "Cover mirror backfill query failed");
                }
            }

            worker_lock.release().await;

            let sleep_secs = if had_backlog { 60 } else { 1800 };
            tokio::time::sleep(Duration::from_secs(sleep_secs)).await;
        }
    });
}
