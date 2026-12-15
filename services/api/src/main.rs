mod anilist;
mod auth;
mod creators;
mod media;
mod models;
mod normalize;
mod pg_store;
mod routes;
mod store;

use std::net::SocketAddr;
use std::sync::Arc;

use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

use crate::auth::{AuthVerifier, OidcConfig};
use crate::creators::CreatorBackend;
use crate::media::MediaStore;
use crate::pg_store::PgCatalogStore;
use crate::routes::{build_router, AppState, WriteRateLimiter};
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

    let enable_auto_enrich = std::env::var("MSYNC_DISABLE_ANILIST_ENRICH")
        .ok()
        .as_deref()
        != Some("1");

    let state = AppState {
        store: Arc::new(backend),
        creators: Arc::new(creators),
        media: Arc::new(media),
        auth: AuthVerifier::new(oidc_cfg),
        rate_limiter: WriteRateLimiter::default(),
        enable_auto_enrich,
    };
    let app = build_router(state);

    tracing::info!("msync-cloud-api listening on http://{addr}");
    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("bind TCP listener");
    axum::serve(listener, app).await.expect("serve axum");
}
