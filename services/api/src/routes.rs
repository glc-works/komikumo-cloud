mod admin;
mod creators;
mod lists;

use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use axum::{
    extract::{DefaultBodyLimit, Path, Query, Request, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    middleware::{from_fn, from_fn_with_state, Next},
    response::IntoResponse,
    routing::{delete, get, patch, post, put},
    Json, Router,
};
use serde::{Deserialize, Serialize};
use tower_http::cors::{AllowOrigin, Any, CorsLayer};
use tower_http::trace::TraceLayer;

use crate::admin::AdminConfig;
use crate::auth::AuthVerifier;
use crate::creators::{CreatorBackend, CreatorError};
use crate::dedup::AnilistIdentity;
use crate::media::{MediaStore, MAX_MEDIA_BYTES};
use crate::metrics::{is_metrics_authorized, track_http_metrics, ApiMetrics};
use crate::models::{
    AdminChapterSort, BatchContributeItem, BatchContributeRequest, BatchContributeResponse,
    CatalogCheckRequest, CatalogCheckResponse, ChapterCountsResponse, CommentRecord, CommentSort,
    CommentVoteResponse, CommentsResponse, EnrichWorkResponse, GenreListResponse,
    PostCommentRequest, RankingsResponse, RateRequest, ReportCommentRequest, ReportCommentResponse,
    ReviewsResponse, SyncChaptersRequest, SyncChaptersResponse, UpdateWorkMetadataRequest,
    WorkChaptersResponse, WorkListResponse, WorkResolveRequest, WorkSummary,
};
use crate::normalize::normalize_text;
use crate::proposals::{WorkMatch, WorkQuery};
use crate::rate_limit::client_ip_key;
pub use crate::rate_limit::WriteRateLimiter;
use crate::store::{
    has_private_index_tag, is_self_hosted_cover_url, CatalogBackend, DeleteCommentOutcome,
};

use self::admin::{
    approve_proposal, deny_non_admin, get_admin_overview, get_admin_telemetry,
    list_admin_proposals, reject_proposal,
};
use self::creators::{
    create_creator_chapter, create_creator_series, delete_creator_chapter, delete_creator_series,
    get_catalog_cover, get_creator_chapter_pages, get_creator_media, get_creator_series,
    list_creator_series, report_creator_series, toggle_follow_creator, update_creator_series,
    upload_creator_media,
};
use self::lists::{
    clone_user_list, create_my_list, delete_my_library, delete_my_list, get_user_list,
    list_my_library, list_my_lists, list_public_lists, replace_my_list_items,
    sync_my_category_lists, toggle_follow_list, update_my_list, upsert_my_library,
};

const COMMENT_RATE_WINDOW: Duration = Duration::from_secs(60);
const COMMENT_RATE_MAX_PER_WINDOW: usize = 5;
pub(crate) const MEDIA_RATE_WINDOW: Duration = Duration::from_secs(300);
pub(crate) const MEDIA_RATE_MAX_PER_WINDOW: usize = 120;
const CHAPTER_SYNC_RATE_WINDOW: Duration = Duration::from_secs(60);
const CHAPTER_SYNC_RATE_MAX_PER_WINDOW: usize = 60;
const ENRICH_RATE_WINDOW: Duration = Duration::from_secs(60);
const ENRICH_RATE_MAX_PER_WINDOW: usize = 10;
const BATCH_CONTRIBUTE_RATE_WINDOW: Duration = Duration::from_secs(60);
const BATCH_CONTRIBUTE_RATE_MAX_PER_WINDOW: usize = 30;
const BATCH_CONTRIBUTE_MAX_ITEMS: usize = 50;
const BATCH_CONTRIBUTE_MAX_AUTO_ENRICH: usize = 3;
const CATALOG_CHECK_RATE_WINDOW: Duration = Duration::from_secs(60);
const CATALOG_CHECK_RATE_MAX_PER_WINDOW: usize = 60;
const CATALOG_CHECK_MAX_ITEMS: usize = 200;
const MAX_BATCH_CONTRIBUTE_BODY_BYTES: usize = 1_048_576;
const READ_RATE_WINDOW: Duration = Duration::from_secs(60);
const READ_ANON_RATE_MAX_PER_WINDOW: usize = 90;
const READ_AUTH_RATE_MAX_PER_WINDOW: usize = 180;
const WRITE_RATE_WINDOW: Duration = Duration::from_secs(60);
const WRITE_RATE_MAX_PER_WINDOW: usize = 60;
const INSPECT_SITE_RATE_WINDOW: Duration = Duration::from_secs(60);
const INSPECT_SITE_RATE_MAX_PER_WINDOW: usize = 12;
pub const INSPECT_SITE_MAX_CONCURRENT: usize = 8;
pub(crate) const LIST_WORKS_MAX_LIMIT: usize = 60;
const LIST_WORKS_ANON_MAX_OFFSET: usize = 1_800;
pub(crate) const LIST_WORKS_AUTH_MAX_OFFSET: usize = 10_000;
pub(crate) const MAX_SEARCH_QUERY_CHARS: usize = 120;
const ADMIN_CHAPTERS_MAX_LIMIT: usize = 100;
const ADMIN_CHAPTERS_MAX_OFFSET: usize = 1_000_000;
const ADMIN_PROPOSALS_LIMIT: usize = 25;
const ADMIN_TELEMETRY_MAX_DAYS: u16 = 365;

pub(crate) fn check_read_rate(
    state: &AppState,
    headers: &HeaderMap,
    viewer_sub: Option<&str>,
) -> bool {
    match viewer_sub {
        Some(sub) => state.rate_limiter.allow(
            &format!("read:sub:{sub}"),
            READ_AUTH_RATE_MAX_PER_WINDOW,
            READ_RATE_WINDOW,
        ),
        None => state.rate_limiter.allow(
            &format!("read:ip:{}", client_ip_key(headers)),
            READ_ANON_RATE_MAX_PER_WINDOW,
            READ_RATE_WINDOW,
        ),
    }
}

pub(crate) fn check_write_rate(state: &AppState, actor_sub: &str, scope: &str) -> bool {
    state.rate_limiter.allow(
        &format!("write:{scope}:{actor_sub}"),
        WRITE_RATE_MAX_PER_WINDOW,
        WRITE_RATE_WINDOW,
    )
}

fn rate_limited_response() -> axum::response::Response {
    (StatusCode::TOO_MANY_REQUESTS, [(header::RETRY_AFTER, "60")]).into_response()
}

#[derive(Clone)]
pub struct AppState {
    pub store: Arc<CatalogBackend>,
    pub creators: Arc<CreatorBackend>,
    pub media: Arc<MediaStore>,
    pub creator_quota_bytes: i64,
    pub auth: AuthVerifier,
    pub rate_limiter: WriteRateLimiter,
    pub inspect_semaphore: Arc<tokio::sync::Semaphore>,
    pub inspect_cache: crate::site_inspect::InspectSiteCache,
    pub enable_auto_enrich: bool,
    pub admin: Arc<AdminConfig>,
    pub metrics: Arc<ApiMetrics>,
}

#[derive(Debug, Deserialize)]
pub struct SitemapQuery {
    pub page: Option<usize>,
    pub limit: Option<usize>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListWorksQuery {
    pub q: Option<String>,
    pub tag: Option<String>,
    pub subtag: Option<String>,
    pub status: Option<String>,
    pub format: Option<String>,
    pub year: Option<i16>,
    pub year_min: Option<i16>,
    pub year_max: Option<i16>,
    pub sort: Option<String>,
    pub limit: Option<usize>,
    pub offset: Option<usize>,
}

#[derive(Debug, Deserialize)]
pub struct ListCommentsQuery {
    pub chapter: Option<f64>,
    #[serde(default)]
    pub sort: CommentSort,
}

#[derive(Debug, Deserialize)]
pub struct ListUserLibraryQuery {
    pub status: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct AdminOverviewQuery {
    #[serde(default)]
    pub sort: AdminChapterSort,
    pub limit: Option<usize>,
    pub offset: Option<usize>,
}

#[derive(Debug, Deserialize)]
pub struct AdminTelemetryQuery {
    pub days: Option<u16>,
}

#[derive(Debug, Deserialize)]
pub struct ListGenresQuery {
    pub parent: Option<String>,
    pub limit: Option<usize>,
}

#[derive(Debug, Deserialize)]
pub struct ListRankingsQuery {
    pub genre: Option<String>,
    pub subgenre: Option<String>,
    pub format: Option<String>,
    pub limit: Option<usize>,
}

#[derive(Debug, Deserialize)]
pub struct ListCreatorSeriesQuery {
    pub q: Option<String>,
    pub lang: Option<String>,
    #[serde(default)]
    pub nsfw: bool,
    pub sort: Option<String>,
    #[serde(default)]
    pub mine: bool,
    #[serde(default)]
    pub following: bool,
}

// CORS_ALLOWED_ORIGIN is a comma-separated list; unset or blank means any origin (local dev); deploy/compose.yaml sets it.
fn parse_origins(origins: Option<String>) -> Vec<header::HeaderValue> {
    origins
        .map(|list| {
            list.split(',')
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(|o| {
                    o.parse()
                        .expect("CORS_ALLOWED_ORIGIN has an invalid origin")
                })
                .collect()
        })
        .unwrap_or_default()
}

fn cors_layer(origins: Vec<header::HeaderValue>) -> CorsLayer {
    let allow = if origins.is_empty() {
        AllowOrigin::any()
    } else {
        AllowOrigin::list(origins)
    };
    CorsLayer::new()
        .allow_origin(allow)
        .allow_methods(Any)
        .allow_headers(Any)
}

pub fn build_router(state: AppState) -> Router {
    let origins = parse_origins(std::env::var("CORS_ALLOWED_ORIGIN").ok());
    let cors = cors_layer(origins.clone());
    let metrics_handle = Arc::clone(&state.metrics);

    let media_upload_route = Router::new()
        .route("/v1/creators/media", post(upload_creator_media))
        .layer(DefaultBodyLimit::max(MAX_MEDIA_BYTES + 4096));

    let batch_contribute_route = Router::new()
        .route("/v1/works/contribute-batch", post(contribute_works_batch))
        .layer(DefaultBodyLimit::max(MAX_BATCH_CONTRIBUTE_BODY_BYTES));

    let mcp_route = Router::new()
        .route(
            "/mcp",
            post(crate::mcp::handle_mcp_post)
                .get(crate::mcp::mcp_method_not_allowed)
                .delete(crate::mcp::mcp_method_not_allowed),
        )
        .layer(DefaultBodyLimit::max(crate::mcp::MCP_MAX_BODY_BYTES))
        .layer(from_fn_with_state(origins.into(), crate::mcp::check_origin));

    let work_routes = Router::new()
        .route("/v1/works/{work_id}", get(get_work))
        .route("/v1/works/{work_id}/details", get(get_work_details))
        .route("/v1/works/{work_id}/metadata", put(update_work_metadata))
        .route("/v1/works/{work_id}/enrich", post(enrich_work))
        .route("/v1/works/{work_id}/rating", put(rate_work))
        .route("/v1/works/{work_id}/reviews", get(list_reviews))
        .route("/v1/works/{work_id}/chapters", get(list_work_chapters))
        .route(
            "/v1/works/{work_id}/chapters/sync",
            post(sync_work_chapters),
        )
        .route(
            "/v1/works/{work_id}/chapters/counts",
            get(list_chapter_counts),
        )
        .route(
            "/v1/works/{work_id}/comments",
            get(list_comments).post(post_comment),
        )
        .route(
            "/v1/works/{work_id}/comments/{comment_id}",
            delete(delete_comment),
        )
        .route(
            "/v1/works/{work_id}/comments/{comment_id}/vote",
            post(toggle_comment_vote),
        )
        .route(
            "/v1/works/{work_id}/comments/{comment_id}/report",
            post(report_comment),
        )
        .route_layer(from_fn_with_state(state.clone(), hide_unpublished_work));

    let api = Router::new()
        .route("/health", get(health))
        .route("/metrics", get(get_metrics))
        .route("/robots.txt", get(api_robots_txt))
        .route(
            "/.well-known/oauth-protected-resource",
            get(crate::mcp::oauth_protected_resource_metadata),
        )
        .route(
            "/.well-known/oauth-protected-resource/mcp",
            get(crate::mcp::oauth_protected_resource_metadata),
        )
        .route("/v1/stats", get(get_stats))
        .route("/v1/sitemap", get(get_sitemap))
        .route("/v1/admin/overview", get(get_admin_overview))
        .route("/v1/admin/telemetry", get(get_admin_telemetry))
        .route("/v1/admin/proposals", get(list_admin_proposals))
        .route(
            "/v1/admin/proposals/{proposal_id}/approve",
            post(approve_proposal),
        )
        .route(
            "/v1/admin/proposals/{proposal_id}/reject",
            post(reject_proposal),
        )
        .route("/v1/works", get(list_works))
        .route("/v1/works/catalog-check", post(catalog_check))
        .route("/v1/works/resolve", post(resolve_work))
        .route(
            "/v1/creators/series",
            get(list_creator_series).post(create_creator_series),
        )
        .route(
            "/v1/creators/series/{id_or_slug}",
            get(get_creator_series)
                .put(update_creator_series)
                .delete(delete_creator_series),
        )
        .route(
            "/v1/creators/series/{series_id}/chapters",
            post(create_creator_chapter),
        )
        .route(
            "/v1/creators/series/{series_id}/chapters/{chapter_id}",
            delete(delete_creator_chapter),
        )
        .route(
            "/v1/creators/series/{series_id}/follow",
            post(toggle_follow_creator),
        )
        .route(
            "/v1/creators/series/{series_id}/report",
            post(report_creator_series),
        )
        .route(
            "/v1/creators/chapters/{chapter_id}/pages",
            get(get_creator_chapter_pages),
        )
        .route("/v1/creators/media/{asset_id}", get(get_creator_media))
        .route("/v1/media/covers/{cover_id}", get(get_catalog_cover))
        .route("/v1/genres", get(list_genres))
        .route("/v1/rankings", get(list_rankings))
        .route("/v1/me/library", get(list_my_library))
        .route(
            "/v1/me/library/{work_id}",
            put(upsert_my_library).delete(delete_my_library),
        )
        .route("/v1/lists", get(list_public_lists))
        .route("/v1/lists/{id_or_slug}", get(get_user_list))
        .route("/v1/lists/{id_or_slug}/follow", post(toggle_follow_list))
        .route("/v1/lists/{id_or_slug}/clone", post(clone_user_list))
        .route("/v1/me/lists", get(list_my_lists).post(create_my_list))
        .route("/v1/me/lists/sync-categories", post(sync_my_category_lists))
        .route(
            "/v1/me/lists/{list_id}",
            patch(update_my_list).delete(delete_my_list),
        )
        .route("/v1/me/lists/{list_id}/items", put(replace_my_list_items))
        .route("/v1/plugins/inspect-site", post(inspect_plugin_site))
        .merge(work_routes)
        .merge(media_upload_route)
        .merge(batch_contribute_route)
        .merge(mcp_route)
        .layer(axum::middleware::from_fn_with_state(
            metrics_handle,
            track_http_metrics,
        ))
        .layer(TraceLayer::new_for_http())
        .layer(cors)
        .with_state(state.clone());
    // Wraps the finished router because a layer inside it runs after the path is matched.
    Router::new()
        .fallback_service(api)
        .layer(from_fn_with_state(state, follow_work_redirect))
        .layer(from_fn(keep_api_out_of_search))
}

/// Keeps raw API answers and images out of search results. Pages can still show and load them.
async fn keep_api_out_of_search(req: Request, next: Next) -> axum::response::Response {
    let mut response = next.run(req).await;
    response
        .headers_mut()
        .insert("x-robots-tag", HeaderValue::from_static("noindex"));
    response
}

/// Answers as if an unpublished comic did not exist, except to its creator.
async fn hide_unpublished_work(
    State(state): State<AppState>,
    Path(params): Path<HashMap<String, String>>,
    req: Request,
    next: Next,
) -> Result<axum::response::Response, StatusCode> {
    let work_id = params.get("work_id").ok_or(StatusCode::NOT_FOUND)?;
    let hidden_from = |viewer_sub: Option<String>| {
        let store = Arc::clone(&state.store);
        async move {
            store
                .is_hidden_from(work_id, viewer_sub.as_deref())
                .await
                .map_err(|err| {
                    tracing::error!(error = %err, "unpublished work lookup failed");
                    StatusCode::INTERNAL_SERVER_ERROR
                })
        }
    };
    if hidden_from(None).await? {
        let viewer = state.auth.authenticate(req.headers()).await;
        if viewer.is_none() || hidden_from(viewer.map(|v| v.sub)).await? {
            return Err(StatusCode::NOT_FOUND);
        }
        // Some of these pages are cached publicly, which must not happen with a creator's copy.
        let mut response = next.run(req).await;
        response.headers_mut().insert(
            header::CACHE_CONTROL,
            HeaderValue::from_static("private, no-store"),
        );
        return Ok(response);
    }
    Ok(next.run(req).await)
}

/// Serves a request for a merged work from the work that replaced it.
async fn follow_work_redirect(
    State(state): State<AppState>,
    mut req: Request,
    next: Next,
) -> axum::response::Response {
    let path = req.uri().path();
    let old_id = ["/v1/works/", "/v1/me/library/"]
        .iter()
        .find_map(|prefix| path.strip_prefix(prefix))
        .and_then(|rest| rest.split('/').next())
        .filter(|id| id.starts_with("wrk_"));
    if let Some(old_id) = old_id {
        match state.store.redirected_work_id(old_id).await {
            Ok(Some(new_id)) => {
                if let Ok(uri) = req.uri().to_string().replacen(old_id, &new_id, 1).parse() {
                    *req.uri_mut() = uri;
                }
            }
            Ok(None) => {}
            Err(err) => tracing::error!(error = %err, "work redirect lookup failed"),
        }
    }
    next.run(req).await
}

async fn inspect_plugin_site(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<crate::site_inspect::InspectSiteRequest>,
) -> axum::response::Response {
    if !state.rate_limiter.allow(
        &format!("inspect:ip:{}", client_ip_key(&headers)),
        INSPECT_SITE_RATE_MAX_PER_WINDOW,
        INSPECT_SITE_RATE_WINDOW,
    ) {
        return rate_limited_response();
    }
    let validated = match crate::site_inspect::validate_public_https_url(&req.url) {
        Ok(url) => url,
        Err(crate::site_inspect::InspectError::BadRequest(msg)) => {
            return (
                StatusCode::BAD_REQUEST,
                [(header::CACHE_CONTROL, "no-store")],
                Json(serde_json::json!({ "error": msg })),
            )
                .into_response();
        }
        Err(crate::site_inspect::InspectError::Upstream(msg)) => {
            return (
                StatusCode::BAD_GATEWAY,
                [(header::CACHE_CONTROL, "no-store")],
                Json(serde_json::json!({ "error": msg })),
            )
                .into_response();
        }
    };
    let cache_key = validated.as_str().to_string();
    if let Some(cached) = state.inspect_cache.get(&cache_key) {
        return ([(header::CACHE_CONTROL, "no-store")], Json(cached)).into_response();
    }
    let Ok(_permit) = state.inspect_semaphore.clone().try_acquire_owned() else {
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            [
                (header::CACHE_CONTROL, "no-store"),
                (header::RETRY_AFTER, "5"),
            ],
            Json(serde_json::json!({ "error": "Site inspector is busy, please retry shortly" })),
        )
            .into_response();
    };
    match crate::site_inspect::inspect_site_url(validated.as_str()).await {
        Ok(res) => {
            state.inspect_cache.insert(cache_key, res.clone());
            ([(header::CACHE_CONTROL, "no-store")], Json(res)).into_response()
        }
        Err(crate::site_inspect::InspectError::BadRequest(msg)) => (
            StatusCode::BAD_REQUEST,
            [(header::CACHE_CONTROL, "no-store")],
            Json(serde_json::json!({ "error": msg })),
        )
            .into_response(),
        Err(crate::site_inspect::InspectError::Upstream(msg)) => (
            StatusCode::BAD_GATEWAY,
            [(header::CACHE_CONTROL, "no-store")],
            Json(serde_json::json!({ "error": msg })),
        )
            .into_response(),
    }
}

async fn list_genres(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<ListGenresQuery>,
) -> Result<axum::response::Response, StatusCode> {
    if !check_read_rate(&state, &headers, None) {
        return Ok(rate_limited_response());
    }
    let genres = state
        .store
        .list_genres(q.parent.as_deref(), q.limit.unwrap_or(36))
        .await
        .map_err(|err| {
            tracing::error!(error = %err, "list_genres failed");
            StatusCode::INTERNAL_SERVER_ERROR
        })?;
    Ok((
        [(header::CACHE_CONTROL, "public, max-age=120, s-maxage=300")],
        Json(GenreListResponse { genres }),
    )
        .into_response())
}

async fn list_rankings(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<ListRankingsQuery>,
) -> Result<axum::response::Response, StatusCode> {
    let viewer = state.auth.authenticate(&headers).await;
    let viewer_sub = viewer.as_ref().map(|a| a.sub.as_str());
    if !check_read_rate(&state, &headers, viewer_sub) {
        return Ok(rate_limited_response());
    }
    let clean_genre = q
        .genre
        .as_deref()
        .map(crate::store::normalize_tag_key)
        .filter(|s| !s.is_empty());
    let clean_subgenre = q
        .subgenre
        .as_deref()
        .map(crate::store::normalize_tag_key)
        .filter(|s| !s.is_empty());
    let clean_format = q
        .format
        .as_deref()
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| matches!(s.as_str(), "manga" | "manhwa" | "manhua"));
    let limit = q.limit.unwrap_or(10).clamp(1, 25);

    let rankings = state
        .store
        .list_rankings(
            clean_genre.as_deref(),
            clean_subgenre.as_deref(),
            clean_format.as_deref(),
            limit,
            viewer_sub,
        )
        .await
        .map_err(|err| {
            tracing::error!(error = %err, "list_rankings failed");
            StatusCode::INTERNAL_SERVER_ERROR
        })?;

    let cache_ctrl = if viewer_sub.is_some() {
        "private, no-store"
    } else {
        "public, max-age=120, s-maxage=300"
    };
    Ok((
        [(header::CACHE_CONTROL, cache_ctrl)],
        Json(RankingsResponse {
            genre: clean_genre,
            subgenre: clean_subgenre,
            format: clean_format,
            rankings,
        }),
    )
        .into_response())
}

async fn health(State(state): State<AppState>) -> (StatusCode, Json<serde_json::Value>) {
    match state.store.as_ref() {
        CatalogBackend::Memory(_) => (
            StatusCode::OK,
            Json(serde_json::json!({
                "status": "ok",
                "service": "komikumo-api",
                "storage": "memory",
                "creatorsPublishing": true
            })),
        ),
        CatalogBackend::Postgres(pg) => {
            let db_ok = matches!(
                tokio::time::timeout(Duration::from_secs(3), pg.health_check()).await,
                Ok(Ok(()))
            );
            if db_ok {
                (
                    StatusCode::OK,
                    Json(serde_json::json!({
                        "status": "ok",
                        "service": "komikumo-api",
                        "storage": "postgres",
                        "creatorsPublishing": true
                    })),
                )
            } else {
                (
                    StatusCode::SERVICE_UNAVAILABLE,
                    Json(serde_json::json!({
                        "status": "degraded",
                        "service": "komikumo-api",
                        "storage": "postgres",
                        "creatorsPublishing": true
                    })),
                )
            }
        }
    }
}

/// Search engines run the site's JavaScript, so they must be able to fetch what public pages load.
/// Link previews only need the cover. `keep_api_out_of_search` stops the answers from being listed.
const API_ROBOTS_TXT: &str = "\
User-agent: Googlebot
User-agent: Bingbot
User-agent: Applebot
User-agent: DuckDuckBot
Allow: /v1/works
Allow: /v1/lists
Allow: /v1/creators/series
Allow: /v1/creators/chapters/
Allow: /v1/creators/media/
Allow: /v1/media/covers/
Allow: /v1/genres
Allow: /v1/rankings
Allow: /v1/stats
Disallow: /

User-agent: facebookexternalhit
User-agent: Twitterbot
User-agent: LinkedInBot
User-agent: Slackbot
User-agent: Discordbot
User-agent: TelegramBot
User-agent: WhatsApp
Allow: /v1/media/covers/
Allow: /v1/creators/media/
Disallow: /

User-agent: *
Disallow: /
";

async fn api_robots_txt() -> impl IntoResponse {
    (
        [
            (header::CONTENT_TYPE, "text/plain; charset=utf-8"),
            (header::CACHE_CONTROL, "public, max-age=86400"),
        ],
        API_ROBOTS_TXT,
    )
}

async fn get_stats(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<axum::response::Response, StatusCode> {
    if !check_read_rate(&state, &headers, None) {
        return Ok(rate_limited_response());
    }
    let stats = state.store.stats().await.map_err(|err| {
        tracing::error!(error = %err, "get_stats failed");
        StatusCode::INTERNAL_SERVER_ERROR
    })?;
    Ok((
        [(header::CACHE_CONTROL, "public, max-age=30, s-maxage=120")],
        Json(stats),
    )
        .into_response())
}

async fn get_metrics(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> axum::response::Response {
    let expected = std::env::var("METRICS_BEARER_TOKEN").ok();
    if !is_metrics_authorized(&headers, expected.as_deref()) {
        return (
            StatusCode::UNAUTHORIZED,
            [(header::WWW_AUTHENTICATE, "Bearer")],
        )
            .into_response();
    }
    let body = state
        .metrics
        .render_prometheus(state.store.pool_stats(), state.rate_limiter.bucket_count());
    (
        StatusCode::OK,
        [
            (
                header::CONTENT_TYPE,
                "text/plain; version=0.0.4; charset=utf-8",
            ),
            (header::CACHE_CONTROL, "private, no-store"),
        ],
        body,
    )
        .into_response()
}

async fn get_sitemap(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<SitemapQuery>,
) -> Result<axum::response::Response, StatusCode> {
    if !check_read_rate(&state, &headers, None) {
        return Ok(rate_limited_response());
    }
    let page = query.page.unwrap_or(1).max(1);
    let page_size = query.limit.unwrap_or(25_000).clamp(1, 25_000);
    let sitemap = state
        .store
        .sitemap_index_page(page, page_size)
        .await
        .map_err(|err| {
            tracing::error!(error = %err, "get_sitemap failed");
            StatusCode::INTERNAL_SERVER_ERROR
        })?;
    Ok((
        [(header::CACHE_CONTROL, "public, max-age=300, s-maxage=3600")],
        Json(sitemap),
    )
        .into_response())
}

fn internal_error(context: &'static str) -> impl Fn(sqlx::Error) -> StatusCode {
    move |err| {
        tracing::error!(error = %err, "{context} failed");
        StatusCode::INTERNAL_SERVER_ERROR
    }
}

async fn list_works(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<ListWorksQuery>,
) -> Result<axum::response::Response, StatusCode> {
    let viewer = state.auth.authenticate(&headers).await;
    let viewer_sub = viewer.as_ref().map(|v| v.sub.as_str());
    if !check_read_rate(&state, &headers, viewer_sub) {
        return Ok(rate_limited_response());
    }
    let offset = query.offset.unwrap_or(0);
    let max_offset = if viewer.is_some() {
        LIST_WORKS_AUTH_MAX_OFFSET
    } else {
        LIST_WORKS_ANON_MAX_OFFSET
    };
    if offset > max_offset {
        return Err(StatusCode::BAD_REQUEST);
    }
    let capped_q = query
        .q
        .as_deref()
        .map(|s| s.chars().take(MAX_SEARCH_QUERY_CHARS).collect::<String>());
    let filter = crate::store::ListWorksFilter {
        query: capped_q.as_deref(),
        tag: query.tag.as_deref(),
        subtag: query.subtag.as_deref(),
        status: query.status.as_deref(),
        format: query.format.as_deref(),
        year: query.year,
        year_min: query.year_min,
        year_max: query.year_max,
        sort: query.sort.as_deref(),
        limit: query.limit.unwrap_or(60).clamp(1, LIST_WORKS_MAX_LIMIT),
        offset,
    };
    let works = state
        .store
        .list_works(&filter, viewer_sub)
        .await
        .map_err(|err| {
            tracing::error!(error = %err, "list_works failed");
            StatusCode::INTERNAL_SERVER_ERROR
        })?;
    let cache_control = if viewer.is_some() {
        "private, max-age=30"
    } else {
        "public, max-age=30, s-maxage=120"
    };
    Ok((
        [
            (header::CACHE_CONTROL, cache_control),
            (header::VARY, "Authorization"),
        ],
        Json(WorkListResponse { works }),
    )
        .into_response())
}

fn spawn_enrich_and_mirror(
    store: Arc<CatalogBackend>,
    media: Arc<MediaStore>,
    work_id: String,
    title: String,
) {
    tokio::spawn(async move {
        if let Some(mut enrichment) = crate::anilist::fetch_anilist_metadata(&title).await {
            if let Some(raw_cover) = enrichment.cover_url.as_deref() {
                if let Some(hosted) = media.mirror_cover_from_trusted_url(raw_cover).await {
                    enrichment.cover_url = Some(hosted);
                }
            }
            if let Err(err) = store.enrich_work_metadata(&work_id, enrichment, None).await {
                tracing::warn!(work_id = %work_id, error = %err, "Enriching work failed");
            }
        }
    });
}

struct Submission {
    /// The work the submission refers to, or `None` while its title waits for review.
    work: Option<WorkSummary>,
    chapters_synced: usize,
}

/// Applies a signed-in submission whose title and IDs agree. Everything else only becomes a
/// proposal, and the caller still gets the matching work to read.
async fn submit_work(
    state: &AppState,
    item: BatchContributeItem,
    viewer_sub: Option<&str>,
) -> Result<Submission, sqlx::Error> {
    let req = WorkResolveRequest {
        title: item.title.clone(),
        author: item.author.clone(),
        fingerprint: item.fingerprint.clone(),
        synopsis: item.synopsis.clone(),
        status: item.status.clone(),
        release_year: item.release_year,
        cover_url: item.cover_url.clone(),
    };
    let found = state
        .store
        .find_work(&WorkQuery::from_request(&req))
        .await?;

    if viewer_sub.is_none() || found.as_ref().is_some_and(|m| !m.agrees) {
        if !has_private_index_tag(
            item.fingerprint
                .canonical_tags
                .as_deref()
                .unwrap_or_default(),
        ) {
            state.store.propose(found.as_ref(), &item).await?;
        }
        let work = match found {
            Some(m) => state.store.get_work(&m.work_id, viewer_sub).await?,
            None => None,
        };
        return Ok(Submission {
            work,
            chapters_synced: 0,
        });
    }

    let mut summary = state.store.resolve_or_create(req, viewer_sub).await?;
    let mut chapters_synced = 0;
    if !item.chapters.is_empty() {
        if let Ok(Some(synced)) = state
            .store
            .sync_work_chapters(&summary.work_id, item.chapters.clone())
            .await
        {
            chapters_synced = synced.synced_count;
            summary.chapter_count = synced.total_chapters;
        }
    }
    if !item.tracker_listings.is_empty() || !item.source_signals.is_empty() {
        let _ = state
            .store
            .record_tracker_and_source_signals(
                &summary.work_id,
                &item.tracker_listings,
                &item.source_signals,
            )
            .await;
    }
    // Tracker titles that do not resemble the work are not added as aliases without review.
    if !item.tracker_listings.is_empty() {
        let applied = WorkMatch {
            work_id: summary.work_id.clone(),
            agrees: true,
            ids_owned_elsewhere: false,
        };
        state.store.propose(Some(&applied), &item).await?;
    }
    Ok(Submission {
        work: Some(summary),
        chapters_synced,
    })
}

async fn resolve_work(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<WorkResolveRequest>,
) -> Result<Json<WorkSummary>, StatusCode> {
    if normalize_text(&req.title).is_empty() {
        return Err(StatusCode::BAD_REQUEST);
    }
    let viewer = state.auth.authenticate(&headers).await;
    let bucket = viewer
        .as_ref()
        .map(|a| format!("resolve:{}", a.sub))
        .unwrap_or_else(|| format!("resolve:ip:{}", client_ip_key(&headers)));
    if !state.rate_limiter.allow(
        &bucket,
        CATALOG_CHECK_RATE_MAX_PER_WINDOW,
        CATALOG_CHECK_RATE_WINDOW,
    ) {
        return Err(StatusCode::TOO_MANY_REQUESTS);
    }
    let item = BatchContributeItem {
        title: req.title,
        author: req.author,
        fingerprint: req.fingerprint,
        synopsis: req.synopsis,
        status: req.status,
        release_year: req.release_year,
        cover_url: req.cover_url,
        ..Default::default()
    };
    let summary = submit_work(&state, item, viewer.as_ref().map(|v| v.sub.as_str()))
        .await
        .map_err(internal_error("resolve_work"))?
        .work
        .ok_or(StatusCode::NOT_FOUND)?;

    let needs_cover = summary
        .cover_url
        .as_deref()
        .is_none_or(|u| !is_self_hosted_cover_url(u));
    if state.enable_auto_enrich && (summary.synopsis.is_none() || needs_cover) {
        spawn_enrich_and_mirror(
            Arc::clone(&state.store),
            Arc::clone(&state.media),
            summary.work_id.clone(),
            summary.canonical_title.clone(),
        );
    }

    Ok(Json(summary))
}

async fn catalog_check(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<CatalogCheckRequest>,
) -> Result<Json<CatalogCheckResponse>, StatusCode> {
    if req.items.is_empty() {
        return Ok(Json(CatalogCheckResponse {
            results: Vec::new(),
        }));
    }
    if req.items.len() > CATALOG_CHECK_MAX_ITEMS {
        return Err(StatusCode::BAD_REQUEST);
    }

    let actor = state.auth.authenticate(&headers).await;
    let bucket = actor
        .as_ref()
        .map(|a| format!("check:{}", a.sub))
        .unwrap_or_else(|| format!("check:ip:{}", client_ip_key(&headers)));
    if !state.rate_limiter.allow(
        &bucket,
        CATALOG_CHECK_RATE_MAX_PER_WINDOW,
        CATALOG_CHECK_RATE_WINDOW,
    ) {
        return Err(StatusCode::TOO_MANY_REQUESTS);
    }

    let viewer_sub = actor.as_ref().map(|v| v.sub.as_str());
    let results = state
        .store
        .catalog_check(&req.items, viewer_sub)
        .await
        .map_err(|err| {
            tracing::error!(error = %err, "catalog_check failed");
            StatusCode::INTERNAL_SERVER_ERROR
        })?;

    if state.enable_auto_enrich {
        let mut spawned = 0usize;
        for res in &results {
            if spawned >= 2 {
                break;
            }
            if let Some(work) = res.work.as_ref() {
                let needs_cover = work
                    .cover_url
                    .as_deref()
                    .is_none_or(|u| !is_self_hosted_cover_url(u));
                if work.synopsis.is_none() || needs_cover {
                    spawned += 1;
                    spawn_enrich_and_mirror(
                        Arc::clone(&state.store),
                        Arc::clone(&state.media),
                        work.work_id.clone(),
                        work.canonical_title.clone(),
                    );
                }
            }
        }
    }

    Ok(Json(CatalogCheckResponse { results }))
}

async fn contribute_works_batch(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<BatchContributeRequest>,
) -> Result<Json<BatchContributeResponse>, StatusCode> {
    if req.items.is_empty() {
        return Ok(Json(BatchContributeResponse {
            processed: 0,
            skipped: 0,
            chapters_synced: 0,
            work_ids: Vec::new(),
            works: Vec::new(),
        }));
    }
    if req.items.len() > BATCH_CONTRIBUTE_MAX_ITEMS {
        return Err(StatusCode::BAD_REQUEST);
    }

    let actor = state.auth.authenticate(&headers).await;
    let bucket = actor
        .as_ref()
        .map(|a| format!("batch:{}", a.sub))
        .unwrap_or_else(|| format!("batch:ip:{}", client_ip_key(&headers)));
    if !state.rate_limiter.allow(
        &bucket,
        BATCH_CONTRIBUTE_RATE_MAX_PER_WINDOW,
        BATCH_CONTRIBUTE_RATE_WINDOW,
    ) {
        return Err(StatusCode::TOO_MANY_REQUESTS);
    }

    let viewer_sub = actor.as_ref().map(|v| v.sub.as_str());
    let mut processed = 0usize;
    let mut skipped = 0usize;
    let mut chapters_synced = 0usize;
    let mut work_ids = Vec::with_capacity(req.items.len());
    let mut works = Vec::with_capacity(req.items.len());
    let mut auto_enrich_spawned = 0usize;

    for item in req.items {
        if normalize_text(&item.title).is_empty()
            || has_private_index_tag(
                item.fingerprint
                    .canonical_tags
                    .as_deref()
                    .unwrap_or_default(),
            )
        {
            skipped += 1;
            continue;
        }

        let submission = submit_work(&state, item, viewer_sub)
            .await
            .map_err(internal_error("contribute_works_batch"))?;
        processed += 1;
        chapters_synced += submission.chapters_synced;
        let Some(summary) = submission.work else {
            continue;
        };

        let needs_cover = summary
            .cover_url
            .as_deref()
            .is_none_or(|u| !is_self_hosted_cover_url(u));
        if state.enable_auto_enrich
            && auto_enrich_spawned < BATCH_CONTRIBUTE_MAX_AUTO_ENRICH
            && (summary.synopsis.is_none() || needs_cover)
        {
            auto_enrich_spawned += 1;
            spawn_enrich_and_mirror(
                Arc::clone(&state.store),
                Arc::clone(&state.media),
                summary.work_id.clone(),
                summary.canonical_title.clone(),
            );
        }

        work_ids.push(summary.work_id.clone());
        works.push(summary);
    }

    Ok(Json(BatchContributeResponse {
        processed,
        skipped,
        chapters_synced,
        work_ids,
        works,
    }))
}

/// A work plus what only its own page needs to know.
#[derive(Serialize)]
struct WorkResponse {
    #[serde(flatten)]
    work: WorkSummary,
    /// Tells the site to keep this page out of search results.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    noindex: bool,
}

async fn get_work(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(work_id): Path<String>,
) -> Result<axum::response::Response, StatusCode> {
    let viewer = state.auth.authenticate(&headers).await;
    let viewer_sub = viewer.as_ref().map(|v| v.sub.as_str());
    if !check_read_rate(&state, &headers, viewer_sub) {
        return Ok(rate_limited_response());
    }
    let work = state
        .store
        .get_work(&work_id, viewer_sub)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
        .ok_or(StatusCode::NOT_FOUND)?;
    let noindex = state
        .store
        .is_kept_from_search(&work)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    let cache_control = if viewer.is_some() {
        "private, max-age=30"
    } else {
        "public, max-age=60, s-maxage=300"
    };
    Ok((
        [
            (header::CACHE_CONTROL, cache_control),
            (header::VARY, "Authorization"),
        ],
        Json(WorkResponse { work, noindex }),
    )
        .into_response())
}

async fn get_work_details(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(work_id): Path<String>,
) -> Result<axum::response::Response, StatusCode> {
    let viewer = state.auth.authenticate(&headers).await;
    let viewer_sub = viewer.as_ref().map(|v| v.sub.as_str());
    if !check_read_rate(&state, &headers, viewer_sub) {
        return Ok(rate_limited_response());
    }
    let mut details = state
        .store
        .get_work_details(&work_id)
        .await
        .map_err(|err| {
            tracing::error!(error = %err, "get_work_details failed");
            StatusCode::INTERNAL_SERVER_ERROR
        })?
        .ok_or(StatusCode::NOT_FOUND)?;
    // Gate crowdsourced opaque sourceAvailability behind GLC OIDC authentication so anonymous
    // web scrapers only receive public catalog metadata (aliases, trackers, official links).
    if viewer.is_none() {
        details.source_availability.clear();
    }
    let cache_control = if viewer.is_some() {
        "private, max-age=60"
    } else {
        "public, max-age=60, s-maxage=300"
    };
    Ok((
        [
            (header::CACHE_CONTROL, cache_control),
            (header::VARY, "Authorization"),
        ],
        Json(details),
    )
        .into_response())
}

async fn rate_work(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(work_id): Path<String>,
    Json(req): Json<RateRequest>,
) -> Result<Json<WorkSummary>, StatusCode> {
    let actor = state
        .auth
        .authenticate(&headers)
        .await
        .ok_or(StatusCode::UNAUTHORIZED)?;
    if !check_write_rate(&state, &actor.sub, "rating") {
        return Err(StatusCode::TOO_MANY_REQUESTS);
    }
    state
        .store
        .rate_work(&work_id, &actor.sub, &actor.handle, req)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
        .map(Json)
        .ok_or(StatusCode::NOT_FOUND)
}

async fn list_reviews(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(work_id): Path<String>,
) -> Result<axum::response::Response, StatusCode> {
    if !check_read_rate(&state, &headers, None) {
        return Ok(rate_limited_response());
    }
    let reviews = state
        .store
        .list_reviews(&work_id)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
        .ok_or(StatusCode::NOT_FOUND)?;
    Ok((
        [(header::CACHE_CONTROL, "public, max-age=30, s-maxage=120")],
        Json(ReviewsResponse { reviews }),
    )
        .into_response())
}

async fn update_work_metadata(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(work_id): Path<String>,
    Json(req): Json<UpdateWorkMetadataRequest>,
) -> Result<axum::response::Response, StatusCode> {
    if let Some(denied) = deny_non_admin(&state, &headers).await {
        return Ok(denied);
    }
    let work = state
        .store
        .update_work_metadata(&work_id, req, None)
        .await
        .map_err(internal_error("update_work_metadata"))?
        .ok_or(StatusCode::NOT_FOUND)?;
    Ok(Json(work).into_response())
}

async fn enrich_work(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(work_id): Path<String>,
) -> Result<Json<EnrichWorkResponse>, StatusCode> {
    let actor = state
        .auth
        .authenticate(&headers)
        .await
        .ok_or(StatusCode::UNAUTHORIZED)?;
    if !state.rate_limiter.allow(
        &format!("enrich:{}", actor.sub),
        ENRICH_RATE_MAX_PER_WINDOW,
        ENRICH_RATE_WINDOW,
    ) {
        return Err(StatusCode::TOO_MANY_REQUESTS);
    }
    let existing = state
        .store
        .get_work(&work_id, Some(&actor.sub))
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
        .ok_or(StatusCode::NOT_FOUND)?;

    let Some(mut enrichment) =
        crate::anilist::fetch_anilist_metadata(&existing.canonical_title).await
    else {
        return Ok(Json(EnrichWorkResponse {
            work: existing,
            enriched: false,
        }));
    };

    if !AnilistIdentity::new(&enrichment).describes(
        &normalize_text(&existing.canonical_title),
        existing.author.as_deref().map(normalize_text).as_deref(),
        &existing.external_ids.clone().unwrap_or_default(),
    ) {
        return Ok(Json(EnrichWorkResponse {
            work: existing,
            enriched: false,
        }));
    }

    if let Some(raw_cover) = enrichment.cover_url.as_deref() {
        if let Some(hosted) = state.media.mirror_cover_from_trusted_url(raw_cover).await {
            enrichment.cover_url = Some(hosted);
        }
    }

    let updated = state
        .store
        .enrich_work_metadata(&work_id, enrichment, Some(&actor.sub))
        .await
        .map_err(|err| {
            tracing::error!(error = %err, "enrich_work failed");
            StatusCode::INTERNAL_SERVER_ERROR
        })?
        .ok_or(StatusCode::NOT_FOUND)?;

    Ok(Json(EnrichWorkResponse {
        work: updated,
        enriched: true,
    }))
}

async fn list_work_chapters(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(work_id): Path<String>,
) -> Result<axum::response::Response, StatusCode> {
    if !check_read_rate(&state, &headers, None) {
        return Ok(rate_limited_response());
    }
    let chapters = state
        .store
        .list_work_chapters(&work_id)
        .await
        .map_err(|err| {
            tracing::error!(error = %err, "list_work_chapters failed");
            StatusCode::INTERNAL_SERVER_ERROR
        })?
        .ok_or(StatusCode::NOT_FOUND)?;
    Ok((
        [(header::CACHE_CONTROL, "public, max-age=60, s-maxage=300")],
        Json(WorkChaptersResponse { chapters }),
    )
        .into_response())
}

async fn sync_work_chapters(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(work_id): Path<String>,
    Json(req): Json<SyncChaptersRequest>,
) -> Result<Json<SyncChaptersResponse>, StatusCode> {
    let actor = state.auth.authenticate(&headers).await;
    let bucket = actor
        .as_ref()
        .map(|a| format!("chsync:{}", a.sub))
        .unwrap_or_else(|| format!("chsync:ip:{}:{work_id}", client_ip_key(&headers)));
    if !state.rate_limiter.allow(
        &bucket,
        CHAPTER_SYNC_RATE_MAX_PER_WINDOW,
        CHAPTER_SYNC_RATE_WINDOW,
    ) {
        return Err(StatusCode::TOO_MANY_REQUESTS);
    }
    if actor.is_none() {
        let work = state
            .store
            .get_work(&work_id, None)
            .await
            .map_err(internal_error("sync_work_chapters"))?
            .ok_or(StatusCode::NOT_FOUND)?;
        let target = WorkMatch {
            work_id: work.work_id.clone(),
            agrees: true,
            ids_owned_elsewhere: false,
        };
        let item = BatchContributeItem {
            chapters: req.chapters,
            ..Default::default()
        };
        state
            .store
            .propose(Some(&target), &item)
            .await
            .map_err(internal_error("sync_work_chapters propose"))?;
        return Ok(Json(SyncChaptersResponse {
            work_id: work.work_id,
            synced_count: 0,
            total_chapters: work.chapter_count,
        }));
    }
    state
        .store
        .sync_work_chapters(&work_id, req.chapters)
        .await
        .map_err(|err| {
            tracing::error!(error = %err, "sync_work_chapters failed");
            StatusCode::INTERNAL_SERVER_ERROR
        })?
        .map(Json)
        .ok_or(StatusCode::NOT_FOUND)
}

async fn list_chapter_counts(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(work_id): Path<String>,
) -> Result<axum::response::Response, StatusCode> {
    if !check_read_rate(&state, &headers, None) {
        return Ok(rate_limited_response());
    }
    let counts = state
        .store
        .list_chapter_counts(&work_id)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
        .ok_or(StatusCode::NOT_FOUND)?;
    Ok((
        [(header::CACHE_CONTROL, "public, max-age=30, s-maxage=120")],
        Json(ChapterCountsResponse { counts }),
    )
        .into_response())
}

async fn list_comments(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(work_id): Path<String>,
    Query(query): Query<ListCommentsQuery>,
) -> Result<axum::response::Response, StatusCode> {
    let viewer = state.auth.authenticate(&headers).await;
    let viewer_sub = viewer.as_ref().map(|v| v.sub.as_str());
    if !check_read_rate(&state, &headers, viewer_sub) {
        return Ok(rate_limited_response());
    }
    let comments = state
        .store
        .list_comments(&work_id, query.chapter, query.sort, viewer_sub)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
        .ok_or(StatusCode::NOT_FOUND)?;
    let cache_control = if viewer.is_some() {
        "private, max-age=15"
    } else {
        "public, max-age=30, s-maxage=60"
    };
    Ok((
        [
            (header::CACHE_CONTROL, cache_control),
            (header::VARY, "Authorization"),
        ],
        Json(CommentsResponse { comments }),
    )
        .into_response())
}

async fn post_comment(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(work_id): Path<String>,
    Json(req): Json<PostCommentRequest>,
) -> Result<(StatusCode, Json<CommentRecord>), StatusCode> {
    let actor = state
        .auth
        .authenticate(&headers)
        .await
        .ok_or(StatusCode::UNAUTHORIZED)?;
    if !state
        .rate_limiter
        .allow(&actor.sub, COMMENT_RATE_MAX_PER_WINDOW, COMMENT_RATE_WINDOW)
    {
        return Err(StatusCode::TOO_MANY_REQUESTS);
    }
    state
        .store
        .add_comment(&work_id, &actor.sub, &actor.handle, req)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
        .map(|c| (StatusCode::CREATED, Json(c)))
        .ok_or(StatusCode::BAD_REQUEST)
}

async fn toggle_comment_vote(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((work_id, comment_id)): Path<(String, String)>,
) -> Result<Json<CommentVoteResponse>, StatusCode> {
    let actor = state
        .auth
        .authenticate(&headers)
        .await
        .ok_or(StatusCode::UNAUTHORIZED)?;
    if !check_write_rate(&state, &actor.sub, "comment_vote") {
        return Err(StatusCode::TOO_MANY_REQUESTS);
    }
    state
        .store
        .toggle_comment_vote(&work_id, &comment_id, &actor.sub)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
        .map(Json)
        .ok_or(StatusCode::NOT_FOUND)
}

async fn delete_comment(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((work_id, comment_id)): Path<(String, String)>,
) -> Result<StatusCode, StatusCode> {
    let actor = state
        .auth
        .authenticate(&headers)
        .await
        .ok_or(StatusCode::UNAUTHORIZED)?;
    if !check_write_rate(&state, &actor.sub, "comment_delete") {
        return Err(StatusCode::TOO_MANY_REQUESTS);
    }
    match state
        .store
        .delete_comment(&work_id, &comment_id, &actor.sub)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
    {
        DeleteCommentOutcome::Deleted => Ok(StatusCode::NO_CONTENT),
        DeleteCommentOutcome::Forbidden => Err(StatusCode::FORBIDDEN),
        DeleteCommentOutcome::NotFound => Err(StatusCode::NOT_FOUND),
    }
}

async fn report_comment(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((work_id, comment_id)): Path<(String, String)>,
    body: Option<Json<ReportCommentRequest>>,
) -> Result<Json<ReportCommentResponse>, StatusCode> {
    let actor = state
        .auth
        .authenticate(&headers)
        .await
        .ok_or(StatusCode::UNAUTHORIZED)?;
    if !check_write_rate(&state, &actor.sub, "report") {
        return Err(StatusCode::TOO_MANY_REQUESTS);
    }
    let reason = body
        .and_then(|Json(r)| r.reason)
        .map(|s| s.trim().chars().take(64).collect::<String>())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "spam".to_string());
    state
        .store
        .report_comment(&work_id, &comment_id, &actor.sub, &reason)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
        .map(Json)
        .ok_or(StatusCode::NOT_FOUND)
}

fn map_creator_err(err: CreatorError) -> StatusCode {
    match err {
        CreatorError::BadRequest(_) => StatusCode::BAD_REQUEST,
        CreatorError::Forbidden => StatusCode::FORBIDDEN,
        CreatorError::NotFound => StatusCode::NOT_FOUND,
        CreatorError::TooLarge => StatusCode::PAYLOAD_TOO_LARGE,
        CreatorError::QuotaExceeded => StatusCode::INSUFFICIENT_STORAGE,
        CreatorError::Storage | CreatorError::Db => StatusCode::INTERNAL_SERVER_ERROR,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::auth::OidcConfig;
    use crate::creators::{
        CreatorChapterPagesResponse, CreatorChapterSummary, CreatorSeriesDetailResponse,
        CreatorSeriesListResponse, CreatorSeriesSummary, FollowCreatorResponse,
        MediaUploadResponse, ReportSeriesResponse,
    };
    use crate::models::{
        AdminDeniedResponse, AdminOverviewResponse, AdminTelemetryResponse,
        CanonicalWorkFingerprint, CatalogStatsResponse, SyncCategoriesResponse,
        UserLibraryResponse, WorkMetadataDetailsResponse,
    };
    use axum::body::Body;
    use axum::http::Request;
    use http_body_util::BodyExt;
    use tower::ServiceExt;

    const TEST_CREATOR_QUOTA_BYTES: i64 = 4096;

    fn test_state(oidc: OidcConfig) -> AppState {
        AppState {
            store: Arc::new(CatalogBackend::memory()),
            creators: Arc::new(CreatorBackend::memory()),
            media: Arc::new(MediaStore::memory()),
            creator_quota_bytes: TEST_CREATOR_QUOTA_BYTES,
            auth: AuthVerifier::new(oidc),
            rate_limiter: WriteRateLimiter::default(),
            inspect_semaphore: Arc::new(tokio::sync::Semaphore::new(INSPECT_SITE_MAX_CONCURRENT)),
            inspect_cache: crate::site_inspect::InspectSiteCache::default(),
            enable_auto_enrich: false,
            admin: Arc::new(AdminConfig::default()),
            metrics: Arc::new(ApiMetrics::new()),
        }
    }

    #[tokio::test]
    async fn cors_allows_only_the_configured_origins() {
        let app: Router = Router::new()
            .route("/", get(|| async {}))
            .layer(cors_layer(parse_origins(Some(
                "https://komikumo.com, https://app.komikumo.com, https://msync.glcode.id, https://msync-app.glcode.id".into(),
            ))));
        for (origin, allowed) in [
            ("https://komikumo.com", true),
            ("https://app.komikumo.com", true),
            ("https://msync.glcode.id", true),
            ("https://msync-app.glcode.id", true),
            ("https://evil.example", false),
        ] {
            let req = Request::get("/")
                .header("origin", origin)
                .body(Body::empty())
                .unwrap();
            let res = app.clone().oneshot(req).await.unwrap();
            let got = res.headers().get("access-control-allow-origin");
            assert_eq!(got.map(|v| v.to_str().unwrap()), allowed.then_some(origin));
        }
    }

    #[tokio::test]
    async fn deduplicates_works_and_handles_ratings_reviews_stats_and_comments() {
        let app = build_router(test_state(OidcConfig::dev_only()));

        let resolve_1 = Request::builder()
            .method("POST")
            .uri("/v1/works/resolve")
            .header("content-type", "application/json")
            .header("authorization", "Bearer dev:contributor")
            .body(Body::from(
                serde_json::json!({
                    "title": "Solo Leveling",
                    "author": "Chugong",
                    "fingerprint": {
                        "normalizedTitle": "solo leveling",
                        "normalizedAuthor": "chugong",
                        "externalIds": { "anilist": 105398 }
                    }
                })
                .to_string(),
            ))
            .unwrap();
        let resp1 = app.clone().oneshot(resolve_1).await.unwrap();
        assert_eq!(resp1.status(), StatusCode::OK);
        let work1: WorkSummary =
            serde_json::from_slice(&resp1.into_body().collect().await.unwrap().to_bytes()).unwrap();

        let resolve_2 = Request::builder()
            .method("POST")
            .uri("/v1/works/resolve")
            .header("content-type", "application/json")
            .header("authorization", "Bearer dev:contributor")
            .body(Body::from(
                serde_json::json!({
                    "title": "Only I Level Up (Solo Leveling)",
                    "author": "Chugong",
                    "fingerprint": {
                        "normalizedTitle": "only i level up solo leveling",
                        "normalizedAuthor": "chugong",
                        "externalIds": { "anilist": 105398 }
                    }
                })
                .to_string(),
            ))
            .unwrap();
        let resp2 = app.clone().oneshot(resolve_2).await.unwrap();
        let work2: WorkSummary =
            serde_json::from_slice(&resp2.into_body().collect().await.unwrap().to_bytes()).unwrap();
        assert_eq!(work1.work_id, work2.work_id);

        // Unauthenticated rating is rejected
        let unauth = Request::builder()
            .method("PUT")
            .uri(format!("/v1/works/{}/rating", work1.work_id))
            .header("content-type", "application/json")
            .body(Body::from(r#"{"stars":5}"#))
            .unwrap();
        assert_eq!(
            app.clone().oneshot(unauth).await.unwrap().status(),
            StatusCode::UNAUTHORIZED
        );

        // Authenticated rating + review + chapter comment succeed
        let rate_req = Request::builder()
            .method("PUT")
            .uri(format!("/v1/works/{}/rating", work1.work_id))
            .header("content-type", "application/json")
            .header("authorization", "Bearer glc_demo_token_123456")
            .body(Body::from(r#"{"stars":5,"review":"Incredible art"}"#))
            .unwrap();
        let rate_resp = app.clone().oneshot(rate_req).await.unwrap();
        assert_eq!(rate_resp.status(), StatusCode::OK);
        let rated: WorkSummary =
            serde_json::from_slice(&rate_resp.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(rated.average_rating, 5.0);
        assert_eq!(rated.rating_count, 1);

        let rev_req = Request::builder()
            .method("GET")
            .uri(format!("/v1/works/{}/reviews", work1.work_id))
            .body(Body::empty())
            .unwrap();
        let rev_resp = app.clone().oneshot(rev_req).await.unwrap();
        let reviews: ReviewsResponse =
            serde_json::from_slice(&rev_resp.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(reviews.reviews.len(), 1);
        assert_eq!(reviews.reviews[0].review, "Incredible art");

        let comment_req = Request::builder()
            .method("POST")
            .uri(format!("/v1/works/{}/comments", work1.work_id))
            .header("content-type", "application/json")
            .header("authorization", "Bearer glc_demo_token_123456")
            .body(Body::from(
                r#"{"body":"Arise scene gave chills","chapterNumber":45.0,"isSpoiler":true}"#,
            ))
            .unwrap();
        let comment_resp = app.clone().oneshot(comment_req).await.unwrap();
        assert_eq!(comment_resp.status(), StatusCode::CREATED);

        let fetch_ch = Request::builder()
            .method("GET")
            .uri(format!("/v1/works/{}/comments?chapter=45", work1.work_id))
            .body(Body::empty())
            .unwrap();
        let comments_resp = app.clone().oneshot(fetch_ch).await.unwrap();
        let fetched: CommentsResponse = serde_json::from_slice(
            &comments_resp
                .into_body()
                .collect()
                .await
                .unwrap()
                .to_bytes(),
        )
        .unwrap();
        assert_eq!(fetched.comments.len(), 1);
        assert!(fetched.comments[0].is_spoiler);

        let stats_resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("GET")
                    .uri("/v1/stats")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        let stats: CatalogStatsResponse =
            serde_json::from_slice(&stats_resp.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(stats.work_count, 1);
        assert_eq!(stats.rating_count, 1);
        assert_eq!(stats.comment_count, 1);
    }

    #[tokio::test]
    async fn strict_oidc_mode_rejects_unsigned_dev_tokens() {
        let strict_cfg = OidcConfig {
            jwks_url: Some("https://accounts.example.invalid/.well-known/jwks.json".into()),
            issuer: Some("https://accounts.example.invalid".into()),
            audience: None,
            userinfo_url: None,
            mcp_resource: crate::auth::mcp_resource_for(None),
            allow_dev_bearer: false,
        };
        let app = build_router(test_state(strict_cfg));
        let req = Request::builder()
            .method("PUT")
            .uri("/v1/works/wrk_missing/rating")
            .header("content-type", "application/json")
            .header("authorization", "Bearer not_a_valid_jwt_token")
            .body(Body::from(r#"{"stars":4}"#))
            .unwrap();
        assert_eq!(
            app.oneshot(req).await.unwrap().status(),
            StatusCode::UNAUTHORIZED
        );
    }

    #[tokio::test]
    async fn social_v2_votes_top_sort_chapter_counts_delete_report_and_rate_limit() {
        let app = build_router(test_state(OidcConfig::dev_only()));

        let resolve_req = Request::builder()
            .method("POST")
            .uri("/v1/works/resolve")
            .header("content-type", "application/json")
            .header("authorization", "Bearer dev:contributor")
            .body(Body::from(
                serde_json::json!({
                    "title": "Omniscient Reader",
                    "fingerprint": { "normalizedTitle": "omniscient reader" }
                })
                .to_string(),
            ))
            .unwrap();
        let work: WorkSummary = serde_json::from_slice(
            &app.clone()
                .oneshot(resolve_req)
                .await
                .unwrap()
                .into_body()
                .collect()
                .await
                .unwrap()
                .to_bytes(),
        )
        .unwrap();

        let post = |token: &str, body: &str, ch: f64| {
            Request::builder()
                .method("POST")
                .uri(format!("/v1/works/{}/comments", work.work_id))
                .header("content-type", "application/json")
                .header("authorization", format!("Bearer {token}"))
                .body(Body::from(
                    serde_json::json!({
                        "body": body,
                        "chapterNumber": ch,
                        "isSpoiler": false
                    })
                    .to_string(),
                ))
                .unwrap()
        };

        // Post 2 comments on ch 12 and 1 comment on ch 13
        let c1: CommentRecord = serde_json::from_slice(
            &app.clone()
                .oneshot(post("user_alpha_token_111", "First comment", 12.0))
                .await
                .unwrap()
                .into_body()
                .collect()
                .await
                .unwrap()
                .to_bytes(),
        )
        .unwrap();
        assert!(c1.is_own);

        let c2: CommentRecord = serde_json::from_slice(
            &app.clone()
                .oneshot(post("user_beta_token_222", "Second comment", 12.0))
                .await
                .unwrap()
                .into_body()
                .collect()
                .await
                .unwrap()
                .to_bytes(),
        )
        .unwrap();

        let _c3_resp = app
            .clone()
            .oneshot(post("user_beta_token_222", "Ch 13 hype", 13.0))
            .await
            .unwrap();
        assert_eq!(_c3_resp.status(), StatusCode::CREATED);

        // Chapter counts endpoint reports ch 12 -> 2, ch 13 -> 1
        let counts_resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("GET")
                    .uri(format!("/v1/works/{}/chapters/counts", work.work_id))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        let counts: ChapterCountsResponse =
            serde_json::from_slice(&counts_resp.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(counts.counts.len(), 2);
        assert_eq!(counts.counts[0].chapter_number, 12.0);
        assert_eq!(counts.counts[0].count, 2);
        assert_eq!(counts.counts[1].chapter_number, 13.0);
        assert_eq!(counts.counts[1].count, 1);

        // Upvote c1 twice from two users, verify Top sort puts c1 first + toggle unlikes
        for tok in ["user_alpha_token_111", "user_beta_token_222"] {
            let v_resp = app
                .clone()
                .oneshot(
                    Request::builder()
                        .method("POST")
                        .uri(format!(
                            "/v1/works/{}/comments/{}/vote",
                            work.work_id, c1.id
                        ))
                        .header("authorization", format!("Bearer {tok}"))
                        .body(Body::empty())
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(v_resp.status(), StatusCode::OK);
        }

        let top_resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("GET")
                    .uri(format!(
                        "/v1/works/{}/comments?chapter=12&sort=top",
                        work.work_id
                    ))
                    .header("authorization", "Bearer user_alpha_token_111")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        let top: CommentsResponse =
            serde_json::from_slice(&top_resp.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(top.comments[0].id, c1.id);
        assert_eq!(top.comments[0].like_count, 2);
        assert!(top.comments[0].viewer_liked);
        assert!(top.comments[0].is_own);
        assert!(!top.comments[1].is_own);

        // Toggle off vote for user_beta
        let unlike_resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri(format!(
                        "/v1/works/{}/comments/{}/vote",
                        work.work_id, c1.id
                    ))
                    .header("authorization", "Bearer user_beta_token_222")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        let unlike: CommentVoteResponse =
            serde_json::from_slice(&unlike_resp.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert!(!unlike.liked);
        assert_eq!(unlike.like_count, 1);

        // Non-owner cannot delete c1 (403); owner can delete c1 (204)
        let forbid_del = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("DELETE")
                    .uri(format!("/v1/works/{}/comments/{}", work.work_id, c1.id))
                    .header("authorization", "Bearer user_beta_token_222")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(forbid_del.status(), StatusCode::FORBIDDEN);

        let own_del = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("DELETE")
                    .uri(format!("/v1/works/{}/comments/{}", work.work_id, c1.id))
                    .header("authorization", "Bearer user_alpha_token_111")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(own_del.status(), StatusCode::NO_CONTENT);

        // Reporting c2 from 3 unique accounts auto-hides it
        for (idx, tok) in [
            "reporter_one_token_001",
            "reporter_two_token_002",
            "reporter_three_token_003",
        ]
        .iter()
        .enumerate()
        {
            let rep_resp = app
                .clone()
                .oneshot(
                    Request::builder()
                        .method("POST")
                        .uri(format!(
                            "/v1/works/{}/comments/{}/report",
                            work.work_id, c2.id
                        ))
                        .header("content-type", "application/json")
                        .header("authorization", format!("Bearer {tok}"))
                        .body(Body::from(r#"{"reason":"spoiler"}"#))
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(rep_resp.status(), StatusCode::OK);
            let rep: ReportCommentResponse =
                serde_json::from_slice(&rep_resp.into_body().collect().await.unwrap().to_bytes())
                    .unwrap();
            assert_eq!(rep.hidden, idx == 2);
        }

        // Chapter 12 should now have 0 visible comments
        let ch12_after = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("GET")
                    .uri(format!("/v1/works/{}/comments?chapter=12", work.work_id))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        let after_list: CommentsResponse =
            serde_json::from_slice(&ch12_after.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert!(after_list.comments.is_empty());

        // Rate limiter blocks the 6th comment within 60s from the same account with 429
        for i in 0..5 {
            let r = app
                .clone()
                .oneshot(post("spammer_token_999999", &format!("msg {i}"), 1.0))
                .await
                .unwrap();
            assert_eq!(r.status(), StatusCode::CREATED);
        }
        let blocked = app
            .clone()
            .oneshot(post("spammer_token_999999", "msg 5", 1.0))
            .await
            .unwrap();
        assert_eq!(blocked.status(), StatusCode::TOO_MANY_REQUESTS);
    }

    #[tokio::test]
    async fn creators_self_publishing_upload_publish_read_and_dmca_report_flow() {
        let app = build_router(test_state(OidcConfig::dev_only()));
        let png_bytes: Vec<u8> = vec![
            0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D,
        ];

        // Non-image payload must be rejected with 415
        let bad_media = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/v1/creators/media")
                    .header("authorization", "Bearer creator_alice_123456")
                    .body(Body::from("<html>alert(1)</html>"))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(bad_media.status(), StatusCode::UNSUPPORTED_MEDIA_TYPE);

        // Valid PNG upload succeeds and streams back with immutable Cache-Control
        let up_resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/v1/creators/media")
                    .header("authorization", "Bearer creator_alice_123456")
                    .body(Body::from(png_bytes.clone()))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(up_resp.status(), StatusCode::CREATED);
        let uploaded: MediaUploadResponse =
            serde_json::from_slice(&up_resp.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(uploaded.content_type, "image/png");

        let fetch_media = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("GET")
                    .uri(&uploaded.url)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(fetch_media.status(), StatusCode::OK);
        assert_eq!(
            fetch_media.headers().get("content-type").unwrap(),
            "image/png"
        );
        assert_eq!(
            fetch_media
                .into_body()
                .collect()
                .await
                .unwrap()
                .to_bytes()
                .as_ref(),
            png_bytes.as_slice()
        );

        // Creating a series without originalWorkAttested must fail with 400
        let unattested = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/v1/creators/series")
                    .header("content-type", "application/json")
                    .header("authorization", "Bearer creator_alice_123456")
                    .body(Body::from(
                        serde_json::json!({
                            "title": "Pendekar Langit",
                            "originalWorkAttested": false
                        })
                        .to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(unattested.status(), StatusCode::BAD_REQUEST);

        // Attested series creation succeeds and links a canonical workId
        let create_resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/v1/creators/series")
                    .header("content-type", "application/json")
                    .header("authorization", "Bearer creator_alice_123456")
                    .body(Body::from(
                        serde_json::json!({
                            "title": "Pendekar Langit",
                            "synopsis": "Kisah orisinal komikus indie Indonesia.",
                            "lang": "id",
                            "tags": ["action", "fantasy"],
                            "coverAssetId": uploaded.asset_id,
                            "originalWorkAttested": true
                        })
                        .to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(create_resp.status(), StatusCode::CREATED);
        let series: CreatorSeriesSummary =
            serde_json::from_slice(&create_resp.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert!(series.slug.starts_with("pendekar-langit-"));
        assert!(!series.work_id.is_empty());

        // Publish chapter 1
        let ch_resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri(format!("/v1/creators/series/{}/chapters", series.series_id))
                    .header("content-type", "application/json")
                    .header("authorization", "Bearer creator_alice_123456")
                    .body(Body::from(
                        serde_json::json!({
                            "chapterNumber": 1.0,
                            "title": "Bab 1: Awal Perjalanan",
                            "pageAssetIds": [uploaded.asset_id],
                            "originalWorkAttested": true
                        })
                        .to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(ch_resp.status(), StatusCode::CREATED);
        let ch: CreatorChapterSummary =
            serde_json::from_slice(&ch_resp.into_body().collect().await.unwrap().to_bytes())
                .unwrap();

        // Non-owner cannot publish chapters on Alice's series
        let forbidden_ch = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri(format!("/v1/creators/series/{}/chapters", series.series_id))
                    .header("content-type", "application/json")
                    .header("authorization", "Bearer intruder_bob_123456")
                    .body(Body::from(
                        serde_json::json!({
                            "chapterNumber": 2.0,
                            "title": "Hijack",
                            "pageAssetIds": [uploaded.asset_id],
                            "originalWorkAttested": true
                        })
                        .to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert!(
            forbidden_ch.status() == StatusCode::FORBIDDEN
                || forbidden_ch.status() == StatusCode::BAD_REQUEST
        );

        // Public reader fetches series by slug and reads chapter pages
        let detail_resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("GET")
                    .uri(format!("/v1/creators/series/{}", series.slug))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(detail_resp.status(), StatusCode::OK);
        let detail: CreatorSeriesDetailResponse =
            serde_json::from_slice(&detail_resp.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(detail.chapters.len(), 1);

        let pages_resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("GET")
                    .uri(format!("/v1/creators/chapters/{}/pages", ch.chapter_id))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(pages_resp.status(), StatusCode::OK);
        let pages: CreatorChapterPagesResponse =
            serde_json::from_slice(&pages_resp.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(pages.page_urls, vec![uploaded.url.clone()]);

        // 3 distinct DMCA reports auto-hide the series from public readers
        for (idx, tok) in [
            "dmca_rep_one_111111",
            "dmca_rep_two_222222",
            "dmca_rep_three_333333",
        ]
        .iter()
        .enumerate()
        {
            let rep_resp = app
                .clone()
                .oneshot(
                    Request::builder()
                        .method("POST")
                        .uri(format!("/v1/creators/series/{}/report", series.series_id))
                        .header("content-type", "application/json")
                        .header("authorization", format!("Bearer {tok}"))
                        .body(Body::from(r#"{"reason":"copyright infringement"}"#))
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(rep_resp.status(), StatusCode::OK);
            let rep: ReportSeriesResponse =
                serde_json::from_slice(&rep_resp.into_body().collect().await.unwrap().to_bytes())
                    .unwrap();
            assert_eq!(rep.taken_down, idx == 2);
        }

        let after_takedown = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("GET")
                    .uri(format!("/v1/creators/series/{}", series.slug))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(after_takedown.status(), StatusCode::NOT_FOUND);
    }

    #[tokio::test]
    async fn chapter_index_and_work_metadata_flow() {
        let mut state = test_state(OidcConfig::dev_only());
        state.admin = Arc::new(AdminConfig::new(&dev_sub("dev:admin").await, None));
        let app = build_router(state);

        // Resolve work with metadata
        let res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/v1/works/resolve")
                    .header("content-type", "application/json")
                    .header("authorization", "Bearer dev:contributor")
                    .body(Body::from(
                        serde_json::json!({
                            "title": "Sakamoto Days",
                            "author": "Yuto Suzuki",
                            "synopsis": "A legendary hitman retires to run a convenience store.",
                            "status": "ongoing",
                            "releaseYear": 2020,
                            "fingerprint": {
                                "normalizedTitle": "sakamoto days",
                                "normalizedAuthor": "yuto suzuki",
                                "canonicalTags": ["Action", "Comedy"]
                            }
                        })
                        .to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let work: WorkSummary =
            serde_json::from_slice(&res.into_body().collect().await.unwrap().to_bytes()).unwrap();
        assert_eq!(work.author.as_deref(), Some("Yuto Suzuki"));
        assert_eq!(work.status.as_deref(), Some("ongoing"));
        assert_eq!(work.release_year, Some(2020));
        assert_eq!(work.tags, vec!["Action", "Comedy"]);

        // Sync chapter metadata
        let sync_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri(format!("/v1/works/{}/chapters/sync", work.work_id))
                    .header("content-type", "application/json")
.header("authorization", "Bearer dev:contributor")
                    .body(Body::from(
                        serde_json::json!({
                            "chapters": [
                                { "chapterNumber": 1, "volumeNumber": 1, "chapterTitle": "The Legendary Hitman", "publishedAtMs": 1605916800000i64 },
                                { "chapterNumber": 204, "volumeNumber": 21, "chapterTitle": "Order's Move", "publishedAtMs": 1742000000000i64 }
                            ]
                        })
                        .to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(sync_res.status(), StatusCode::OK);
        let synced: SyncChaptersResponse =
            serde_json::from_slice(&sync_res.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(synced.synced_count, 2);
        assert_eq!(synced.total_chapters, 2);

        // Post comment on chapter 204
        let cmt_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri(format!("/v1/works/{}/comments", work.work_id))
                    .header("content-type", "application/json")
                    .header("authorization", "Bearer chapter_tester_12345")
                    .body(Body::from(
                        r#"{"body":"Insane choreography!","chapterNumber":204,"isSpoiler":false}"#,
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(cmt_res.status(), StatusCode::CREATED);

        // List chapters should be descending and include joined comment count
        let ch_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("GET")
                    .uri(format!("/v1/works/{}/chapters", work.work_id))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(ch_res.status(), StatusCode::OK);
        let ch_list: WorkChaptersResponse =
            serde_json::from_slice(&ch_res.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(ch_list.chapters.len(), 2);
        assert_eq!(ch_list.chapters[0].chapter_number, 204.0);
        assert_eq!(ch_list.chapters[0].chapter_title, "Order's Move");
        assert_eq!(ch_list.chapters[0].comment_count, 1);
        assert_eq!(ch_list.chapters[1].chapter_number, 1.0);
        assert_eq!(ch_list.chapters[1].comment_count, 0);

        // Unauthenticated metadata update must be rejected
        let unauth_meta = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("PUT")
                    .uri(format!("/v1/works/{}/metadata", work.work_id))
                    .header("content-type", "application/json")
                    .body(Body::from(r#"{"status":"completed"}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(unauth_meta.status(), StatusCode::UNAUTHORIZED);

        // An admin's metadata update succeeds and returns updated summary with chapter stats
        let auth_meta = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("PUT")
                    .uri(format!("/v1/works/{}/metadata", work.work_id))
                    .header("content-type", "application/json")
                    .header("authorization", "Bearer dev:admin")
                    .body(Body::from(
                        r#"{"status":"hiatus","synopsis":"Updated synopsis."}"#,
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(auth_meta.status(), StatusCode::OK);
        let updated: WorkSummary =
            serde_json::from_slice(&auth_meta.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(updated.status.as_deref(), Some("hiatus"));
        assert_eq!(updated.synopsis.as_deref(), Some("Updated synopsis."));
        assert_eq!(updated.chapter_count, 2);
        assert_eq!(updated.latest_chapter, Some(204.0));
    }

    #[tokio::test]
    async fn creator_follow_support_links_and_enrich_auth_guard() {
        let app = build_router(test_state(OidcConfig::dev_only()));

        // Invalid non-https supportUrl must be rejected with 400
        let bad_support = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/v1/creators/series")
                    .header("content-type", "application/json")
                    .header("authorization", "Bearer creator_one_token_111")
                    .body(Body::from(
                        serde_json::json!({
                            "title": "Bad Support Link",
                            "supportUrl": "javascript:alert(1)",
                            "originalWorkAttested": true
                        })
                        .to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(bad_support.status(), StatusCode::BAD_REQUEST);

        // Valid https supportUrl persists
        let created_resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/v1/creators/series")
                    .header("content-type", "application/json")
                    .header("authorization", "Bearer creator_one_token_111")
                    .body(Body::from(
                        serde_json::json!({
                            "title": "Langit Nusantara",
                            "synopsis": "Komik indie fantasi.",
                            "supportUrl": "https://trakteer.id/langit_nusantara",
                            "originalWorkAttested": true
                        })
                        .to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(created_resp.status(), StatusCode::CREATED);
        let series: CreatorSeriesSummary =
            serde_json::from_slice(&created_resp.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(
            series.support_url.as_deref(),
            Some("https://trakteer.id/langit_nusantara")
        );

        // Creator cannot follow themselves
        let self_follow = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri(format!("/v1/creators/series/{}/follow", series.series_id))
                    .header("authorization", "Bearer creator_one_token_111")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(self_follow.status(), StatusCode::BAD_REQUEST);

        // Reader follows creator -> follower_count becomes 1
        let follow_resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri(format!("/v1/creators/series/{}/follow", series.series_id))
                    .header("authorization", "Bearer reader_two_token_222")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(follow_resp.status(), StatusCode::OK);
        let follow: FollowCreatorResponse =
            serde_json::from_slice(&follow_resp.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert!(follow.following);
        assert_eq!(follow.follower_count, 1);

        // Unauthenticated ?following=true returns 401
        let unauth_feed = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("GET")
                    .uri("/v1/creators/series?following=true")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(unauth_feed.status(), StatusCode::UNAUTHORIZED);

        // Authenticated ?following=true returns the followed creator's series
        let feed_resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("GET")
                    .uri("/v1/creators/series?following=true")
                    .header("authorization", "Bearer reader_two_token_222")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(feed_resp.status(), StatusCode::OK);
        let feed: CreatorSeriesListResponse =
            serde_json::from_slice(&feed_resp.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(feed.series.len(), 1);
        assert!(feed.series[0].viewer_following);
        assert_eq!(feed.series[0].follower_count, 1);

        // Unauthenticated enrich must be rejected with 401
        let unauth_enrich = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri(format!("/v1/works/{}/enrich", series.work_id))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(unauth_enrich.status(), StatusCode::UNAUTHORIZED);
    }

    #[tokio::test]
    async fn batch_contribute_resolves_works_syncs_chapters_and_blocks_nsfw() {
        let app = build_router(test_state(OidcConfig::dev_only()));

        let body = serde_json::json!({
            "items": [
                {
                    "title": "Solo Leveling",
                    "author": "Chugong",
                    "status": "completed",
                    "synopsis": "Weakest hunter awakens the System.",
                    "fingerprint": {
                        "normalizedTitle": "solo leveling",
                        "normalizedAuthor": "chugong",
                        "externalIds": { "anilist": 105398 },
                        "canonicalTags": ["manhwa", "action", "fantasy"]
                    },
                    "chapters": [
                        { "chapterNumber": 1, "chapterTitle": "Prologue" },
                        { "chapterNumber": 2, "chapterTitle": "If I Had One More Chance" }
                    ]
                },
                {
                    "title": "Private Adult Doujin",
                    "author": "Anon",
                    "fingerprint": {
                        "normalizedTitle": "private adult doujin",
                        "canonicalTags": ["nsfw", "hentai"]
                    },
                    "chapters": [
                        { "chapterNumber": 1, "chapterTitle": "Secret" }
                    ]
                },
                {
                    "title": "   ",
                    "fingerprint": {
                        "normalizedTitle": ""
                    }
                },
                {
                    "title": "Omniscient Reader",
                    "author": "singNsong",
                    "fingerprint": {
                        "normalizedTitle": "omniscient reader",
                        "canonicalTags": ["manhwa", "action"]
                    }
                }
            ]
        });

        let resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/v1/works/contribute-batch")
                    .header("content-type", "application/json")
                    .header("authorization", "Bearer dev:contributor")
                    .body(Body::from(body.to_string()))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
        let res: BatchContributeResponse =
            serde_json::from_slice(&resp.into_body().collect().await.unwrap().to_bytes()).unwrap();
        assert_eq!(res.processed, 2);
        assert_eq!(res.skipped, 2);
        assert_eq!(res.chapters_synced, 2);
        assert_eq!(res.work_ids.len(), 2);
        assert_eq!(res.works.len(), 2);
        let solo_returned = res
            .works
            .iter()
            .find(|w| w.canonical_title == "Solo Leveling")
            .unwrap();
        assert_eq!(solo_returned.chapter_count, 2);
        assert_eq!(
            solo_returned
                .external_ids
                .as_ref()
                .and_then(|ids| ids.anilist),
            Some(105398)
        );

        // Verify chapters were indexed for Solo Leveling and NSFW work was NOT created
        let list_resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("GET")
                    .uri("/v1/works")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(list_resp.status(), StatusCode::OK);
        let list: WorkListResponse =
            serde_json::from_slice(&list_resp.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(list.works.len(), 2);
        assert!(list
            .works
            .iter()
            .all(|w| !w.canonical_title.contains("Private Adult")));
        let solo = list
            .works
            .iter()
            .find(|w| w.canonical_title == "Solo Leveling")
            .unwrap();
        assert_eq!(solo.chapter_count, 2);

        // Batches above 50 items are rejected with 400
        let oversized_items: Vec<_> = (0..51)
            .map(|i| {
                serde_json::json!({
                    "title": format!("Work {i}"),
                    "fingerprint": { "normalizedTitle": format!("work {i}") }
                })
            })
            .collect();
        let over_resp = app
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/v1/works/contribute-batch")
                    .header("content-type", "application/json")
                    .header("authorization", "Bearer dev:contributor")
                    .body(Body::from(
                        serde_json::json!({ "items": oversized_items }).to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(over_resp.status(), StatusCode::BAD_REQUEST);
    }

    #[tokio::test]
    async fn list_works_supports_limit_offset_and_cover_sanitization_and_upgrade() {
        let state = test_state(OidcConfig::dev_only());
        let store = Arc::clone(&state.store);
        let app = build_router(state);

        // 1. Blocked scanlator CDN cover is stripped on ingest; trusted AniList cover is kept.
        let blocked_body = serde_json::json!({
            "title": "Absolute Regression",
            "fingerprint": { "normalizedTitle": "absolute regression" },
            "coverUrl": "https://cdn.asurascans.com/asura-images/covers/absolute-regression.webp"
        });
        let r1 = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/v1/works/resolve")
                    .header("content-type", "application/json")
                    .header("authorization", "Bearer dev:contributor")
                    .body(Body::from(blocked_body.to_string()))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(r1.status(), StatusCode::OK);
        let w1: WorkSummary =
            serde_json::from_slice(&r1.into_body().collect().await.unwrap().to_bytes()).unwrap();
        assert_eq!(w1.cover_url, None);

        // 2. Non-blocked untrusted host is accepted initially, then upgraded by AniList enrichment.
        let untrusted_body = serde_json::json!({
            "title": "Omniscient Reader",
            "fingerprint": { "normalizedTitle": "omniscient reader" },
            "coverUrl": "https://example-scanlator.invalid/covers/orv.jpg"
        });
        let r2 = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/v1/works/resolve")
                    .header("content-type", "application/json")
                    .header("authorization", "Bearer dev:contributor")
                    .body(Body::from(untrusted_body.to_string()))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(r2.status(), StatusCode::OK);
        let w2: WorkSummary =
            serde_json::from_slice(&r2.into_body().collect().await.unwrap().to_bytes()).unwrap();
        assert_eq!(
            w2.cover_url.as_deref(),
            Some("https://example-scanlator.invalid/covers/orv.jpg")
        );

        let upgraded = store
            .enrich_work_metadata(
                &w2.work_id,
                crate::anilist::AnilistEnrichment {
                    canonical_title: Some("Omniscient Reader".into()),
                    author: None,
                    synopsis: None,
                    status: None,
                    release_year: None,
                    cover_url: Some(
                        "https://s4.anilist.co/file/anilistcdn/media/manga/cover/large/bx119257.jpg"
                            .to_string(),
                    ),
                    tags: vec![],
                    external_ids: Default::default(),
                    aliases: vec![],
                    tracker_listings: vec![],
                    official_links: vec![],
                    ..Default::default()
                },
                None,
            )
            .await
            .unwrap()
            .unwrap();
        assert_eq!(
            upgraded.cover_url.as_deref(),
            Some("https://s4.anilist.co/file/anilistcdn/media/manga/cover/large/bx119257.jpg")
        );

        // 3. Pagination with limit=1&offset=0 and limit=1&offset=1 returns 2 distinct works.
        let p0_resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("GET")
                    .uri("/v1/works?limit=1&offset=0")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(p0_resp.status(), StatusCode::OK);
        let p0: WorkListResponse =
            serde_json::from_slice(&p0_resp.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(p0.works.len(), 1);

        let p1_resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("GET")
                    .uri("/v1/works?limit=1&offset=1")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(p1_resp.status(), StatusCode::OK);
        let p1: WorkListResponse =
            serde_json::from_slice(&p1_resp.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(p1.works.len(), 1);
        assert_ne!(p0.works[0].work_id, p1.works[0].work_id);
    }

    #[tokio::test]
    async fn self_hosted_cover_mirror_serves_immutable_headers_and_enforces_upgrade_rules() {
        use crate::media::{cover_id_for_url, is_mirrorable_upstream_cover_url};

        assert!(is_mirrorable_upstream_cover_url(
            "https://s4.anilist.co/file/anilistcdn/media/manga/cover/large/bx105398.jpg"
        ));
        assert!(!is_mirrorable_upstream_cover_url(
            "https://cdn.asurascans.com/asura-images/covers/foo.webp"
        ));
        assert!(!is_mirrorable_upstream_cover_url(
            "http://127.0.0.1:8080/internal.jpg"
        ));

        let state = test_state(OidcConfig::dev_only());
        let store = Arc::clone(&state.store);
        let media = Arc::clone(&state.media);
        let app = build_router(state);

        let upstream = "https://s4.anilist.co/file/anilistcdn/media/manga/cover/large/bx105398.jpg";
        let cover_id = cover_id_for_url(upstream);
        assert_eq!(cover_id, cover_id_for_url(upstream));

        // Store a tiny valid PNG header payload as mirrored cover
        let png_bytes = vec![0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00];
        media
            .put_cover(&cover_id, "image/png", png_bytes.clone())
            .await
            .expect("put_cover");

        let hosted_path = format!("/v1/media/covers/{cover_id}");
        let resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("GET")
                    .uri(&hosted_path)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
        assert_eq!(
            resp.headers()
                .get(header::CACHE_CONTROL)
                .and_then(|v| v.to_str().ok()),
            Some("public, max-age=31536000, immutable")
        );
        assert_eq!(
            resp.headers()
                .get("cross-origin-resource-policy")
                .and_then(|v| v.to_str().ok()),
            Some("cross-origin")
        );
        let body = resp.into_body().collect().await.unwrap().to_bytes();
        assert_eq!(body.as_ref(), png_bytes.as_slice());

        // Self-hosted cover upgrades external AniList URL and is never downgraded back
        let created = store
            .resolve_or_create(
                WorkResolveRequest {
                    title: "Tower of God".into(),
                    author: None,
                    fingerprint: CanonicalWorkFingerprint {
                        normalized_title: "tower of god".into(),
                        normalized_author: None,
                        external_ids: None,
                        canonical_tags: None,
                    },
                    synopsis: None,
                    status: None,
                    release_year: None,
                    cover_url: Some(upstream.into()),
                },
                None,
            )
            .await
            .unwrap();
        assert_eq!(created.cover_url.as_deref(), Some(upstream));
        assert_eq!(
            store
                .list_works_needing_cover_mirror(10)
                .await
                .unwrap()
                .len(),
            1
        );

        let upgraded = store
            .enrich_work_metadata(
                &created.work_id,
                crate::anilist::AnilistEnrichment {
                    canonical_title: Some("Tower of God".into()),
                    cover_url: Some(hosted_path.clone()),
                    ..Default::default()
                },
                None,
            )
            .await
            .unwrap()
            .unwrap();
        assert_eq!(upgraded.cover_url.as_deref(), Some(hosted_path.as_str()));
        assert!(store
            .list_works_needing_cover_mirror(10)
            .await
            .unwrap()
            .is_empty());

        let after_external = store
            .enrich_work_metadata(
                &created.work_id,
                crate::anilist::AnilistEnrichment {
                    canonical_title: Some("Tower of God".into()),
                    cover_url: Some(upstream.into()),
                    ..Default::default()
                },
                None,
            )
            .await
            .unwrap()
            .unwrap();
        assert_eq!(
            after_external.cover_url.as_deref(),
            Some(hosted_path.as_str())
        );
    }

    #[tokio::test]
    async fn catalog_check_and_work_details_trackers_aliases_and_non_url_sources() {
        let mut state = test_state(OidcConfig::dev_only());
        state.admin = Arc::new(AdminConfig::new(&dev_sub("dev:admin").await, None));
        let app = build_router(state);

        // Contribute 1 work with chapters, tracker listing, and opaque + invalid URL source signals
        let contrib = serde_json::json!({
            "items": [
                {
                    "title": "Solo Leveling",
                    "author": "Chugong",
                    "synopsis": "Weakest hunter awakens.",
                    "coverUrl": "/v1/media/covers/cov_0123456789abcdef0123456789abcdef",
                    "fingerprint": {
                        "normalizedTitle": "solo leveling",
                        "externalIds": { "anilist": 105398, "mal": 121496 }
                    },
                    "chapters": [
                        { "chapterNumber": 1, "chapterTitle": "Prologue" },
                        { "chapterNumber": 200, "chapterTitle": "Epilogue" }
                    ],
                    "trackerListings": [
                        {
                            "tracker": "anilist",
                            "remoteId": "105398",
                            "listedTitle": "Na Honjaman Level Up",
                            "url": "https://anilist.co/manga/105398"
                        }
                    ],
                    "sourceSignals": [
                        { "sourceKey": "mihon:987654321", "lang": "en", "latestChapter": 200 },
                        { "sourceKey": "https://evil-scanlator.example/solo", "lang": "en", "latestChapter": 200 }
                    ]
                }
            ]
        });

        let c_resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/v1/works/contribute-batch")
                    .header("content-type", "application/json")
                    .header("authorization", "Bearer dev:contributor")
                    .body(Body::from(contrib.to_string()))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(c_resp.status(), StatusCode::OK);
        let c_body: BatchContributeResponse =
            serde_json::from_slice(&c_resp.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        let work_id = c_body.work_ids[0].clone();

        // The unfamiliar tracker title becomes an alias once an admin approves it
        let waiting = proposals(&app).await;
        assert_eq!(waiting.total, 1);
        assert_eq!(
            waiting.proposals[0].changes.titles,
            vec!["Na Honjaman Level Up"]
        );
        decide(&app, &waiting.proposals[0].id, "approve").await;

        // Check both existing (matched by tracker alias!) and missing work
        let check_req = serde_json::json!({
            "items": [
                {
                    "key": "k_existing",
                    "normalizedTitle": "na honjaman level up",
                    "localMaxChapter": 200
                },
                {
                    "key": "k_missing",
                    "normalizedTitle": "brand new unseen manga",
                    "localMaxChapter": 12
                }
            ]
        });
        let chk_resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/v1/works/catalog-check")
                    .header("content-type", "application/json")
                    .body(Body::from(check_req.to_string()))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(chk_resp.status(), StatusCode::OK);
        let chk: CatalogCheckResponse =
            serde_json::from_slice(&chk_resp.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(chk.results.len(), 2);
        assert!(chk.results[0].exists);
        assert!(!chk.results[0].needs_metadata);
        assert_eq!(chk.results[0].server_latest_chapter, Some(200.0));
        assert!(chk.results[0]
            .aliases
            .iter()
            .any(|a| a == "Na Honjaman Level Up"));
        assert!(!chk.results[1].exists);
        assert!(chk.results[1].needs_metadata);

        // Anonymous fetch receives public metadata (aliases, trackers) but hides sourceAvailability
        let anon_det_resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("GET")
                    .uri(format!("/v1/works/{work_id}/details"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(anon_det_resp.status(), StatusCode::OK);
        assert!(anon_det_resp
            .headers()
            .get(header::CACHE_CONTROL)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .contains("public"));
        let anon_det: WorkMetadataDetailsResponse = serde_json::from_slice(
            &anon_det_resp
                .into_body()
                .collect()
                .await
                .unwrap()
                .to_bytes(),
        )
        .unwrap();
        assert_eq!(anon_det.tracker_listings.len(), 1);
        assert_eq!(
            anon_det.tracker_listings[0].listed_title,
            "Na Honjaman Level Up"
        );
        assert!(anon_det.source_availability.is_empty());

        // Authenticated fetch receives opaque non-URL sourceAvailability with private cache header
        let det_resp = app
            .oneshot(
                Request::builder()
                    .method("GET")
                    .uri(format!("/v1/works/{work_id}/details"))
                    .header("authorization", "Bearer dev:reader-1:reader1")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(det_resp.status(), StatusCode::OK);
        assert!(det_resp
            .headers()
            .get(header::CACHE_CONTROL)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .contains("private"));
        let det: WorkMetadataDetailsResponse =
            serde_json::from_slice(&det_resp.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(det.tracker_listings.len(), 1);
        assert_eq!(det.source_availability.len(), 1);
        assert_eq!(det.source_availability[0].source_key, "mihon:987654321");
        assert_eq!(det.source_availability[0].latest_chapter, Some(200.0));
    }

    #[tokio::test]
    async fn discovery_filters_alias_search_auto_dedup_and_extended_stats() {
        let state = test_state(OidcConfig::dev_only());
        let store = state.store.clone();
        let app = build_router(state);

        // Seed two separate works that later prove to be the same AniList ID
        let contrib = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/v1/works/contribute-batch")
                    .header("content-type", "application/json")
.header("authorization", "Bearer dev:contributor")
                    .body(Body::from(
                        serde_json::json!({
                            "items": [
                                {
                                    "title": "Solo Leveling",
                                    "author": "Chugong",
                                    "status": "completed",
                                    "fingerprint": {
                                        "normalizedTitle": "solo leveling",
                                        "canonicalTags": ["Action", "Manhwa"],
                                        "externalIds": { "anilist": 105398 }
                                    },
                                    "chapters": [{ "chapterNumber": 100.0, "chapterTitle": "Jeju" }],
                                    "sourceSignals": [{ "sourceKey": "mihon:111", "latestChapter": 100.0 }]
                                },
                                {
                                    "title": "Na Honjaman Level Up",
                                    "status": "ongoing",
                                    "fingerprint": {
                                        "normalizedTitle": "na honjaman level up",
                                        "canonicalTags": ["Fantasy"]
                                    },
                                    "chapters": [{ "chapterNumber": 179.0, "chapterTitle": "Finale" }]
                                },
                                {
                                    "title": "Frieren",
                                    "author": "Kanehito Yamada",
                                    "status": "ongoing",
                                    "fingerprint": {
                                        "normalizedTitle": "frieren",
                                        "canonicalTags": ["Adventure", "Fantasy"]
                                    },
                                    "chapters": [{ "chapterNumber": 135.0, "chapterTitle": "Journey" }]
                                }
                            ]
                        })
                        .to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(contrib.status(), StatusCode::OK);
        let contrib_body: BatchContributeResponse =
            serde_json::from_slice(&contrib.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(contrib_body.work_ids.len(), 3);
        let primary_id = contrib_body.work_ids[0].clone();
        let dup_id = contrib_body.work_ids[1].clone();

        // Enriching the duplicate with matching anilist=105398 merges it into primary_id!
        let merged = store
            .enrich_work_metadata(
                &dup_id,
                crate::anilist::AnilistEnrichment {
                    author: Some("Chugong".into()),
                    synopsis: Some("Weakest hunter rises.".into()),
                    status: Some("completed".into()),
                    release_year: Some(2018),
                    cover_url: None,
                    tags: vec!["Action".into()],
                    external_ids: crate::models::WireExternalIds {
                        anilist: Some(105398),
                        ..Default::default()
                    },
                    canonical_title: Some("Solo Leveling".into()),
                    aliases: ["Ore dake Level Up na Ken", "Na Honjaman Level Up"]
                        .map(|title| crate::models::WorkAliasRecord {
                            title: title.into(),
                            kind: "anilist_romaji".into(),
                        })
                        .to_vec(),
                    tracker_listings: vec![],
                    official_links: vec![],
                    ..Default::default()
                },
                None,
            )
            .await
            .unwrap()
            .unwrap();
        assert_eq!(merged.work_id, primary_id);
        assert_eq!(merged.latest_chapter, Some(179.0));

        // Search by alias & filter by tag/status
        let alias_resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("GET")
                    .uri("/v1/works?q=ore+dake&status=completed&tag=manhwa")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(alias_resp.status(), StatusCode::OK);
        let alias_list: WorkListResponse =
            serde_json::from_slice(&alias_resp.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(alias_list.works.len(), 1);
        assert_eq!(alias_list.works[0].work_id, primary_id);

        // Stats reflect merged count (2 works, not 3), enriched count, alias count, and source signal count
        let stats_resp = app
            .oneshot(
                Request::builder()
                    .method("GET")
                    .uri("/v1/stats")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(stats_resp.status(), StatusCode::OK);
        let stats: CatalogStatsResponse =
            serde_json::from_slice(&stats_resp.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(stats.work_count, 2);
        assert_eq!(stats.enriched_work_count, 1);
        assert!(stats.alias_count >= 2);
        assert_eq!(stats.source_signal_count, 1);
    }

    #[tokio::test]
    async fn anti_crawl_rate_limit_offset_cap_and_robots_txt() {
        let app = build_router(test_state(OidcConfig::dev_only()));

        // 1. API /robots.txt lets search engines load public page data and blocks everyone else
        let robots_resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("GET")
                    .uri("/robots.txt")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(robots_resp.status(), StatusCode::OK);
        let robots_body = String::from_utf8(
            robots_resp
                .into_body()
                .collect()
                .await
                .unwrap()
                .to_bytes()
                .to_vec(),
        )
        .unwrap();
        assert!(robots_body.contains("User-agent: Googlebot\n"));
        assert!(robots_body.contains("Allow: /v1/works\n"));
        assert!(!robots_body.contains("/v1/me/"));
        assert!(!robots_body.contains("/v1/admin"));
        assert!(robots_body.ends_with("User-agent: *\nDisallow: /\n"));

        // Nothing the API serves is listed in search results
        for uri in ["/v1/works", "/v1/media/covers/cov_missing"] {
            let resp = app
                .clone()
                .oneshot(
                    Request::builder()
                        .method("GET")
                        .uri(uri)
                        .header("cf-connecting-ip", "203.0.113.9")
                        .body(Body::empty())
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(resp.headers()["x-robots-tag"], "noindex", "{uri}");
        }

        // 2. Anonymous deep offset scraping is rejected with 400
        let deep_anon = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("GET")
                    .uri("/v1/works?offset=5000")
                    .header("cf-connecting-ip", "203.0.113.10")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(deep_anon.status(), StatusCode::BAD_REQUEST);

        // Authenticated user can paginate deeper
        let deep_auth = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("GET")
                    .uri("/v1/works?offset=5000")
                    .header("authorization", "Bearer dev:reader-2:reader2")
                    .header("cf-connecting-ip", "203.0.113.10")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(deep_auth.status(), StatusCode::OK);

        // 3. Per-IP anonymous read rate limiter trips at 91st request with 429 + Retry-After,
        // without blocking a different IP or an authenticated user on the same CG-NAT IP
        for _ in 0..READ_ANON_RATE_MAX_PER_WINDOW {
            let r = app
                .clone()
                .oneshot(
                    Request::builder()
                        .method("GET")
                        .uri("/v1/stats")
                        .header("cf-connecting-ip", "198.51.100.77")
                        .body(Body::empty())
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(r.status(), StatusCode::OK);
        }

        let blocked = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("GET")
                    .uri("/v1/stats")
                    .header("cf-connecting-ip", "198.51.100.77")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(blocked.status(), StatusCode::TOO_MANY_REQUESTS);
        assert_eq!(
            blocked
                .headers()
                .get(header::RETRY_AFTER)
                .and_then(|v| v.to_str().ok()),
            Some("60")
        );

        let other_ip = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("GET")
                    .uri("/v1/stats")
                    .header("cf-connecting-ip", "198.51.100.88")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(other_ip.status(), StatusCode::OK);

        let same_ip_auth = app
            .oneshot(
                Request::builder()
                    .method("GET")
                    .uri("/v1/works")
                    .header("cf-connecting-ip", "198.51.100.77")
                    .header("authorization", "Bearer dev:reader-3:reader3")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(same_ip_auth.status(), StatusCode::OK);
    }

    #[tokio::test]
    async fn discovery_format_year_score_distribution_and_similar_works() {
        let app = build_router(test_state(OidcConfig::dev_only()));

        let create_work = |title: &str, year: i16, tags: &[&str]| {
            serde_json::json!({
                "title": title,
                "releaseYear": year,
                "status": "ongoing",
                "fingerprint": {
                    "normalizedTitle": title.to_lowercase(),
                    "canonicalTags": tags
                }
            })
        };

        let mut ids = Vec::new();
        for payload in [
            create_work("Classic Blade", 1998, &["Action", "Historical"]),
            create_work("Solo Tower", 2021, &["Action", "Fantasy", "Manhwa"]),
            create_work("Modern Blade", 2023, &["Action", "Fantasy"]),
        ] {
            let res = app
                .clone()
                .oneshot(
                    Request::builder()
                        .method("POST")
                        .uri("/v1/works/resolve")
                        .header("content-type", "application/json")
                        .header("authorization", "Bearer dev:u1:alice")
                        .body(Body::from(payload.to_string()))
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(res.status(), StatusCode::OK);
            let body = res.into_body().collect().await.unwrap().to_bytes();
            let w: WorkSummary = serde_json::from_slice(&body).unwrap();
            ids.push(w.work_id);
        }

        // Rate "Solo Tower" with 5★ and 4★ from two users
        for (user, stars) in [("dev:u1:alice", 5), ("dev:u2:bob", 4)] {
            let res = app
                .clone()
                .oneshot(
                    Request::builder()
                        .method("PUT")
                        .uri(format!("/v1/works/{}/rating", ids[1]))
                        .header("content-type", "application/json")
                        .header("authorization", format!("Bearer {user}"))
                        .body(Body::from(
                            serde_json::json!({ "stars": stars }).to_string(),
                        ))
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(res.status(), StatusCode::OK);
        }

        // Format filter: manhwa returns only Solo Tower
        let manhwa_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/v1/works?format=manhwa")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(manhwa_res.status(), StatusCode::OK);
        let manhwa_list: WorkListResponse =
            serde_json::from_slice(&manhwa_res.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(manhwa_list.works.len(), 1);
        assert_eq!(manhwa_list.works[0].canonical_title, "Solo Tower");

        // Year range filter: yearMin=2020 returns Solo Tower + Modern Blade
        let modern_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/v1/works?yearMin=2020&sort=trending")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(modern_res.status(), StatusCode::OK);
        let modern_list: WorkListResponse =
            serde_json::from_slice(&modern_res.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(modern_list.works.len(), 2);
        assert_eq!(modern_list.works[0].canonical_title, "Solo Tower");

        // Details returns scoreDistribution [0,0,0,1,1] and similarWorks starting with Modern Blade (2 shared tags)
        let details_res = app
            .oneshot(
                Request::builder()
                    .uri(format!("/v1/works/{}/details", ids[1]))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(details_res.status(), StatusCode::OK);
        let details: WorkMetadataDetailsResponse =
            serde_json::from_slice(&details_res.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(details.score_distribution, [0, 0, 0, 1, 1]);
        assert_eq!(details.similar_works.len(), 2);
        assert_eq!(details.similar_works[0].canonical_title, "Modern Blade");
    }

    #[tokio::test]
    async fn personal_reading_list_crud_and_isolation() {
        let app = build_router(test_state(OidcConfig::dev_only()));

        // Anonymous request must be rejected with 401
        let unauth = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/v1/me/library")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(unauth.status(), StatusCode::UNAUTHORIZED);

        // Create a work first
        let create_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/v1/works/resolve")
                    .header("content-type", "application/json")
                    .header("authorization", "Bearer dev:u1:alice")
                    .body(Body::from(
                        serde_json::json!({
                            "title": "Frieren: Beyond Journey's End",
                            "status": "ongoing",
                            "fingerprint": {
                                "normalizedTitle": "frieren beyond journeys end",
                                "canonicalTags": ["Fantasy", "Adventure"]
                            }
                        })
                        .to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(create_res.status(), StatusCode::OK);
        let work: WorkSummary =
            serde_json::from_slice(&create_res.into_body().collect().await.unwrap().to_bytes())
                .unwrap();

        // Upsert for unknown work returns 404
        let missing_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("PUT")
                    .uri("/v1/me/library/wrk_nonexistent")
                    .header("content-type", "application/json")
                    .header("authorization", "Bearer dev:u1:alice")
                    .body(Body::from(
                        serde_json::json!({ "status": "reading" }).to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(missing_res.status(), StatusCode::NOT_FOUND);

        // Alice saves work as reading ch 12, favorite
        let put_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("PUT")
                    .uri(format!("/v1/me/library/{}", work.work_id))
                    .header("content-type", "application/json")
                    .header("authorization", "Bearer dev:u1:alice")
                    .body(Body::from(
                        serde_json::json!({
                            "status": "reading",
                            "progressChapter": 12.0,
                            "isFavorite": true
                        })
                        .to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(put_res.status(), StatusCode::OK);
        assert_eq!(
            put_res
                .headers()
                .get(header::CACHE_CONTROL)
                .and_then(|v| v.to_str().ok()),
            Some("private, no-store")
        );
        let saved: crate::models::UserLibraryEntry =
            serde_json::from_slice(&put_res.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(saved.status, "reading");
        assert_eq!(saved.progress_chapter, Some(12.0));
        assert!(saved.is_favorite);

        // Alice updates only progressChapter -> status & favorite preserved
        let patch_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("PUT")
                    .uri(format!("/v1/me/library/{}", work.work_id))
                    .header("content-type", "application/json")
                    .header("authorization", "Bearer dev:u1:alice")
                    .body(Body::from(
                        serde_json::json!({ "progressChapter": 15.0 }).to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(patch_res.status(), StatusCode::OK);
        let updated: crate::models::UserLibraryEntry =
            serde_json::from_slice(&patch_res.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(updated.status, "reading");
        assert_eq!(updated.progress_chapter, Some(15.0));
        assert!(updated.is_favorite);

        // Bob's library is isolated (empty)
        let bob_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/v1/me/library")
                    .header("authorization", "Bearer dev:u2:bob")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(bob_res.status(), StatusCode::OK);
        let bob_list: UserLibraryResponse =
            serde_json::from_slice(&bob_res.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert!(bob_list.entries.is_empty());

        // Alice's list filtered by status=reading returns 1 entry; status=completed returns 0
        let alice_reading = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/v1/me/library?status=reading")
                    .header("authorization", "Bearer dev:u1:alice")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        let alice_list: UserLibraryResponse = serde_json::from_slice(
            &alice_reading
                .into_body()
                .collect()
                .await
                .unwrap()
                .to_bytes(),
        )
        .unwrap();
        assert_eq!(alice_list.entries.len(), 1);
        assert_eq!(alice_list.entries[0].progress_chapter, Some(15.0));

        let alice_completed = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/v1/me/library?status=completed")
                    .header("authorization", "Bearer dev:u1:alice")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        let alice_completed_list: UserLibraryResponse = serde_json::from_slice(
            &alice_completed
                .into_body()
                .collect()
                .await
                .unwrap()
                .to_bytes(),
        )
        .unwrap();
        assert!(alice_completed_list.entries.is_empty());

        // Delete returns 204 and empties Alice's library
        let del_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("DELETE")
                    .uri(format!("/v1/me/library/{}", work.work_id))
                    .header("authorization", "Bearer dev:u1:alice")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(del_res.status(), StatusCode::NO_CONTENT);

        let after_del = app
            .oneshot(
                Request::builder()
                    .uri("/v1/me/library")
                    .header("authorization", "Bearer dev:u1:alice")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        let after_list: UserLibraryResponse =
            serde_json::from_slice(&after_del.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert!(after_list.entries.is_empty());
    }

    #[tokio::test]
    async fn genres_and_top_rankings_by_genre_and_format() {
        let app = build_router(test_state(OidcConfig::dev_only()));

        let seed = |title: &str, tags: &[&str]| {
            serde_json::json!({
                "title": title,
                "status": "ongoing",
                "fingerprint": {
                    "normalizedTitle": title.to_lowercase(),
                    "canonicalTags": tags
                }
            })
        };

        let mut ids = Vec::new();
        for payload in [
            seed("Murim Blade", &["Manhwa", "Action", "Murim"]),
            seed("Dungeon Kitchen", &["Manga", "Adventure", "Comedy"]),
            seed("Shadow Hunter", &["Webtoons", "Action", "Fantasy"]),
        ] {
            let res = app
                .clone()
                .oneshot(
                    Request::builder()
                        .method("POST")
                        .uri("/v1/works/resolve")
                        .header("content-type", "application/json")
                        .header("authorization", "Bearer dev:u1:alice")
                        .body(Body::from(payload.to_string()))
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(res.status(), StatusCode::OK);
            let w: WorkSummary =
                serde_json::from_slice(&res.into_body().collect().await.unwrap().to_bytes())
                    .unwrap();
            ids.push(w.work_id);
        }

        // Bookmark + favorite Shadow Hunter so it rises to #1 in Action
        let save_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("PUT")
                    .uri(format!("/v1/me/library/{}", ids[2]))
                    .header("content-type", "application/json")
                    .header("authorization", "Bearer dev:u1:alice")
                    .body(Body::from(
                        serde_json::json!({ "status": "reading", "isFavorite": true }).to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(save_res.status(), StatusCode::OK);

        // /v1/genres excludes format meta-tags (manhwa/manga/webtoons) and puts action first (count 2)
        let genres_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/v1/genres?limit=10")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(genres_res.status(), StatusCode::OK);
        let genre_list: GenreListResponse =
            serde_json::from_slice(&genres_res.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(genre_list.genres[0].tag, "action");
        assert_eq!(genre_list.genres[0].count, 2);
        assert!(genre_list
            .genres
            .iter()
            .all(|g| g.tag != "manhwa" && g.tag != "webtoons" && g.tag != "manga"));

        // /v1/rankings?genre=action&format=manhwa returns Shadow Hunter #1 and Murim Blade #2
        let rank_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/v1/rankings?genre=action&format=manhwa&limit=10")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(rank_res.status(), StatusCode::OK);
        let rankings: RankingsResponse =
            serde_json::from_slice(&rank_res.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(rankings.genre.as_deref(), Some("action"));
        assert_eq!(rankings.format.as_deref(), Some("manhwa"));
        assert_eq!(rankings.rankings.len(), 2);
        assert_eq!(rankings.rankings[0].rank, 1);
        assert_eq!(rankings.rankings[0].work.canonical_title, "Shadow Hunter");
        assert_eq!(rankings.rankings[0].reader_count, 1);
        assert_eq!(rankings.rankings[1].rank, 2);
        assert_eq!(rankings.rankings[1].work.canonical_title, "Murim Blade");

        // /v1/genres?parent=action returns co-occurring sub-genres (murim, fantasy) excluding action itself
        let sub_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/v1/genres?parent=action&limit=10")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(sub_res.status(), StatusCode::OK);
        let sub_list: GenreListResponse =
            serde_json::from_slice(&sub_res.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert!(sub_list.genres.iter().all(|g| g.tag != "action"));
        assert!(sub_list.genres.iter().any(|g| g.tag == "murim"));

        // /v1/works?tag=action&subtag=murim returns only Murim Blade
        let sub_works_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/v1/works?tag=action&subtag=murim")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(sub_works_res.status(), StatusCode::OK);
        let sub_works: WorkListResponse = serde_json::from_slice(
            &sub_works_res
                .into_body()
                .collect()
                .await
                .unwrap()
                .to_bytes(),
        )
        .unwrap();
        assert_eq!(sub_works.works.len(), 1);
        assert_eq!(sub_works.works[0].canonical_title, "Murim Blade");

        // /v1/rankings?genre=action&subgenre=murim returns Murim Blade #1
        let sub_rank_res = app
            .oneshot(
                Request::builder()
                    .uri("/v1/rankings?genre=action&subgenre=murim&limit=10")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(sub_rank_res.status(), StatusCode::OK);
        let sub_rank: RankingsResponse =
            serde_json::from_slice(&sub_rank_res.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(sub_rank.subgenre.as_deref(), Some("murim"));
        assert_eq!(sub_rank.rankings.len(), 1);
        assert_eq!(sub_rank.rankings[0].work.canonical_title, "Murim Blade");
    }

    async fn pg_test_router() -> Option<(
        Router,
        Arc<CatalogBackend>,
        tokio::sync::MutexGuard<'static, ()>,
    )> {
        let (state, _, guard) = pg_test_state().await?;
        let store = Arc::clone(&state.store);
        Some((build_router(state), store, guard))
    }

    async fn pg_test_state(
    ) -> Option<(AppState, sqlx::PgPool, tokio::sync::MutexGuard<'static, ()>)> {
        let url = std::env::var("TEST_DATABASE_URL").ok()?;
        let guard = crate::pg_store::test_pg_lock().lock().await;

        let pg = crate::pg_store::PgCatalogStore::connect(&url)
            .await
            .expect("connect test postgres")
            .with_duplicate_merging(true);
        let pool = pg.pool();
        sqlx::query(
            "TRUNCATE TABLE user_list_follows, user_list_items, user_lists, user_reading_list, work_source_availability, work_official_links, work_tracker_listings, work_chapters, comment_reports, comment_votes, work_comments, work_ratings, work_aliases, canonical_works, creator_reports, creator_follows, creator_chapters, creator_series, creator_media, catalog_seed_state RESTART IDENTITY CASCADE",
        )
        .execute(&pool)
        .await
        .expect("truncate test tables");

        let state = AppState {
            store: Arc::new(CatalogBackend::postgres(pg)),
            creators: Arc::new(CreatorBackend::postgres(pool.clone())),
            media: Arc::new(MediaStore::memory()),
            creator_quota_bytes: TEST_CREATOR_QUOTA_BYTES,
            auth: AuthVerifier::new(OidcConfig::dev_only()),
            rate_limiter: WriteRateLimiter::default(),
            inspect_semaphore: Arc::new(tokio::sync::Semaphore::new(INSPECT_SITE_MAX_CONCURRENT)),
            inspect_cache: crate::site_inspect::InspectSiteCache::default(),
            enable_auto_enrich: false,
            admin: Arc::new(AdminConfig::new(&dev_sub("dev:admin").await, None)),
            metrics: Arc::new(ApiMetrics::new()),
        };
        Some((state, pool, guard))
    }

    async fn seed_pg_catalog_fixtures(store: &CatalogBackend) -> (String, String, String) {
        let bluelock = store
            .upsert_seeded_work(crate::anilist::AnilistEnrichment {
                canonical_title: Some("Blue Lock".into()),
                author: Some("Muneyuki Kaneshiro".into()),
                synopsis: Some("Japan seeks the ultimate striker.".into()),
                status: Some("ongoing".into()),
                release_year: Some(2018),
                cover_url: Some("/v1/media/covers/cov_11111111111111111111111111111111".into()),
                tags: vec!["Action".into(), "Sports".into(), "Football".into()],
                popularity: Some(128_646),
                average_score: Some(82),
                external_ids: crate::models::WireExternalIds {
                    anilist: Some(106_130),
                    mal: Some(114_745),
                    ..Default::default()
                },
                aliases: vec![crate::models::WorkAliasRecord {
                    title: "BLUELOCK".into(),
                    kind: "anilist_romaji".into(),
                }],
                tracker_listings: vec![crate::models::TrackerListingRecord {
                    tracker: "anilist".into(),
                    remote_id: "106130".into(),
                    listed_title: "Blue Lock".into(),
                    url: Some("https://anilist.co/manga/106130".into()),
                }],
                official_links: vec![crate::models::OfficialLinkRecord {
                    site: "Kodansha".into(),
                    url: "https://kodansha.us/series/blue-lock/".into(),
                    lang: Some("English".into()),
                }],
            })
            .await
            .expect("seed blue lock")
            .expect("blue lock id");

        let slamdunk = store
            .upsert_seeded_work(crate::anilist::AnilistEnrichment {
                canonical_title: Some("Slam Dunk".into()),
                author: Some("Takehiko Inoue".into()),
                synopsis: Some("Basketball classic.".into()),
                status: Some("completed".into()),
                release_year: Some(1990),
                cover_url: Some("/v1/media/covers/cov_22222222222222222222222222222222".into()),
                tags: vec!["Comedy".into(), "Sports".into(), "Basketball".into()],
                popularity: Some(76_010),
                average_score: Some(90),
                external_ids: crate::models::WireExternalIds {
                    anilist: Some(30_051),
                    mal: Some(51),
                    ..Default::default()
                },
                ..Default::default()
            })
            .await
            .expect("seed slam dunk")
            .expect("slam dunk id");

        let solo = store
            .upsert_seeded_work(crate::anilist::AnilistEnrichment {
                canonical_title: Some("Solo Leveling".into()),
                author: Some("Chugong".into()),
                synopsis: Some("Hunter rises.".into()),
                status: Some("completed".into()),
                release_year: Some(2018),
                cover_url: Some("/v1/media/covers/cov_33333333333333333333333333333333".into()),
                tags: vec![
                    "Manhwa".into(),
                    "Action".into(),
                    "Fantasy".into(),
                    "Dungeon".into(),
                ],
                popularity: Some(291_601),
                average_score: Some(84),
                external_ids: crate::models::WireExternalIds {
                    anilist: Some(105_398),
                    ..Default::default()
                },
                ..Default::default()
            })
            .await
            .expect("seed solo leveling")
            .expect("solo leveling id");

        (bluelock, slamdunk, solo)
    }

    #[tokio::test]
    async fn pg_api_works_list_and_filters() {
        let Some((app, store, _guard)) = pg_test_router().await else {
            return;
        };
        let _ = seed_pg_catalog_fixtures(&store).await;

        let res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/v1/works?tag=sports&subtag=football&sort=trending")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let body: WorkListResponse =
            serde_json::from_slice(&res.into_body().collect().await.unwrap().to_bytes()).unwrap();
        assert_eq!(body.works.len(), 1);
        assert_eq!(body.works[0].canonical_title, "Blue Lock");

        let manhwa_res = app
            .oneshot(
                Request::builder()
                    .uri("/v1/works?format=manhwa&yearMin=2010&yearMax=2019")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(manhwa_res.status(), StatusCode::OK);
        let manhwa: WorkListResponse =
            serde_json::from_slice(&manhwa_res.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(manhwa.works.len(), 1);
        assert_eq!(manhwa.works[0].canonical_title, "Solo Leveling");
    }

    #[tokio::test]
    async fn pg_api_work_details_and_similar_works() {
        let Some((app, store, _guard)) = pg_test_router().await else {
            return;
        };
        let (bluelock_id, _, _) = seed_pg_catalog_fixtures(&store).await;

        let work_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri(format!("/v1/works/{bluelock_id}"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(work_res.status(), StatusCode::OK);

        let details_res = app
            .oneshot(
                Request::builder()
                    .uri(format!("/v1/works/{bluelock_id}/details"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(details_res.status(), StatusCode::OK);
        let details: crate::models::WorkMetadataDetailsResponse =
            serde_json::from_slice(&details_res.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(details.work_id, bluelock_id);
        assert!(details.aliases.iter().any(|a| a.title == "BLUELOCK"));
        assert!(details
            .tracker_listings
            .iter()
            .any(|t| t.tracker == "anilist"));
        assert!(details.official_links.iter().any(|l| l.site == "Kodansha"));
        assert!(!details.similar_works.is_empty());
    }

    #[tokio::test]
    async fn pg_api_genres_and_rankings() {
        let Some((app, store, _guard)) = pg_test_router().await else {
            return;
        };
        let _ = seed_pg_catalog_fixtures(&store).await;

        let sub_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/v1/genres?parent=sports&limit=20")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(sub_res.status(), StatusCode::OK);
        let sub_genres: GenreListResponse =
            serde_json::from_slice(&sub_res.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert!(sub_genres.genres.iter().any(|g| g.tag == "football"));
        assert!(sub_genres.genres.iter().any(|g| g.tag == "basketball"));
        assert!(sub_genres.genres.iter().all(|g| g.tag != "sports"));

        let rank_res = app
            .oneshot(
                Request::builder()
                    .uri("/v1/rankings?genre=sports&subgenre=football&limit=10")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(rank_res.status(), StatusCode::OK);
        let rankings: RankingsResponse =
            serde_json::from_slice(&rank_res.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(rankings.rankings.len(), 1);
        assert_eq!(rankings.rankings[0].work.canonical_title, "Blue Lock");
    }

    #[tokio::test]
    async fn pg_api_chapters_ratings_comments_library_and_stats() {
        let Some((app, store, _guard)) = pg_test_router().await else {
            return;
        };
        let (bluelock_id, _, _) = seed_pg_catalog_fixtures(&store).await;

        // Chapters sync & read
        let sync_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri(format!("/v1/works/{bluelock_id}/chapters/sync"))
                    .header("authorization", "Bearer dev:user-pg-1")
                    .header("content-type", "application/json")
                    .body(Body::from(
                        r#"{"chapters":[{"chapterNumber":1,"chapterTitle":"Dream"},{"chapterNumber":2,"chapterTitle":"Monster"}]}"#,
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(sync_res.status(), StatusCode::OK);

        let ch_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri(format!("/v1/works/{bluelock_id}/chapters"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(ch_res.status(), StatusCode::OK);
        let ch_body: WorkChaptersResponse =
            serde_json::from_slice(&ch_res.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(ch_body.chapters.len(), 2);

        // Rate + comment
        let rate_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("PUT")
                    .uri(format!("/v1/works/{bluelock_id}/rating"))
                    .header("authorization", "Bearer dev:user-pg-1")
                    .header("content-type", "application/json")
                    .body(Body::from(r#"{"stars":5,"review":"Peak football!"}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(rate_res.status(), StatusCode::OK);

        let comment_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri(format!("/v1/works/{bluelock_id}/comments"))
                    .header("authorization", "Bearer dev:user-pg-1")
                    .header("content-type", "application/json")
                    .body(Body::from(r#"{"body":"Great arc","chapterNumber":2}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(comment_res.status(), StatusCode::CREATED);

        // Personal reading list CRUD + auth guard
        let anon_lib = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/v1/me/library")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(anon_lib.status(), StatusCode::UNAUTHORIZED);

        let put_lib = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("PUT")
                    .uri(format!("/v1/me/library/{bluelock_id}"))
                    .header("authorization", "Bearer dev:user-pg-1")
                    .header("content-type", "application/json")
                    .body(Body::from(
                        r#"{"status":"reading","progressChapter":2,"isFavorite":true}"#,
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(put_lib.status(), StatusCode::OK);

        let get_lib = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/v1/me/library?status=reading")
                    .header("authorization", "Bearer dev:user-pg-1")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(get_lib.status(), StatusCode::OK);
        let lib_body: UserLibraryResponse =
            serde_json::from_slice(&get_lib.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(lib_body.entries.len(), 1);

        // Stats endpoint reflects real Postgres counts
        let stats_res = app
            .oneshot(
                Request::builder()
                    .uri("/v1/stats")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(stats_res.status(), StatusCode::OK);
        let stats: crate::models::CatalogStatsResponse =
            serde_json::from_slice(&stats_res.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(stats.work_count, 3);
        assert_eq!(stats.rating_count, 1);
        assert_eq!(stats.comment_count, 1);
    }

    async fn dev_sub(token: &str) -> String {
        let mut headers = HeaderMap::new();
        headers.insert(
            header::AUTHORIZATION,
            format!("Bearer {token}").parse().unwrap(),
        );
        AuthVerifier::new(OidcConfig::dev_only())
            .authenticate(&headers)
            .await
            .expect("dev actor")
            .sub
    }

    async fn admin_get(app: &Router, uri: &str, token: Option<&str>) -> (StatusCode, Vec<u8>) {
        let mut req = Request::builder().uri(uri);
        if let Some(token) = token {
            req = req.header("authorization", format!("Bearer {token}"));
        }
        let res = app
            .clone()
            .oneshot(req.body(Body::empty()).unwrap())
            .await
            .unwrap();
        let status = res.status();
        let body = res.into_body().collect().await.unwrap().to_bytes().to_vec();
        (status, body)
    }

    async fn send(
        app: &Router,
        method: &str,
        uri: &str,
        token: Option<&str>,
        body: serde_json::Value,
    ) -> (StatusCode, serde_json::Value) {
        let mut req = Request::builder()
            .method(method)
            .uri(uri)
            .header("content-type", "application/json");
        if let Some(token) = token {
            req = req.header("authorization", format!("Bearer {token}"));
        }
        let res = app
            .clone()
            .oneshot(req.body(Body::from(body.to_string())).unwrap())
            .await
            .unwrap();
        let status = res.status();
        let bytes = res.into_body().collect().await.unwrap().to_bytes();
        (
            status,
            serde_json::from_slice(&bytes).unwrap_or(serde_json::Value::Null),
        )
    }

    async fn proposals(app: &Router) -> crate::models::CatalogProposalsResponse {
        let (status, body) = admin_get(app, "/v1/admin/proposals", Some("dev:admin")).await;
        assert_eq!(status, StatusCode::OK);
        serde_json::from_slice(&body).unwrap()
    }

    async fn decide(app: &Router, id: &str, decision: &str) {
        let uri = format!("/v1/admin/proposals/{id}/{decision}");
        let (status, _) = send(app, "POST", &uri, Some("dev:admin"), serde_json::json!({})).await;
        assert_eq!(status, StatusCode::NO_CONTENT);
    }

    /// Runs the same catalog protection contract against either backend. `/v1/works` must be empty.
    async fn assert_catalog_protection_contract(app: Router) {
        use serde_json::json;
        const USER: Option<&str> = Some("dev:reader-1");
        let resolve = "/v1/works/resolve";
        let batch = "/v1/works/contribute-batch";

        let (status, one_piece) = send(
            &app,
            "POST",
            batch,
            USER,
            json!({ "items": [{
                "title": "One Piece",
                "author": "Eiichiro Oda",
                "synopsis": "Pirates.",
                "fingerprint": { "normalizedTitle": "one piece", "externalIds": { "anilist": 30013 } },
                "chapters": [{ "chapterNumber": 1, "chapterTitle": "Romance Dawn" }]
            }] }),
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        let op_id = one_piece["workIds"][0].as_str().unwrap().to_string();
        assert_eq!(proposals(&app).await.total, 0);

        // One Piece's ID under another title still reads One Piece, for guests and accounts, but
        // must not turn "Naruto" into an alias of it.
        let hijack = json!({
            "title": "Naruto",
            "fingerprint": { "normalizedTitle": "naruto", "externalIds": { "anilist": 30013 } }
        });
        for token in [None, USER] {
            let (status, body) = send(&app, "POST", resolve, token, hijack.clone()).await;
            assert_eq!(status, StatusCode::OK);
            assert_eq!(body["workId"], op_id.as_str());
        }
        let naruto = json!({ "title": "Naruto", "fingerprint": { "normalizedTitle": "naruto" } });
        let (_, checked) = send(
            &app,
            "POST",
            "/v1/works/catalog-check",
            None,
            json!({ "items": [{ "key": "n", "normalizedTitle": "naruto" }] }),
        )
        .await;
        assert_eq!(checked["results"][0]["exists"], false);

        // A tracker listing cannot smuggle the alias in either.
        send(
            &app,
            "POST",
            batch,
            USER,
            json!({ "items": [{
                "title": "One Piece",
                "fingerprint": { "normalizedTitle": "one piece" },
                "trackerListings": [{ "tracker": "anilist", "remoteId": "30013", "listedTitle": "Naruto" }]
            }] }),
        )
        .await;
        let waiting = proposals(&app).await;
        assert_eq!(waiting.total, 1);
        assert_eq!(waiting.proposals[0].submit_count, 3);
        assert_eq!(
            waiting.proposals[0].work_title.as_deref(),
            Some("One Piece")
        );
        assert_eq!(waiting.proposals[0].changes.titles, vec!["Naruto"]);
        decide(&app, &waiting.proposals[0].id, "reject").await;
        send(&app, "POST", resolve, None, hijack).await;
        assert_eq!(proposals(&app).await.total, 0);

        // Guests cannot create works; the title waits for review and is counted once.
        for _ in 0..2 {
            let (status, _) = send(&app, "POST", resolve, None, naruto.clone()).await;
            assert_eq!(status, StatusCode::NOT_FOUND);
        }
        let (status, body) = send(&app, "POST", batch, None, json!({ "items": [naruto] })).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(body["processed"], 1);
        assert_eq!(body["works"], json!([]));
        let (_, works) = send(&app, "GET", "/v1/works", None, json!({})).await;
        assert_eq!(works["works"].as_array().unwrap().len(), 1);

        // Guests cannot rename chapters or add them directly.
        let sync = format!("/v1/works/{op_id}/chapters/sync");
        let (status, body) = send(
            &app,
            "POST",
            &sync,
            None,
            json!({ "chapters": [
                { "chapterNumber": 1, "chapterTitle": "A much longer vandalised title" },
                { "chapterNumber": 2, "chapterTitle": "They Call Him Luffy" }
            ] }),
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(
            (&body["syncedCount"], &body["totalChapters"]),
            (&json!(0), &json!(1))
        );
        let chapters_uri = format!("/v1/works/{op_id}/chapters");
        let (_, body) = send(&app, "GET", &chapters_uri, None, json!({})).await;
        assert_eq!(body["chapters"].as_array().unwrap().len(), 1);
        assert_eq!(body["chapters"][0]["chapterTitle"], "Romance Dawn");

        // Accounts can name an unnamed chapter, but not rename one.
        let (_, second) = send(
            &app,
            "POST",
            batch,
            USER,
            json!({ "items": [{
                "title": "Berserk",
                "fingerprint": { "normalizedTitle": "berserk" },
                "chapters": [{ "chapterNumber": 1 }]
            }] }),
        )
        .await;
        let berserk = second["workIds"][0].as_str().unwrap();
        for title in [
            "The Black Swordsman",
            "A much longer vandalised chapter title",
        ] {
            let (status, _) = send(
                &app,
                "POST",
                &format!("/v1/works/{berserk}/chapters/sync"),
                USER,
                json!({ "chapters": [{ "chapterNumber": 1, "chapterTitle": title }] }),
            )
            .await;
            assert_eq!(status, StatusCode::OK);
            let uri = format!("/v1/works/{berserk}/chapters");
            let (_, body) = send(&app, "GET", &uri, None, json!({})).await;
            assert_eq!(body["chapters"][0]["chapterTitle"], "The Black Swordsman");
        }

        // Only admins edit metadata or see and decide proposals.
        let metadata = format!("/v1/works/{op_id}/metadata");
        let edit = json!({ "author": "Vandal", "synopsis": "Nope." });
        let (status, _) = send(&app, "PUT", &metadata, None, edit.clone()).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED);
        let (status, _) = send(&app, "PUT", &metadata, USER, edit).await;
        assert_eq!(status, StatusCode::FORBIDDEN);
        let (_, work) = send(&app, "GET", &format!("/v1/works/{op_id}"), None, json!({})).await;
        assert_eq!(
            (&work["author"], &work["synopsis"]),
            (&json!("Eiichiro Oda"), &json!("Pirates."))
        );
        let waiting = proposals(&app).await;
        assert_eq!(waiting.total, 2);
        let (status, _) = admin_get(&app, "/v1/admin/proposals", USER).await;
        assert_eq!(status, StatusCode::FORBIDDEN);
        for decision in ["approve", "reject"] {
            let uri = format!("/v1/admin/proposals/{}/{decision}", waiting.proposals[0].id);
            let (status, _) = send(&app, "POST", &uri, USER, json!({})).await;
            assert_eq!(status, StatusCode::FORBIDDEN);
            let (status, _) = send(&app, "POST", &uri, None, json!({})).await;
            assert_eq!(status, StatusCode::UNAUTHORIZED);
        }

        // Approving applies exactly what was proposed.
        for p in &waiting.proposals {
            decide(&app, &p.id, "approve").await;
        }
        assert_eq!(proposals(&app).await.total, 0);
        let (_, works) = send(&app, "GET", "/v1/works", None, json!({})).await;
        assert_eq!(works["works"].as_array().unwrap().len(), 3);
        let (_, body) = send(&app, "GET", &chapters_uri, None, json!({})).await;
        let titles: Vec<_> = body["chapters"]
            .as_array()
            .unwrap()
            .iter()
            .map(|c| c["chapterTitle"].as_str().unwrap())
            .collect();
        assert_eq!(titles, vec!["They Call Him Luffy", "Romance Dawn"]);

        // A pending title whose ID was taken meanwhile cannot be approved into the wrong work.
        let bleach = |token| {
            send(
                &app,
                "POST",
                resolve,
                token,
                json!({
                    "title": if token.is_some() { "Vagabond" } else { "Bleach" },
                    "fingerprint": { "normalizedTitle": "", "externalIds": { "anilist": 30012 } }
                }),
            )
        };
        assert_eq!(bleach(None).await.0, StatusCode::NOT_FOUND);
        assert_eq!(bleach(USER).await.0, StatusCode::OK);
        let id = proposals(&app).await.proposals[0].id.clone();
        let uri = format!("/v1/admin/proposals/{id}/approve");
        let (status, _) = send(&app, "POST", &uri, Some("dev:admin"), json!({})).await;
        assert_eq!(status, StatusCode::CONFLICT);
        assert_eq!(proposals(&app).await.total, 1);
    }

    #[tokio::test]
    async fn catalog_is_protected_from_guests_and_mismatched_ids() {
        let mut state = test_state(OidcConfig::dev_only());
        state.admin = Arc::new(AdminConfig::new(&dev_sub("dev:admin").await, None));
        assert_catalog_protection_contract(build_router(state)).await;
    }

    #[tokio::test]
    async fn pg_api_catalog_is_protected_from_guests_and_mismatched_ids() {
        let Some((app, _store, _guard)) = pg_test_router().await else {
            return;
        };
        assert_catalog_protection_contract(app).await;
    }

    async fn post_chapter_comment(app: &Router, work_id: &str, token: &str, chapter: Option<f64>) {
        let res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri(format!("/v1/works/{work_id}/comments"))
                    .header("authorization", format!("Bearer {token}"))
                    .header("content-type", "application/json")
                    .body(Body::from(
                        serde_json::json!({ "body": "Great arc", "chapterNumber": chapter })
                            .to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::CREATED);
    }

    /// Runs the same admin contract against either backend.
    async fn assert_admin_overview_contract(app: Router, first: &str, second: &str) {
        post_chapter_comment(&app, first, "dev:reader-1", Some(1.0)).await;
        post_chapter_comment(&app, first, "dev:reader-2", Some(1.0)).await;
        post_chapter_comment(&app, first, "dev:reader-1", None).await;
        tokio::time::sleep(Duration::from_millis(5)).await;
        post_chapter_comment(&app, second, "dev:reader-1", Some(10.5)).await;

        for uri in ["/v1/admin/overview", "/v1/admin/telemetry"] {
            assert_eq!(admin_get(&app, uri, None).await.0, StatusCode::UNAUTHORIZED);
            let (status, body) = admin_get(&app, uri, Some("dev:reader-1")).await;
            assert_eq!(status, StatusCode::FORBIDDEN);
            let denied: AdminDeniedResponse = serde_json::from_slice(&body).unwrap();
            assert_eq!(denied.account_id, dev_sub("dev:reader-1").await);
        }

        let (status, body) = admin_get(&app, "/v1/admin/overview", Some("dev:admin")).await;
        assert_eq!(status, StatusCode::OK);
        let recent: AdminOverviewResponse = serde_json::from_slice(&body).unwrap();
        assert_eq!(recent.visible_comments, 4);
        assert_eq!(recent.hidden_comments, 0);
        assert_eq!(recent.commenters, 2);
        assert_eq!(recent.active_accounts, 2);
        assert_eq!(recent.commented_works, 2);
        assert_eq!(recent.commented_chapters, 2);
        assert_eq!(recent.chapters.len(), 2);
        assert_eq!(recent.chapters[0].work_id, second);
        assert_eq!(recent.chapters[0].chapter_number, 10.5);

        let (_, body) = admin_get(
            &app,
            "/v1/admin/overview?sort=most&limit=1",
            Some("dev:admin"),
        )
        .await;
        let most: AdminOverviewResponse = serde_json::from_slice(&body).unwrap();
        assert_eq!(most.commented_chapters, 2);
        assert_eq!(most.chapters.len(), 1);
        assert_eq!(most.chapters[0].work_id, first);
        assert_eq!(most.chapters[0].comment_count, 2);

        let (_, body) = admin_get(
            &app,
            "/v1/admin/overview?sort=most&limit=1&offset=1",
            Some("dev:admin"),
        )
        .await;
        let next: AdminOverviewResponse = serde_json::from_slice(&body).unwrap();
        assert_eq!(next.chapters[0].work_id, second);

        let (status, body) = admin_get(&app, "/v1/admin/telemetry?days=7", Some("dev:admin")).await;
        assert_eq!(status, StatusCode::OK);
        let telemetry: AdminTelemetryResponse = serde_json::from_slice(&body).unwrap();
        assert!(!telemetry.configured);
        assert_eq!(telemetry.days, 7);
    }

    #[tokio::test]
    async fn admin_overview_is_limited_to_allowlisted_accounts() {
        let mut state = test_state(OidcConfig::dev_only());
        state.admin = Arc::new(AdminConfig::new(&dev_sub("dev:admin").await, None));
        let store = Arc::clone(&state.store);
        let (first, second, _) = seed_pg_catalog_fixtures(&store).await;
        assert_admin_overview_contract(build_router(state), &first, &second).await;
    }

    #[tokio::test]
    async fn pg_api_admin_overview() {
        let Some((app, store, _guard)) = pg_test_router().await else {
            return;
        };
        let (first, second, _) = seed_pg_catalog_fixtures(&store).await;
        assert_admin_overview_contract(app.clone(), &first, &second).await;

        // Moderation states: a deleted comment leaves the table, a hidden one stays listed as hidden.
        let comments = store
            .list_comments(&first, Some(1.0), CommentSort::New, None)
            .await
            .unwrap()
            .unwrap();
        let reader_1 = dev_sub("dev:reader-1").await;
        let mut deleted = false;
        for comment in &comments {
            deleted |= matches!(
                store
                    .delete_comment(&first, &comment.id, &reader_1)
                    .await
                    .unwrap(),
                DeleteCommentOutcome::Deleted
            );
        }
        assert!(deleted);
        let remaining = store
            .list_comments(&first, Some(1.0), CommentSort::New, None)
            .await
            .unwrap()
            .unwrap();
        for reporter in ["r1", "r2", "r3"] {
            store
                .report_comment(&first, &remaining[0].id, reporter, "spam")
                .await
                .unwrap();
        }

        let (_, body) = admin_get(&app, "/v1/admin/overview?sort=most", Some("dev:admin")).await;
        let overview: AdminOverviewResponse = serde_json::from_slice(&body).unwrap();
        assert_eq!(overview.visible_comments, 2);
        assert_eq!(overview.hidden_comments, 1);
        assert_eq!(overview.deleted_comments, 1);
        assert_eq!(overview.reported_comments, 1);
        let row = overview
            .chapters
            .iter()
            .find(|r| r.work_id == first)
            .unwrap();
        assert_eq!((row.comment_count, row.hidden_count), (0, 1));
    }

    #[tokio::test]
    async fn pg_api_catalog_check_and_batch_contribute() {
        let Some((app, store, _guard)) = pg_test_router().await else {
            return;
        };
        let _ = seed_pg_catalog_fixtures(&store).await;

        let check_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/v1/works/catalog-check")
                    .header("authorization", "Bearer dev:user-pg-1")
                    .header("content-type", "application/json")
                    .body(Body::from(
                        r#"{"items":[{"key":"k1","normalizedTitle":"blue lock","externalIds":{"anilist":106130}}]}"#,
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(check_res.status(), StatusCode::OK);
        let checked: CatalogCheckResponse =
            serde_json::from_slice(&check_res.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(checked.results.len(), 1);
        assert!(checked.results[0].exists);

        let batch_res = app
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/v1/works/contribute-batch")
                    .header("authorization", "Bearer dev:user-pg-1")
                    .header("content-type", "application/json")
                    .body(Body::from(
                        r#"{"items":[{"title":"Ao Ashi","author":"Yugo Kobayashi","fingerprint":{"normalizedTitle":"ao ashi","canonicalTags":["Sports","Football"]}}]}"#,
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(batch_res.status(), StatusCode::OK);
        let batch: BatchContributeResponse =
            serde_json::from_slice(&batch_res.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(batch.processed, 1);
    }

    fn anilist_record(
        anilist: i64,
        title: &str,
        author: &str,
        aliases: &[&str],
    ) -> crate::anilist::AnilistEnrichment {
        crate::anilist::AnilistEnrichment {
            canonical_title: Some(title.into()),
            author: Some(author.into()),
            external_ids: crate::models::WireExternalIds {
                anilist: Some(anilist),
                ..Default::default()
            },
            aliases: aliases
                .iter()
                .map(|t| crate::models::WorkAliasRecord {
                    title: (*t).into(),
                    kind: "anilist_romaji".into(),
                })
                .collect(),
            ..Default::default()
        }
    }

    /// Submits a title as a signed-in reader and returns its work ID.
    async fn submit_title(app: &Router, title: &str, extra: serde_json::Value) -> String {
        let mut item = serde_json::json!({
            "title": title,
            "fingerprint": { "normalizedTitle": normalize_text(title) },
        });
        item.as_object_mut()
            .unwrap()
            .extend(extra.as_object().cloned().unwrap_or_default());
        let (status, body) = send(
            app,
            "POST",
            "/v1/works/contribute-batch",
            Some("dev:contributor"),
            serde_json::json!({ "items": [item] }),
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        body["workIds"][0].as_str().unwrap().to_string()
    }

    async fn raw_pg_pool() -> sqlx::PgPool {
        sqlx::PgPool::connect(&std::env::var("TEST_DATABASE_URL").unwrap())
            .await
            .unwrap()
    }

    #[tokio::test]
    async fn pg_api_merging_duplicate_works_keeps_reader_data_and_old_links() {
        let Some((app, store, _guard)) = pg_test_router().await else {
            return;
        };
        let null = serde_json::Value::Null;
        let kept = submit_title(
            &app,
            "Solo Leveling",
            serde_json::json!({ "chapters": [{ "chapterNumber": 1.0 }] }),
        )
        .await;
        let old = submit_title(
            &app,
            "Na Honjaman Level Up",
            serde_json::json!({
                "synopsis": "Weakest hunter rises.",
                "chapters": [
                    { "chapterNumber": 1.0, "chapterTitle": "Awakening" },
                    { "chapterNumber": 179.0, "chapterTitle": "Finale" }
                ],
                "sourceSignals": [{ "sourceKey": "mihon:111", "latestChapter": 179.0 }]
            }),
        )
        .await;
        assert_ne!(kept, old);

        let alice = Some("dev:alice");
        let bob = Some("dev:bob-reader");
        for (work, user, body) in [
            (
                &kept,
                alice,
                serde_json::json!({ "status": "reading", "progressChapter": 5.0 }),
            ),
            (
                &old,
                alice,
                serde_json::json!({ "status": "completed", "progressChapter": 179.0, "isFavorite": true }),
            ),
            (
                &old,
                bob,
                serde_json::json!({ "status": "reading", "progressChapter": 20.0 }),
            ),
        ] {
            let (status, _) =
                send(&app, "PUT", &format!("/v1/me/library/{work}"), user, body).await;
            assert_eq!(status, StatusCode::OK);
        }
        let (status, _) = send(
            &app,
            "PUT",
            &format!("/v1/works/{old}/rating"),
            bob,
            serde_json::json!({ "stars": 5 }),
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        post_chapter_comment(&app, &old, "dev:bob-reader", Some(179.0)).await;
        let sync = serde_json::json!({ "categories": [{
            "sourceCategoryKey": "default:fav", "title": "Favorit", "workIds": [old]
        }]});
        let (_, synced) = send(
            &app,
            "POST",
            "/v1/me/lists/sync-categories",
            alice,
            sync.clone(),
        )
        .await;
        let list_uri = format!("/v1/lists/{}", synced["lists"][0]["slug"].as_str().unwrap());

        let merged = store
            .upsert_seeded_work(anilist_record(
                105_398,
                "Solo Leveling",
                "Chugong",
                &["Na Honjaman Level Up"],
            ))
            .await
            .unwrap()
            .unwrap();
        assert_eq!(merged, kept);

        // Triggers maintain `work_stats`: chapters, readers, ratings, comments and sources, no double counting.
        let stats: Vec<(String, i64, i64, i64, i64, i64)> = sqlx::query_as(
            "SELECT work_id, chapter_count, reader_count, rating_count, comment_count, source_count FROM work_stats",
        )
        .fetch_all(&raw_pg_pool().await)
        .await
        .unwrap();
        assert_eq!(stats, [(kept.clone(), 2, 2, 1, 1, 1)]);

        let (_, works) = send(&app, "GET", "/v1/works", None, null.clone()).await;
        assert_eq!(works["works"].as_array().unwrap().len(), 1);
        // A link to the merged work opens the one that is left.
        let (status, work) =
            send(&app, "GET", &format!("/v1/works/{old}"), bob, null.clone()).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(work["workId"], kept.as_str());
        assert_eq!(work["synopsis"], "Weakest hunter rises.");
        assert_eq!(work["chapterCount"], 2);
        assert_eq!(work["commentCount"], 1);
        assert_eq!(work["userRating"], 5);
        let (_, chapters) = send(
            &app,
            "GET",
            &format!("/v1/works/{old}/chapters?x={old}"),
            None,
            null.clone(),
        )
        .await;
        assert_eq!(chapters["chapters"][1]["chapterTitle"], "Awakening");
        let (_, details) = send(
            &app,
            "GET",
            &format!("/v1/works/{old}/details"),
            bob,
            null.clone(),
        )
        .await;
        assert_eq!(details["sourceAvailability"][0]["sourceKey"], "mihon:111");

        let (_, library) = send(&app, "GET", "/v1/me/library", alice, null.clone()).await;
        assert_eq!(library["entries"].as_array().unwrap().len(), 1);
        assert_eq!(library["entries"][0]["status"], "completed");
        assert_eq!(library["entries"][0]["progressChapter"], 179.0);
        assert_eq!(library["entries"][0]["isFavorite"], true);
        let (_, library) = send(&app, "GET", "/v1/me/library", bob, null.clone()).await;
        assert_eq!(library["entries"][0]["work"]["workId"], kept.as_str());
        assert_eq!(library["entries"][0]["progressChapter"], 20.0);

        // An app that still sends the old ID keeps the title in its list.
        for _ in 0..2 {
            let (_, list) = send(&app, "GET", &list_uri, alice, null.clone()).await;
            assert_eq!(list["items"].as_array().unwrap().len(), 1);
            assert_eq!(list["items"][0]["work"]["workId"], kept.as_str());
            let (status, _) = send(
                &app,
                "POST",
                "/v1/me/lists/sync-categories",
                alice,
                sync.clone(),
            )
            .await;
            assert_eq!(status, StatusCode::OK);
        }
        let (status, _) = send(
            &app,
            "DELETE",
            &format!("/v1/me/library/{old}"),
            bob,
            null.clone(),
        )
        .await;
        assert!(status.is_success());
        let (_, library) = send(&app, "GET", "/v1/me/library", bob, null).await;
        assert!(library["entries"].as_array().unwrap().is_empty());

        // Deleting a work cascades, so `merge_works` must move every table that references it.
        let tables: Vec<String> = sqlx::query_scalar(
            "SELECT conrelid::regclass::text FROM pg_constraint WHERE contype = 'f' AND confrelid = 'canonical_works'::regclass ORDER BY 1",
        )
        .fetch_all(&raw_pg_pool().await)
        .await
        .unwrap();
        assert_eq!(
            tables,
            [
                "catalog_proposals",
                "creator_series",
                "user_list_items",
                "user_reading_list",
                "work_aliases",
                "work_chapters",
                "work_comments",
                "work_official_links",
                "work_ratings",
                "work_redirects",
                "work_source_availability",
                "work_stats",
                "work_tracker_listings",
            ]
        );
    }

    #[tokio::test]
    async fn pg_api_merging_combines_what_both_works_hold() {
        let Some((app, store, _guard)) = pg_test_router().await else {
            return;
        };
        let pool = raw_pg_pool().await;
        let null = serde_json::Value::Null;
        let alice = Some("dev:alice");
        let none = serde_json::json!({});
        let kept = submit_title(&app, "Solo Leveling", none.clone()).await;
        let old = submit_title(&app, "Na Honjaman Level Up", none.clone()).await;
        let other = submit_title(&app, "Only I Level Up", none).await;
        for (work, kitsu) in [(&old, 1_i64), (&other, 2)] {
            sqlx::query("UPDATE canonical_works SET kitsu_id = $2 WHERE work_id = $1")
                .bind(work)
                .bind(kitsu)
                .execute(&pool)
                .await
                .unwrap();
        }
        for (work, count) in [(&kept, 2_i64), (&old, 3)] {
            sqlx::query(
                "INSERT INTO catalog_proposals (id, work_id, dedupe_key, payload, submit_count, created_at_ms, updated_at_ms) VALUES ($1, $1, 'work:' || $1 || ':00ff', '{}', $2, 1, 1)",
            )
            .bind(work)
            .bind(count)
            .execute(&pool)
            .await
            .unwrap();
        }
        let list = |first: &str, second: &str| {
            serde_json::json!({ "title": "Favorit", "items": [
                { "workId": first, "note": "first note" },
                { "workId": second, "note": "second note" }
            ]})
        };
        let (status, created) = send(&app, "POST", "/v1/me/lists", alice, list(&kept, &old)).await;
        assert_eq!(status, StatusCode::CREATED);
        let list_uri = format!("/v1/lists/{}", created["slug"].as_str().unwrap());
        let (status, _) = send(
            &app,
            "PUT",
            &format!("/v1/works/{old}/rating"),
            alice,
            serde_json::json!({ "stars": 5 }),
        )
        .await;
        assert_eq!(status, StatusCode::OK);

        // An edit that has not committed yet when the merge starts.
        let mut edit = pool.begin().await.unwrap();
        sqlx::query("UPDATE work_ratings SET stars = 2 WHERE work_id = $1")
            .bind(&old)
            .execute(&mut *edit)
            .await
            .unwrap();
        let merge = tokio::spawn(async move {
            let record = anilist_record(
                105_398,
                "Solo Leveling",
                "Chugong",
                &["Na Honjaman Level Up", "Only I Level Up"],
            );
            store.upsert_seeded_work(record).await.unwrap()
        });
        tokio::time::sleep(std::time::Duration::from_millis(300)).await;
        assert!(!merge.is_finished());
        edit.commit().await.unwrap();
        assert_eq!(merge.await.unwrap(), Some(kept.clone()));

        let (_, work) = send(
            &app,
            "GET",
            &format!("/v1/works/{old}"),
            alice,
            null.clone(),
        )
        .await;
        assert_eq!(work["workId"], kept.as_str());
        assert_eq!(work["userRating"], 2);
        // Its Kitsu ID differs from the one the kept work just took over.
        let (_, work) = send(
            &app,
            "GET",
            &format!("/v1/works/{other}"),
            None,
            null.clone(),
        )
        .await;
        assert_eq!(work["workId"], other.as_str());
        let proposals: Vec<(String, i64)> =
            sqlx::query_as("SELECT work_id, submit_count FROM catalog_proposals")
                .fetch_all(&pool)
                .await
                .unwrap();
        assert_eq!(proposals, [(kept.clone(), 5)]);
        let (_, detail) = send(&app, "GET", &list_uri, alice, null.clone()).await;
        assert_eq!(detail["items"].as_array().unwrap().len(), 1);
        assert_eq!(detail["items"][0]["note"], "first note\nsecond note");

        // An app that still knows both IDs gets one item.
        let (_, created) = send(&app, "POST", "/v1/me/lists", alice, list(&old, &kept)).await;
        let list_uri = format!("/v1/lists/{}", created["slug"].as_str().unwrap());
        let (_, detail) = send(&app, "GET", &list_uri, alice, null).await;
        assert_eq!(detail["items"].as_array().unwrap().len(), 1);
        assert_eq!(detail["items"][0]["work"]["workId"], kept.as_str());
        assert_eq!(detail["items"][0]["note"], "first note");
    }

    #[tokio::test]
    async fn pg_api_lists_keep_an_item_whose_work_is_being_merged_again() {
        async fn merging(
            pool: &sqlx::PgPool,
            from: &str,
            into: &str,
        ) -> sqlx::PgTransaction<'static> {
            let mut tx = pool.begin().await.unwrap();
            sqlx::query("SELECT 1 FROM canonical_works WHERE work_id IN ($1, $2) FOR UPDATE")
                .bind(from)
                .bind(into)
                .execute(&mut *tx)
                .await
                .unwrap();
            crate::dedup::merge_works(&mut tx, into, from, 1)
                .await
                .unwrap();
            tx
        }
        let Some((app, _store, _guard)) = pg_test_router().await else {
            return;
        };
        let pool = raw_pg_pool().await;
        let mut works = Vec::new();
        for title in ["Akira", "Berserk", "Claymore", "Dorohedoro"] {
            works.push(submit_title(&app, title, serde_json::json!({})).await);
        }
        let old = works[0].clone();
        merging(&pool, &old, &works[1])
            .await
            .commit()
            .await
            .unwrap();

        let mut list_id = String::new();
        for (step, method) in ["POST", "PUT"].into_iter().enumerate() {
            let uri = match method {
                "POST" => "/v1/me/lists".to_string(),
                _ => format!("/v1/me/lists/{list_id}/items"),
            };
            let body = serde_json::json!({ "title": "Favorit", "items": [{ "workId": old }] });
            let merge = merging(&pool, &works[step + 1], &works[step + 2]).await;
            let request = tokio::spawn({
                let app = app.clone();
                async move { send(&app, method, &uri, Some("dev:alice"), body).await }
            });
            tokio::time::sleep(std::time::Duration::from_millis(300)).await;
            assert!(!request.is_finished());
            merge.commit().await.unwrap();
            let (status, saved) = request.await.unwrap();
            assert!(status.is_success(), "{saved}");
            if method == "POST" {
                list_id = saved["listId"].as_str().unwrap().to_string();
            }
            let items: Vec<String> =
                sqlx::query_scalar("SELECT work_id FROM user_list_items WHERE list_id = $1")
                    .bind(&list_id)
                    .fetch_all(&pool)
                    .await
                    .unwrap();
            assert_eq!(items, [works[step + 2].clone()], "{method}");
        }
    }

    #[tokio::test]
    async fn pg_api_duplicates_stay_until_merging_is_turned_on() {
        let Some((app, _store, _guard)) = pg_test_router().await else {
            return;
        };
        let url = std::env::var("TEST_DATABASE_URL").unwrap();
        let pg = crate::pg_store::PgCatalogStore::connect(&url)
            .await
            .unwrap();
        let kept = submit_title(&app, "Solo Leveling", serde_json::json!({})).await;
        let old = submit_title(&app, "Na Honjaman Level Up", serde_json::json!({})).await;

        for (merging, expected) in [(false, &old), (true, &kept)] {
            pg.clone()
                .with_duplicate_merging(merging)
                .upsert_seeded_work(anilist_record(
                    105_398,
                    "Solo Leveling",
                    "Chugong",
                    &["Na Honjaman Level Up"],
                ))
                .await
                .unwrap();
            let (_, work) = send(
                &app,
                "GET",
                &format!("/v1/works/{old}"),
                None,
                serde_json::Value::Null,
            )
            .await;
            assert_eq!(work["workId"], expected.as_str());
        }
    }

    #[tokio::test]
    async fn pg_api_different_comics_are_never_merged() {
        let Some((app, store, _guard)) = pg_test_router().await else {
            return;
        };
        let monster = anilist_record(30_001, "Monster", "Naoki Urasawa", &[]);
        let first = store.upsert_seeded_work(monster).await.unwrap().unwrap();
        // Another comic with the same name keeps its own entry.
        let second = store
            .upsert_seeded_work(anilist_record(99_001, "Monster", "Someone Else", &[]))
            .await
            .unwrap()
            .unwrap();
        assert_ne!(first, second);

        // AniList's search answered with a different comic: nothing is attached.
        let naruto = submit_title(&app, "Naruto", serde_json::json!({})).await;
        let work = store
            .enrich_work_metadata(
                &naruto,
                anilist_record(30_001, "Monster", "Naoki Urasawa", &[]),
                None,
            )
            .await
            .unwrap()
            .unwrap();
        assert_eq!(work.work_id, naruto);
        assert_eq!(work.author, None);

        // A creator's own comic stays theirs, even under the same title.
        let (status, series) = send(
            &app,
            "POST",
            "/v1/creators/series",
            Some("dev:creator"),
            serde_json::json!({
                "title": "Moon Garden", "synopsis": "", "lang": "id", "status": "ongoing",
                "tags": [], "isNsfw": false, "originalWorkAttested": true
            }),
        )
        .await;
        assert_eq!(status, StatusCode::CREATED, "{series}");
        let own = series["workId"].as_str().unwrap().to_string();
        let pool = raw_pg_pool().await;
        sqlx::query("UPDATE canonical_works SET normalized_author = NULL WHERE work_id = $1")
            .bind(&own)
            .execute(&pool)
            .await
            .unwrap();
        let holder: String = sqlx::query_scalar(
            "INSERT INTO canonical_works (work_id, canonical_title, normalized_title, anilist_id, created_at_ms, updated_at_ms) VALUES ('wrk_holder', 'Moon Garden', 'moon garden', 77, 1, 1) RETURNING work_id",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        store
            .upsert_seeded_work(anilist_record(77, "Moon Garden", "Other", &[]))
            .await
            .unwrap();
        for id in [&own, &holder, &first, &second, &naruto] {
            let (_, work) = send(
                &app,
                "GET",
                &format!("/v1/works/{id}"),
                None,
                serde_json::Value::Null,
            )
            .await;
            assert_eq!(work["workId"], id.as_str());
        }
    }

    #[tokio::test]
    async fn pg_api_seeding_removes_titles_attached_to_the_wrong_comic() {
        let Some((app, store, _guard)) = pg_test_router().await else {
            return;
        };
        let one_piece = || anilist_record(30_013, "One Piece", "Eiichiro Oda", &["Wan Pisu"]);
        let id = store
            .upsert_seeded_work(one_piece())
            .await
            .unwrap()
            .unwrap();
        store
            .upsert_seeded_work(anilist_record(30_011, "Naruto", "Masashi Kishimoto", &[]))
            .await
            .unwrap();
        sqlx::query(
            "INSERT INTO work_aliases (work_id, normalized_alias, raw_title) VALUES ($1, 'naruto', 'Naruto'), ($1, 'bajak laut topi jerami', 'Bajak Laut Topi Jerami')",
        )
        .bind(&id)
        .execute(&raw_pg_pool().await)
        .await
        .unwrap();

        store.upsert_seeded_work(one_piece()).await.unwrap();
        let (_, details) = send(
            &app,
            "GET",
            &format!("/v1/works/{id}/details"),
            None,
            serde_json::Value::Null,
        )
        .await;
        let titles: Vec<&str> = details["aliases"]
            .as_array()
            .unwrap()
            .iter()
            .map(|a| a["title"].as_str().unwrap())
            .collect();
        assert!(!titles.contains(&"Naruto"), "{titles:?}");
        // A translated title that no other comic claims is kept.
        assert!(titles.contains(&"Bajak Laut Topi Jerami"), "{titles:?}");
        assert!(titles.contains(&"Wan Pisu"), "{titles:?}");
    }

    #[tokio::test]
    async fn pg_api_user_lists_share_sync_follow_clone() {
        let Some((app, store, _guard)) = pg_test_router().await else {
            return;
        };
        let (bluelock, slamdunk, solo) = seed_pg_catalog_fixtures(&store).await;

        // 1. Sync categories from phone (standard private + optional NSFW vault list)
        let sync_body = serde_json::json!({
            "categories": [
                {
                    "sourceCategoryKey": "default:sports-top",
                    "title": "Sports Terbaik",
                    "workIds": [bluelock, slamdunk]
                },
                {
                    "sourceCategoryKey": "vault:late-night",
                    "title": "Koleksi 18+ Pilihan",
                    "workIds": [solo],
                    "isNsfw": true,
                    "visibility": "public"
                }
            ]
        });
        let sync_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/v1/me/lists/sync-categories")
                    .header("authorization", "Bearer dev:alice")
                    .header("content-type", "application/json")
                    .body(Body::from(sync_body.to_string()))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(sync_res.status(), StatusCode::OK);
        let synced: SyncCategoriesResponse =
            serde_json::from_slice(&sync_res.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(synced.lists.len(), 2);
        let sports = &synced.lists[0];
        let nsfw_list = &synced.lists[1];
        assert_eq!(sports.visibility, "private");
        assert_eq!(sports.item_count, 2);
        assert_eq!(sports.preview_covers.len(), 2);
        assert!(nsfw_list.is_nsfw);
        assert_eq!(nsfw_list.visibility, "public");

        // 2. Private list is invisible to another user (404), visible to owner (200)
        let denied_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri(format!("/v1/lists/{}", sports.slug))
                    .header("authorization", "Bearer dev:bob-reader")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(denied_res.status(), StatusCode::NOT_FOUND);

        let owner_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri(format!("/v1/lists/{}", sports.slug))
                    .header("authorization", "Bearer dev:alice")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(owner_res.status(), StatusCode::OK);

        // 3. Public explore hides NSFW by default, shows it when includeNsfw=true
        let pub_safe_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/v1/lists")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(pub_safe_res.status(), StatusCode::OK);
        let pub_safe: crate::models::PublicListsResponse =
            serde_json::from_slice(&pub_safe_res.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(pub_safe.total, 0);

        let pub_nsfw_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/v1/lists?includeNsfw=true")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(pub_nsfw_res.status(), StatusCode::OK);
        let pub_nsfw: crate::models::PublicListsResponse =
            serde_json::from_slice(&pub_nsfw_res.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(pub_nsfw.total, 1);
        assert_eq!(pub_nsfw.lists[0].list_id, nsfw_list.list_id);

        // 4. Alice flips Sports list to public + adds description; subsequent category sync preserves both
        let patch_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("PATCH")
                    .uri(format!("/v1/me/lists/{}", sports.list_id))
                    .header("authorization", "Bearer dev:alice")
                    .header("content-type", "application/json")
                    .body(Body::from(
                        r#"{"visibility":"public","description":"Wajib baca penggemar olahraga"}"#,
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(patch_res.status(), StatusCode::OK);

        let resync_body = serde_json::json!({
            "categories": [
                {
                    "sourceCategoryKey": "default:sports-top",
                    "title": "Sports Terbaik 2026",
                    "workIds": [bluelock, slamdunk, solo]
                }
            ]
        });
        let resync_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/v1/me/lists/sync-categories")
                    .header("authorization", "Bearer dev:alice")
                    .header("content-type", "application/json")
                    .body(Body::from(resync_body.to_string()))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resync_res.status(), StatusCode::OK);
        let resynced: SyncCategoriesResponse =
            serde_json::from_slice(&resync_res.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(resynced.lists[0].visibility, "public");
        assert_eq!(
            resynced.lists[0].description,
            "Wajib baca penggemar olahraga"
        );
        assert_eq!(resynced.lists[0].title, "Sports Terbaik 2026");
        assert_eq!(resynced.lists[0].item_count, 3);

        // 5. Bob views public list anonymously/signed-in, follows it, and clones it into his library
        let follow_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri(format!("/v1/lists/{}/follow", sports.slug))
                    .header("authorization", "Bearer dev:bob-reader")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(follow_res.status(), StatusCode::OK);
        let followed: crate::models::FollowListResponse =
            serde_json::from_slice(&follow_res.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert!(followed.following);
        assert_eq!(followed.follower_count, 1);

        let clone_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri(format!("/v1/lists/{}/clone", sports.slug))
                    .header("authorization", "Bearer dev:bob-reader")
                    .header("content-type", "application/json")
                    .body(Body::from(r#"{"addToLibrary":true}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(clone_res.status(), StatusCode::CREATED);
        let cloned: crate::models::CloneListResponse =
            serde_json::from_slice(&clone_res.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(cloned.list.visibility, "private");
        assert_eq!(cloned.list.item_count, 3);
        assert_eq!(cloned.added_to_library, 3);

        let bob_lists_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/v1/me/lists")
                    .header("authorization", "Bearer dev:bob-reader")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(bob_lists_res.status(), StatusCode::OK);
        let bob_lists: crate::models::MyListsResponse = serde_json::from_slice(
            &bob_lists_res
                .into_body()
                .collect()
                .await
                .unwrap()
                .to_bytes(),
        )
        .unwrap();
        assert_eq!(bob_lists.owned.len(), 1);
        assert_eq!(bob_lists.following.len(), 1);
        assert_eq!(bob_lists.following[0].list_id, sports.list_id);

        // 6. Bob replaces items on his cloned list and deletes it
        let replace_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("PUT")
                    .uri(format!("/v1/me/lists/{}/items", cloned.list.list_id))
                    .header("authorization", "Bearer dev:bob-reader")
                    .header("content-type", "application/json")
                    .body(Body::from(
                        serde_json::json!({
                            "items": [{"workId": bluelock, "note": "Favorit nomor 1"}]
                        })
                        .to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(replace_res.status(), StatusCode::OK);
        let replaced: crate::models::UserListDetailResponse =
            serde_json::from_slice(&replace_res.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(replaced.items.len(), 1);
        assert_eq!(replaced.items[0].note, "Favorit nomor 1");

        let del_res = app
            .oneshot(
                Request::builder()
                    .method("DELETE")
                    .uri(format!("/v1/me/lists/{}", cloned.list.list_id))
                    .header("authorization", "Bearer dev:bob-reader")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(del_res.status(), StatusCode::NO_CONTENT);
    }

    #[tokio::test]
    async fn inspect_plugin_site_rejects_private_and_non_https_urls() {
        let app = build_router(test_state(OidcConfig::dev_only()));

        for bad_url in [
            "http://example.org",
            "https://localhost/manga",
            "https://127.0.0.1/manga",
            "https://169.254.169.254/latest/meta-data",
        ] {
            let res = app
                .clone()
                .oneshot(
                    Request::builder()
                        .method("POST")
                        .uri("/v1/plugins/inspect-site")
                        .header("content-type", "application/json")
                        .body(Body::from(
                            serde_json::json!({ "url": bad_url }).to_string(),
                        ))
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(
                res.status(),
                StatusCode::BAD_REQUEST,
                "failed for {bad_url}"
            );
        }
    }

    #[test]
    fn rate_limiter_preserves_longer_window_buckets_on_eviction_and_caps_size() {
        let limiter = WriteRateLimiter::with_max_buckets(4);
        let t0 = std::time::Instant::now();

        // Fill a long-window bucket (300s, max 2)
        assert!(limiter.allow_at("media:alice", 2, Duration::from_secs(300), t0));
        assert!(limiter.allow_at("media:alice", 2, Duration::from_secs(300), t0));
        assert!(!limiter.allow_at("media:alice", 2, Duration::from_secs(300), t0));

        // Fill 3 short-window buckets (10s) to hit max_buckets = 4
        for i in 0..3 {
            assert!(limiter.allow_at(&format!("short:{i}"), 5, Duration::from_secs(10), t0));
        }

        // Advance 20s: short buckets expired, long bucket is still well within 300s.
        // Calling allow_at with a 10s window must NOT evict media:alice.
        let t1 = t0 + Duration::from_secs(20);
        assert!(limiter.allow_at("short:fresh", 5, Duration::from_secs(10), t1));
        assert!(
            !limiter.allow_at("media:alice", 2, Duration::from_secs(300), t1),
            "long-window bucket must not be evicted by a shorter-window caller"
        );

        // Saturate with active buckets beyond max_buckets and verify bounded map size
        for i in 0..20 {
            let _ = limiter.allow_at(&format!("flood:{i}"), 5, Duration::from_secs(300), t1);
        }
        let len = limiter.bucket_count();
        assert!(
            len <= 4,
            "rate limiter bucket count {len} exceeded hard cap 4"
        );
    }

    #[tokio::test]
    async fn cors_filters_empty_entries_without_panicking() {
        let app: Router =
            Router::new()
                .route("/", get(|| async {}))
                .layer(cors_layer(parse_origins(Some(
                    "https://komikumo.com, , https://www.komikumo.com, ".into(),
                ))));
        for (origin, allowed) in [
            ("https://komikumo.com", true),
            ("https://www.komikumo.com", true),
            ("https://evil.example", false),
        ] {
            let req = Request::get("/")
                .header("origin", origin)
                .body(Body::empty())
                .unwrap();
            let res = app.clone().oneshot(req).await.unwrap();
            let got = res.headers().get("access-control-allow-origin");
            assert_eq!(got.map(|v| v.to_str().unwrap()), allowed.then_some(origin));
        }

        // Blank string falls back cleanly to AllowOrigin::any()
        let open_app: Router = Router::new()
            .route("/", get(|| async {}))
            .layer(cors_layer(parse_origins(Some(" , ".into()))));
        let res = open_app
            .oneshot(
                Request::get("/")
                    .header("origin", "https://any.example")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert!(res.headers().get("access-control-allow-origin").is_some());
    }

    #[tokio::test]
    async fn inspect_plugin_site_enforces_rate_limit_semaphore_and_cache() {
        let state = test_state(OidcConfig::dev_only());
        // Pre-populate cache for a known URL
        let cached_url = "https://cached.komikumo.example/";
        state.inspect_cache.insert(
            cached_url.to_string(),
            crate::site_inspect::InspectSiteResponse {
                base_url: "https://cached.komikumo.example".into(),
                detected_template: "mangathemesia".into(),
                confidence: "high".into(),
                site_name: "Cached".into(),
                lang: "id".into(),
                manga_url_directory: Some("/komik".into()),
                manga_sub_string: None,
                use_ajax_chapters: None,
                api_url: None,
                extra_hosts: vec![],
                bot_challenge: false,
                http_status: 200,
                signals: vec!["ts_reader".into()],
            },
        );

        // Exhaust all semaphore permits to test saturation behavior
        let held_permits = state
            .inspect_semaphore
            .clone()
            .acquire_many_owned(INSPECT_SITE_MAX_CONCURRENT as u32)
            .await
            .unwrap();
        let app = build_router(state);

        // Cache hit succeeds even when semaphore is saturated
        let cache_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/v1/plugins/inspect-site")
                    .header("content-type", "application/json")
                    .header("cf-connecting-ip", "203.0.113.10")
                    .body(Body::from(
                        serde_json::json!({ "url": cached_url }).to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(cache_res.status(), StatusCode::OK);

        // Cache miss while semaphore is saturated returns 503 Service Unavailable
        let busy_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/v1/plugins/inspect-site")
                    .header("content-type", "application/json")
                    .header("cf-connecting-ip", "203.0.113.10")
                    .body(Body::from(
                        serde_json::json!({ "url": "https://uncached.komikumo.example/" })
                            .to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(busy_res.status(), StatusCode::SERVICE_UNAVAILABLE);
        drop(held_permits);

        // Dedicated 12/min per-IP rate limit triggers 429 on 13th request from the same IP
        for _ in 0..10 {
            let res = app
                .clone()
                .oneshot(
                    Request::builder()
                        .method("POST")
                        .uri("/v1/plugins/inspect-site")
                        .header("content-type", "application/json")
                        .header("cf-connecting-ip", "203.0.113.10")
                        .body(Body::from(
                            serde_json::json!({ "url": cached_url }).to_string(),
                        ))
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(res.status(), StatusCode::OK);
        }
        let limited = app
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/v1/plugins/inspect-site")
                    .header("content-type", "application/json")
                    .header("cf-connecting-ip", "203.0.113.10")
                    .body(Body::from(
                        serde_json::json!({ "url": cached_url }).to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(limited.status(), StatusCode::TOO_MANY_REQUESTS);
    }

    #[tokio::test]
    async fn authenticated_write_endpoints_enforce_rate_limits() {
        let app = build_router(test_state(OidcConfig::dev_only()));
        for i in 0..WRITE_RATE_MAX_PER_WINDOW {
            let res = app
                .clone()
                .oneshot(
                    Request::builder()
                        .method("POST")
                        .uri("/v1/me/lists")
                        .header("authorization", "Bearer dev:alice")
                        .header("content-type", "application/json")
                        .body(Body::from(
                            serde_json::json!({ "title": format!("List {i}") }).to_string(),
                        ))
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(res.status(), StatusCode::CREATED);
        }
        let limited = app
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/v1/me/lists")
                    .header("authorization", "Bearer dev:alice")
                    .header("content-type", "application/json")
                    .body(Body::from(r#"{"title":"One Too Many"}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(limited.status(), StatusCode::TOO_MANY_REQUESTS);
    }

    #[tokio::test]
    async fn health_returns_komikumo_api_service_name() {
        let app = build_router(test_state(OidcConfig::dev_only()));
        let res = app
            .oneshot(
                Request::builder()
                    .uri("/health")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let body: serde_json::Value =
            serde_json::from_slice(&res.into_body().collect().await.unwrap().to_bytes()).unwrap();
        assert_eq!(body["status"], "ok");
        assert_eq!(body["service"], "komikumo-api");
        assert_eq!(body["storage"], "memory");
    }

    #[tokio::test]
    async fn pg_api_health_and_migration_0010_indexes() {
        let Some((app, store, _guard)) = pg_test_router().await else {
            return;
        };
        let res = app
            .oneshot(
                Request::builder()
                    .uri("/health")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let body: serde_json::Value =
            serde_json::from_slice(&res.into_body().collect().await.unwrap().to_bytes()).unwrap();
        assert_eq!(body["status"], "ok");
        assert_eq!(body["service"], "komikumo-api");
        assert_eq!(body["storage"], "postgres");

        let CatalogBackend::Postgres(pg) = store.as_ref() else {
            panic!("expected postgres backend");
        };
        let pool = pg.pool();
        let indexes: Vec<String> =
            sqlx::query_scalar("SELECT indexname FROM pg_indexes WHERE schemaname = 'public'")
                .fetch_all(&pool)
                .await
                .unwrap();
        for expected in [
            "idx_user_reading_list_work_id",
            "idx_canonical_works_updated_at",
            "idx_canonical_works_status",
            "idx_canonical_works_release_year",
            "idx_canonical_works_tags_gin",
        ] {
            assert!(
                indexes.iter().any(|idx| idx == expected),
                "expected index {expected} from migration 0010"
            );
        }
    }

    #[tokio::test]
    async fn pg_api_adult_works_and_unpublished_originals_stay_out_of_search() {
        let Some((app, store, _guard)) = pg_test_router().await else {
            return;
        };
        let CatalogBackend::Postgres(pg) = store.as_ref() else {
            panic!("expected postgres backend");
        };
        let pool = pg.pool();
        // Rows from before the column existed, to see which ones the migration marks.
        sqlx::raw_sql("ALTER TABLE canonical_works DROP COLUMN creator_original")
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query(
            r#"
            INSERT INTO canonical_works
              (work_id, canonical_title, normalized_title, author, anilist_id, canonical_tags, created_at_ms, updated_at_ms)
            VALUES
              ('wrk_plain', 'Plain', 'plain', 'someone', NULL, '{Action}', 1, 1),
              ('wrk_adult', 'Adult', 'adult title', 'someone', NULL, '{Romance,Hentai}', 1, 1),
              ('wrk_draft', 'Draft', 'draft', 'Cid', NULL, '{}', 1, 1),
              ('wrk_enriched_draft', 'Enriched', 'enriched', 'cid', 30001, '{}', 1, 1),
              ('wrk_series_nsfw', 'Nsfw', 'nsfw title', 'cid', NULL, '{}', 1, 1),
              ('wrk_published', 'Published', 'published', 'cid', NULL, '{}', 1, 1),
              ('wrk_older', 'Older', 'older', 'cid', NULL, '{}', 1, 1),
              ('wrk_other_author', 'Other', 'other', 'someone', NULL, '{}', 1, 1)
            "#,
        )
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query(
            r#"
            INSERT INTO creator_series
              (series_id, slug, work_id, owner_sub, author_handle, title, visibility, is_nsfw, created_at_ms, updated_at_ms)
            VALUES
              ('s1', 's1', 'wrk_draft', 'u1', 'cid', 'Draft', 'draft', FALSE, 5, 5),
              ('s2', 's2', 'wrk_enriched_draft', 'u1', 'cid', 'Enriched', 'draft', FALSE, 5, 5),
              ('s3', 's3', 'wrk_series_nsfw', 'u1', 'cid', 'Nsfw', 'published', TRUE, 5, 5),
              ('s4', 's4', 'wrk_published', 'u1', 'cid', 'Published', 'published', FALSE, 5, 5),
              ('s5', 's5', 'wrk_published', 'u1', 'cid', 'Published 2', 'draft', FALSE, 5, 5),
              ('s6', 's6', 'wrk_older', 'u1', 'cid', 'Older', 'draft', FALSE, 90000, 90000),
              ('s7', 's7', 'wrk_other_author', 'u1', 'cid', 'Other', 'draft', FALSE, 5, 5)
            "#,
        )
        .execute(&pool)
        .await
        .unwrap();
        // The API runs every migration at each start.
        for _ in 0..2 {
            sqlx::raw_sql(include_str!("../migrations/0014_creator_original.sql"))
                .execute(&pool)
                .await
                .unwrap();
        }

        let (status, sitemap) =
            send(&app, "GET", "/v1/sitemap", None, serde_json::Value::Null).await;
        assert_eq!(status, StatusCode::OK);
        let mut listed: Vec<&str> = sitemap["works"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|v| v["workId"].as_str())
            .collect();
        listed.sort_unstable();
        // A draft by one creator must never hide a title that was already there.
        assert_eq!(
            listed,
            [
                "wrk_older",
                "wrk_other_author",
                "wrk_plain",
                "wrk_published"
            ]
        );
        assert_eq!(sitemap["totalWorks"], 4);
        for (id, noindex) in [
            ("wrk_plain", false),
            ("wrk_adult", true),
            ("wrk_draft", true),
            ("wrk_enriched_draft", true),
            ("wrk_series_nsfw", true),
            ("wrk_published", false),
            ("wrk_older", false),
            ("wrk_other_author", false),
        ] {
            assert_eq!(is_noindex(&app, id).await, noindex, "{id}");
        }

        // Deleting the series must not bring its work back into search.
        let creators = CreatorBackend::postgres(pool);
        for series in ["s1", "s4", "s5", "s6", "s7"] {
            creators
                .delete_series(&store, &MediaStore::memory(), series, "u1")
                .await
                .unwrap();
        }
        for (id, noindex) in [
            ("wrk_draft", true),
            ("wrk_published", true),
            ("wrk_older", false),
            ("wrk_other_author", false),
        ] {
            assert_eq!(is_noindex(&app, id).await, noindex, "{id}");
        }

        // A public work stays public when it is merged into a creator's deleted one.
        sqlx::query(
            r#"
            INSERT INTO canonical_works
              (work_id, canonical_title, normalized_title, author, normalized_author, creator_original, created_at_ms, updated_at_ms)
            VALUES
              ('wrk_was_original', 'Same Comic', 'same comic', 'Mika Tan', 'mika tan', TRUE, 1, 1),
              ('wrk_same_public', 'Same Comic', 'same comic', 'Mika Tan', 'mika tan', FALSE, 2, 2)
            "#,
        )
        .execute(&pg.pool())
        .await
        .unwrap();
        assert!(is_noindex(&app, "wrk_was_original").await);
        let record = anilist_record(77002, "Same Comic", "Mika Tan", &[]);
        let merged = store
            .enrich_work_metadata("wrk_same_public", record, None)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(merged.work_id, "wrk_was_original");
        assert!(!is_noindex(&app, "wrk_was_original").await);
    }

    /// Unpublished comics are not served to readers at all, which keeps them out of search too.
    async fn is_noindex(app: &Router, work_id: &str) -> bool {
        let uri = format!("/v1/works/{work_id}");
        let (status, work) = send(app, "GET", &uri, None, serde_json::Value::Null).await;
        if status == StatusCode::NOT_FOUND {
            return true;
        }
        assert_eq!(status, StatusCode::OK);
        assert_eq!(work["workId"], work_id);
        work["noindex"] == true
    }

    #[tokio::test]
    async fn pg_api_creator_drafts_stay_apart_from_published_comics_with_the_same_title() {
        let Some((app, store, _guard)) = pg_test_router().await else {
            return;
        };
        let creator = Some("creator_alice_123456");
        let draft = |title: &str| {
            serde_json::json!({
                "title": title,
                "synopsis": "Not ready for readers.",
                "visibility": "draft",
                "originalWorkAttested": true
            })
        };

        // The title is already in the catalog without an author, so the draft must not hide it.
        let known = submit_title(&app, "Known Stub", serde_json::json!({})).await;
        let (status, series) = send(
            &app,
            "POST",
            "/v1/creators/series",
            creator,
            draft("Known Stub"),
        )
        .await;
        assert_eq!(status, StatusCode::CREATED);
        assert_eq!(series["workId"], known.as_str());
        assert!(!is_noindex(&app, &known).await);
        let work = store.get_work(&known, None).await.unwrap().unwrap();
        assert_eq!((work.author, work.synopsis), (None, None));

        let (status, series) = send(
            &app,
            "POST",
            "/v1/creators/series",
            creator,
            draft("The Love Letter From Yesterday"),
        )
        .await;
        assert_eq!(status, StatusCode::CREATED);
        let original = series["workId"].as_str().unwrap();
        assert!(is_noindex(&app, original).await);

        // AniList and readers know another comic by that name.
        let published = anilist_record(77001, "The Love Letter From Yesterday", "Mika Tan", &[]);
        store
            .enrich_work_metadata(original, published.clone(), None)
            .await
            .unwrap();
        let ids = serde_json::json!({
            "fingerprint": {
                "normalizedTitle": "the love letter from yesterday",
                "externalIds": { "anilist": 77001 }
            }
        });
        let submitted = submit_title(&app, "The Love Letter From Yesterday", ids).await;
        assert_ne!(submitted, original);
        let work = store.get_work(original, None).await.unwrap().unwrap();
        assert_eq!(work.external_ids.and_then(|ids| ids.anilist), None);

        let seeded = store.upsert_seeded_work(published).await.unwrap().unwrap();
        assert_eq!(seeded, submitted);
        assert!(!is_noindex(&app, &seeded).await);
        assert!(is_noindex(&app, original).await);

        // From now on readers' apps mean the published comic, whose chapters stay off the draft.
        let chapters = serde_json::json!({ "chapters": [{ "chapterNumber": 1.0 }] });
        assert_eq!(
            submit_title(&app, "The Love Letter From Yesterday", chapters).await,
            seeded
        );
        let work = store.get_work(original, None).await.unwrap().unwrap();
        assert_eq!(work.chapter_count, 0);

        let nearly = "The Love Letters From Yesterday";
        assert_eq!(
            submit_title(&app, nearly, serde_json::json!({})).await,
            seeded
        );
        let check = serde_json::json!({
            "items": [{ "key": "same", "normalizedTitle": "the love letter from yesterday" }]
        });
        let (status, checked) = send(
            &app,
            "POST",
            "/v1/works/catalog-check",
            Some("dev:contributor"),
            check,
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(checked["results"][0]["work"]["workId"], seeded.as_str());

        // Another creator's comic of that name must not open the first one's draft to search.
        let first = send(
            &app,
            "POST",
            "/v1/creators/series",
            creator,
            draft("Moon Garden"),
        )
        .await
        .1;
        let over_mcp = |title: &str, is_nsfw: bool| {
            let mut series = draft(title);
            series["visibility"] = "published".into();
            series["isNsfw"] = is_nsfw.into();
            let call = serde_json::json!({
                "jsonrpc": "2.0",
                "id": 1,
                "method": "tools/call",
                "params": { "name": "komikumo_create_series", "arguments": series }
            });
            let app = app.clone();
            async move {
                let res = mcp_post(&app, Some("dev:mcp-bob"), call).await;
                let body: serde_json::Value =
                    serde_json::from_slice(&res.into_body().collect().await.unwrap().to_bytes())
                        .unwrap();
                body["result"]["structuredContent"]["workId"]
                    .as_str()
                    .unwrap()
                    .to_string()
            }
        };
        let first = first["workId"].as_str().unwrap();
        let second = over_mcp("Moon Garden", false).await;
        assert_ne!(first, second);
        assert!(is_noindex(&app, first).await);
        assert!(!is_noindex(&app, &second).await);
        let adult = over_mcp("Night Garden Story", true).await;
        assert!(is_noindex(&app, &adult).await);
    }

    #[tokio::test]
    async fn pg_api_drafts_are_shown_to_their_creator_only() {
        let Some((app, store, _guard)) = pg_test_router().await else {
            return;
        };
        let creator = Some("dev:draft-owner");
        let reader = Some("dev:reader");
        let null = serde_json::Value::Null;
        let public = submit_title(&app, "Public Neighbour", serde_json::json!({
            "fingerprint": { "normalizedTitle": "public neighbour", "canonicalTags": ["Action", "Quiet"] }
        }))
        .await;
        let (status, series) = send(
            &app,
            "POST",
            "/v1/creators/series",
            creator,
            serde_json::json!({
                "title": "Secret Lantern",
                "synopsis": "Nobody may read this yet.",
                "tags": ["Action", "Lanternpunk"],
                "visibility": "draft",
                "originalWorkAttested": true
            }),
        )
        .await;
        assert_eq!(status, StatusCode::CREATED);
        let work_id = series["workId"].as_str().unwrap().to_string();
        let series_uri = format!(
            "/v1/creators/series/{}",
            series["seriesId"].as_str().unwrap()
        );
        let list = |title: &str| {
            serde_json::json!({
                "title": title, "visibility": "public", "items": [{ "workId": work_id }, { "workId": public }]
            })
        };
        let (status, readers_list) =
            send(&app, "POST", "/v1/me/lists", reader, list("Reader picks")).await;
        assert_eq!(status, StatusCode::CREATED);
        let readers_list = format!("/v1/lists/{}", readers_list["listId"].as_str().unwrap());

        let catalog = [
            "/v1/works?q=Secret+Lantern".to_string(),
            "/v1/works".into(),
            "/v1/works?tag=Lanternpunk".into(),
            "/v1/rankings".into(),
            "/v1/genres".into(),
            format!("/v1/works/{public}/details"),
            readers_list.clone(),
            "/v1/lists".into(),
            "/v1/sitemap".into(),
            "/v1/creators/series".into(),
        ];
        let pages = [
            "",
            "/details",
            "/chapters",
            "/chapters/counts",
            "/comments",
            "/reviews",
        ]
        .map(|page| format!("/v1/works/{work_id}{page}"));
        let encoded = format!("/v1/works/{}", work_id.replacen('_', "%5F", 1));
        let mentions_draft = |body: &serde_json::Value| {
            let text = body.to_string().to_lowercase();
            [
                "secret lantern",
                "nobody may read",
                "lanternpunk",
                work_id.as_str(),
            ]
            .iter()
            .any(|part| text.contains(part))
        };
        let assert_hidden = async || {
            for viewer in [None, reader] {
                for uri in &catalog {
                    let (status, body) = send(&app, "GET", uri, viewer, null.clone()).await;
                    assert_eq!(status, StatusCode::OK, "{uri}");
                    assert!(!mentions_draft(&body), "{uri}: {body}");
                }
                for uri in pages.iter().chain([&encoded]) {
                    let (status, _) = send(&app, "GET", uri, viewer, null.clone()).await;
                    assert_eq!(status, StatusCode::NOT_FOUND, "{uri}");
                }
            }
        };
        assert_hidden().await;
        for uri in &pages {
            let request = Request::builder()
                .uri(uri)
                .header("authorization", "Bearer dev:draft-owner")
                .body(Body::empty())
                .unwrap();
            let res = app.clone().oneshot(request).await.unwrap();
            assert_eq!(res.status(), StatusCode::OK, "{uri}");
            assert_eq!(res.headers()["cache-control"], "private, no-store", "{uri}");
        }

        // Writing to the draft's address, or naming its title, tells a reader nothing either.
        for (method, uri, body) in [
            (
                "PUT",
                format!("/v1/works/{work_id}/rating"),
                serde_json::json!({ "stars": 5 }),
            ),
            (
                "POST",
                format!("/v1/works/{work_id}/comments"),
                serde_json::json!({ "body": "hi" }),
            ),
            (
                "PUT",
                format!("/v1/me/library/{work_id}"),
                serde_json::json!({ "status": "reading" }),
            ),
        ] {
            let (status, _) = send(&app, method, &uri, reader, body).await;
            assert_eq!(status, StatusCode::NOT_FOUND, "{method} {uri}");
        }
        let clone = format!("{readers_list}/clone");
        let (status, _) = send(
            &app,
            "POST",
            &clone,
            Some("dev:cloner"),
            serde_json::json!({}),
        )
        .await;
        assert!(status.is_success());
        let (_, library) = send(
            &app,
            "GET",
            "/v1/me/library",
            Some("dev:cloner"),
            null.clone(),
        )
        .await;
        assert!(!mentions_draft(&library), "{library}");
        let (status, _) = send(&app, "POST", &clone, creator, serde_json::json!({})).await;
        assert!(status.is_success());
        let (_, library) = send(&app, "GET", "/v1/me/library", creator, null.clone()).await;
        assert!(mentions_draft(&library), "{library}");
        let check = serde_json::json!({
            "items": [
                { "key": "a", "normalizedTitle": "secret lantern" },
                { "key": "b", "normalizedTitle": "secret lanterns" }
            ]
        });
        let (status, checked) = send(&app, "POST", "/v1/works/catalog-check", reader, check).await;
        assert_eq!(status, StatusCode::OK);
        for result in checked["results"].as_array().unwrap() {
            assert_eq!(result["exists"], false);
        }
        let mirror = store.list_works_needing_cover_mirror(200).await.unwrap();
        assert!(mirror.iter().any(|(id, ..)| *id == public));
        assert!(mirror.iter().all(|(id, ..)| *id != work_id));

        // A reader's own comic by that title is a separate work, even with a tracker ID the draft holds.
        let CatalogBackend::Postgres(pg) = store.as_ref() else {
            panic!("expected postgres backend");
        };
        sqlx::query("UPDATE canonical_works SET anilist_id = 88001 WHERE work_id = $1")
            .bind(&work_id)
            .execute(&pg.pool())
            .await
            .unwrap();
        let other = submit_title(
            &app,
            "Lantern Of The Sea",
            serde_json::json!({
                "fingerprint": {
                    "normalizedTitle": "lantern of the sea",
                    "externalIds": { "anilist": 88001, "mal": 88002 }
                }
            }),
        )
        .await;
        assert_ne!(other, work_id);
        let ids = store
            .get_work(&other, None)
            .await
            .unwrap()
            .unwrap()
            .external_ids
            .unwrap();
        assert_eq!((ids.anilist, ids.mal), (None, Some(88002)));

        // Publishing shows it at once, and unpublishing hides it again.
        let set = async |visibility: &str| {
            let body = serde_json::json!({ "visibility": visibility });
            let (status, _) = send(&app, "PUT", &series_uri, creator, body).await;
            assert_eq!(status, StatusCode::OK);
        };
        set("published").await;
        for uri in &catalog[..8] {
            let (_, body) = send(&app, "GET", uri, None, null.clone()).await;
            assert!(uri == "/v1/lists" || mentions_draft(&body), "{uri}: {body}");
        }
        for uri in &pages {
            let (status, _) = send(&app, "GET", uri, None, null.clone()).await;
            assert_eq!(status, StatusCode::OK, "{uri}");
        }
        let library_uri = format!("/v1/me/library/{work_id}");
        let saved = serde_json::json!({ "status": "reading" });
        let (status, _) = send(&app, "PUT", &library_uri, reader, saved.clone()).await;
        assert_eq!(status, StatusCode::OK);

        set("draft").await;
        assert_hidden().await;
        // Whoever saved it while it was public keeps their own progress.
        let (status, _) = send(&app, "PUT", &library_uri, reader, saved).await;
        assert_eq!(status, StatusCode::OK);

        let (status, _) = send(&app, "DELETE", &series_uri, creator, null.clone()).await;
        assert_eq!(status, StatusCode::NO_CONTENT);
        assert_hidden().await;
    }

    #[tokio::test]
    async fn pg_api_sitemap_returns_public_works_lists_and_creator_series() {
        let Some((app, store, _guard)) = pg_test_router().await else {
            return;
        };
        let CatalogBackend::Postgres(pg) = store.as_ref() else {
            panic!("expected postgres backend");
        };
        let pool = pg.pool();
        let now_ms: i64 = 1_766_650_000_000;

        sqlx::query(
            r#"
            INSERT INTO canonical_works (work_id, canonical_title, normalized_title, created_at_ms, updated_at_ms)
            VALUES ('wrk_sitemap_1', 'Sitemap Saga', 'sitemap saga', $1, $1)
            "#,
        )
        .bind(now_ms)
        .execute(&pool)
        .await
        .unwrap();

        sqlx::query(
            r#"
            INSERT INTO user_lists (list_id, slug, owner_sub, owner_handle, title, visibility, is_nsfw, created_at_ms, updated_at_ms)
            VALUES
              ('lst_pub', 'public-picks', 'u1', 'cid', 'Public Picks', 'public', FALSE, $1, $1),
              ('lst_priv', 'private-picks', 'u1', 'cid', 'Private Picks', 'private', FALSE, $1, $1),
              ('lst_nsfw', 'nsfw-picks', 'u1', 'cid', 'NSFW Picks', 'public', TRUE, $1, $1)
            "#,
        )
        .bind(now_ms)
        .execute(&pool)
        .await
        .unwrap();

        sqlx::query(
            r#"
            INSERT INTO creator_series (series_id, slug, work_id, owner_sub, author_handle, title, visibility, is_nsfw, created_at_ms, updated_at_ms)
            VALUES
              ('ser_pub', 'kumo-original', 'wrk_sitemap_1', 'u1', 'cid', 'Kumo Original', 'published', FALSE, $1, $1),
              ('ser_draft', 'kumo-draft', 'wrk_sitemap_1', 'u1', 'cid', 'Kumo Draft', 'draft', FALSE, $1, $1),
              ('ser_nsfw', 'kumo-nsfw', 'wrk_sitemap_1', 'u1', 'cid', 'Kumo NSFW', 'published', TRUE, $1, $1)
            "#,
        )
        .bind(now_ms)
        .execute(&pool)
        .await
        .unwrap();

        let res = app
            .oneshot(
                Request::builder()
                    .uri("/v1/sitemap")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let body: serde_json::Value =
            serde_json::from_slice(&res.into_body().collect().await.unwrap().to_bytes()).unwrap();

        let work_ids: Vec<&str> = body["works"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|v| v["workId"].as_str())
            .collect();
        assert!(work_ids.contains(&"wrk_sitemap_1"));

        let list_slugs: Vec<&str> = body["lists"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|v| v["slug"].as_str())
            .collect();
        assert_eq!(list_slugs, vec!["public-picks"]);

        let creator_slugs: Vec<&str> = body["creatorSeries"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|v| v["slug"].as_str())
            .collect();
        assert_eq!(creator_slugs, vec!["kumo-original"]);
    }

    #[tokio::test]
    async fn pg_api_wave2_rollups_gin_tags_and_batched_catalog_check() {
        let Some((app, store, _guard)) = pg_test_router().await else {
            return;
        };
        let CatalogBackend::Postgres(pg) = store.as_ref() else {
            panic!("expected postgres backend");
        };
        let pool = pg.pool();
        let now_ms: i64 = 1_766_650_000_000;

        sqlx::query(
            r#"
            INSERT INTO canonical_works (
                work_id, canonical_title, normalized_title, author, synopsis, cover_url,
                mal_id, canonical_tags, created_at_ms, updated_at_ms
            )
            VALUES
              ('wrk_w2_manhwa', 'Tower of Clouds', 'tower of clouds', 'Author A', 'Desc A', '/v1/media/covers/cov_00000000000000000000000000000001',
               10001, ARRAY['Slice-of-Life', 'Long_Strip', 'Manhwa'], $1, $1),
              ('wrk_w2_manga', 'Blade of Wind', 'blade of wind', 'Author B', 'Desc B', '/v1/media/covers/cov_00000000000000000000000000000002',
               10002, ARRAY['Action', 'Adventure'], $1, $1)
            "#,
        )
        .bind(now_ms)
        .execute(&pool)
        .await
        .unwrap();

        sqlx::query(
            r#"
            INSERT INTO work_aliases (work_id, normalized_alias, raw_title)
            VALUES ('wrk_w2_manga', 'kaze no yaiba', 'Kaze no Yaiba')
            "#,
        )
        .execute(&pool)
        .await
        .unwrap();

        // Submit ratings through HTTP API to exercise auth + work_stats trigger end-to-end.
        for (tok, stars) in [("dev:reader1", 5), ("dev:reader2", 4)] {
            let rate_res = app
                .clone()
                .oneshot(
                    Request::builder()
                        .method("PUT")
                        .uri("/v1/works/wrk_w2_manhwa/rating")
                        .header("content-type", "application/json")
                        .header("authorization", format!("Bearer {tok}"))
                        .body(Body::from(
                            serde_json::json!({ "stars": stars }).to_string(),
                        ))
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(rate_res.status(), StatusCode::OK);
        }

        sqlx::query(
            r#"
            INSERT INTO work_comments (id, work_id, user_sub, author_handle, body, created_at_ms, deleted_at_ms)
            VALUES
              ('c_vis', 'wrk_w2_manhwa', 'dev:reader1', 'cid', 'Great!', $1, NULL),
              ('c_del', 'wrk_w2_manhwa', 'dev:reader2', 'rin', 'Deleted', $1, $1)
            "#,
        )
        .bind(now_ms)
        .execute(&pool)
        .await
        .unwrap();

        sqlx::query(
            r#"
            INSERT INTO work_chapters (work_id, chapter_number, chapter_title, updated_at_ms)
            VALUES
              ('wrk_w2_manhwa', 1.0, 'Ch 1', $1),
              ('wrk_w2_manhwa', 42.5, 'Ch 42.5', $1)
            "#,
        )
        .bind(now_ms)
        .execute(&pool)
        .await
        .unwrap();

        sqlx::query(
            r#"
            INSERT INTO user_reading_list (user_sub, work_id, status, is_favorite, updated_at_ms)
            VALUES ('dev:reader1', 'wrk_w2_manhwa', 'reading', TRUE, $1)
            "#,
        )
        .bind(now_ms)
        .execute(&pool)
        .await
        .unwrap();

        // 1. GIN tag + format filter via GET /v1/works
        let works_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/v1/works?tag=slice%20of%20life&format=manhwa")
                    .header("authorization", "Bearer dev:reader1")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(works_res.status(), StatusCode::OK);
        let works_body: serde_json::Value =
            serde_json::from_slice(&works_res.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        let items = works_body["works"].as_array().unwrap();
        assert_eq!(items.len(), 1);
        assert_eq!(items[0]["workId"], "wrk_w2_manhwa");
        assert_eq!(items[0]["averageRating"], 4.5);
        assert_eq!(items[0]["ratingCount"], 2);
        assert_eq!(items[0]["commentCount"], 1);
        assert_eq!(items[0]["chapterCount"], 2);
        assert_eq!(items[0]["latestChapter"], 42.5);
        assert_eq!(items[0]["userRating"], 5);

        // 2. Rankings via work_stats rollup + GIN format filter
        let rank_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/v1/rankings?genre=slice-of-life&format=manhwa")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(rank_res.status(), StatusCode::OK);
        let rank_body: serde_json::Value =
            serde_json::from_slice(&rank_res.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        let entries = rank_body["rankings"].as_array().unwrap();
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0]["work"]["workId"], "wrk_w2_manhwa");
        assert_eq!(entries[0]["readerCount"], 1);

        // 3. Batched POST /v1/catalog/check resolves MAL ID, alias, and unknown in one batch
        let check_payload = serde_json::json!({
            "items": [
                { "key": "k_mal", "normalizedTitle": "tower of clouds", "externalIds": { "mal": 10001 }, "localMaxChapter": 50.0, "localChapterCount": 50 },
                { "key": "k_alias", "normalizedTitle": "kaze no yaiba", "localMaxChapter": 1.0, "localChapterCount": 1 },
                { "key": "k_missing", "normalizedTitle": "completely unknown title 99999" }
            ]
        });
        let check_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/v1/works/catalog-check")
                    .header("content-type", "application/json")
                    .header("authorization", "Bearer dev:reader1")
                    .body(Body::from(check_payload.to_string()))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(check_res.status(), StatusCode::OK);
        let check_body: serde_json::Value =
            serde_json::from_slice(&check_res.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        let results = check_body["results"].as_array().unwrap();
        assert_eq!(results.len(), 3);
        assert_eq!(results[0]["key"], "k_mal");
        assert_eq!(results[0]["exists"], true);
        assert_eq!(results[0]["serverChapterCount"], 2);
        assert_eq!(results[0]["serverLatestChapter"], 42.5);
        assert_eq!(results[0]["work"]["userRating"], 5);
        assert_eq!(results[1]["key"], "k_alias");
        assert_eq!(results[1]["exists"], true);
        assert_eq!(results[1]["work"]["workId"], "wrk_w2_manga");
        assert_eq!(results[1]["aliases"][0], "Kaze no Yaiba");
        assert_eq!(results[2]["key"], "k_missing");
        assert_eq!(results[2]["exists"], false);

        // 4. Advisory lock mutual exclusion across connections
        let lock1 = pg.try_acquire_advisory_lock(777_001).await.unwrap();
        assert!(lock1.is_some());
        let lock2 = pg.try_acquire_advisory_lock(777_001).await.unwrap();
        assert!(lock2.is_none());
        lock1.unwrap().release().await;
        let lock3 = pg.try_acquire_advisory_lock(777_001).await.unwrap();
        assert!(lock3.is_some());
        lock3.unwrap().release().await;
    }

    #[tokio::test]
    async fn pg_api_metrics_and_paginated_sitemap() {
        let Some((app, store, _guard)) = pg_test_router().await else {
            return;
        };
        let CatalogBackend::Postgres(pg) = store.as_ref() else {
            panic!("expected postgres backend");
        };
        let pool = pg.pool();

        for idx in 1..=3 {
            sqlx::query(
                r#"
                INSERT INTO canonical_works (work_id, canonical_title, normalized_title, created_at_ms, updated_at_ms)
                VALUES ($1, $2, $3, $4, $4)
                "#,
            )
            .bind(format!("wrk_sm_{idx}"))
            .bind(format!("Sitemap Title {idx}"))
            .bind(format!("sitemap title {idx}"))
            .bind(1_795_867_200_000i64 + idx * 1_000)
            .execute(&pool)
            .await
            .unwrap();
        }

        // Page 1 with limit=2 should return 2 works and totalPages=2
        let p1_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/v1/sitemap?page=1&limit=2")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(p1_res.status(), StatusCode::OK);
        let p1: serde_json::Value =
            serde_json::from_slice(&p1_res.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(p1["page"], 1);
        assert_eq!(p1["pageSize"], 2);
        assert_eq!(p1["totalWorks"], 3);
        assert_eq!(p1["totalPages"], 2);
        assert_eq!(p1["works"].as_array().unwrap().len(), 2);

        // Page 2 with limit=2 returns remaining 1 work and empty lists/series
        let p2_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/v1/sitemap?page=2&limit=2")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(p2_res.status(), StatusCode::OK);
        let p2: serde_json::Value =
            serde_json::from_slice(&p2_res.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(p2["page"], 2);
        assert_eq!(p2["works"].as_array().unwrap().len(), 1);
        assert!(p2["lists"].as_array().unwrap().is_empty());

        // GET /metrics exports Prometheus counters + PostgreSQL pool gauges
        let metrics_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/metrics")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(metrics_res.status(), StatusCode::OK);
        let metrics_text = String::from_utf8(
            metrics_res
                .into_body()
                .collect()
                .await
                .unwrap()
                .to_bytes()
                .to_vec(),
        )
        .unwrap();
        assert!(metrics_text.contains("komikumo_api_http_requests_total "));
        assert!(metrics_text.contains("komikumo_api_db_pool_connections "));
        assert!(metrics_text.contains("komikumo_api_db_pool_idle_connections "));
        assert!(metrics_text.contains("komikumo_api_rate_limiter_buckets "));

        // Cloudflare-proxied requests to /metrics fail closed when METRICS_BEARER_TOKEN is unset
        let proxied_metrics_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/metrics")
                    .header("cf-connecting-ip", "203.0.113.10")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(proxied_metrics_res.status(), StatusCode::UNAUTHORIZED);
        assert_eq!(
            proxied_metrics_res.headers().get(header::WWW_AUTHENTICATE),
            Some(&axum::http::HeaderValue::from_static("Bearer"))
        );
    }

    async fn mcp_post(
        app: &Router,
        token: Option<&str>,
        payload: serde_json::Value,
    ) -> axum::response::Response {
        let mut req = Request::builder()
            .method("POST")
            .uri("/mcp")
            .header("host", "api.komikumo.com")
            .header("x-forwarded-proto", "https")
            .header("content-type", "application/json");
        if let Some(tok) = token {
            req = req.header("authorization", format!("Bearer {tok}"));
        }
        app.clone()
            .oneshot(req.body(Body::from(payload.to_string())).unwrap())
            .await
            .unwrap()
    }

    #[tokio::test]
    async fn mcp_rejects_browser_origins_outside_the_allowlist() {
        let app = |origins: &str| -> Router {
            Router::new()
                .route("/mcp", post(|| async {}))
                .layer(from_fn_with_state(
                    parse_origins(Some(origins.into())).into(),
                    crate::mcp::check_origin,
                ))
        };
        for (allowlist, origin, status) in [
            ("https://komikumo.com", None, StatusCode::OK),
            (
                "https://komikumo.com",
                Some("https://komikumo.com"),
                StatusCode::OK,
            ),
            (
                "https://komikumo.com",
                Some("https://evil.example"),
                StatusCode::FORBIDDEN,
            ),
            ("https://komikumo.com", Some("null"), StatusCode::FORBIDDEN),
            ("", Some("http://localhost:3000"), StatusCode::OK),
        ] {
            let mut req = Request::post("/mcp");
            if let Some(origin) = origin {
                req = req.header("origin", origin);
            }
            let res = app(allowlist)
                .oneshot(req.body(Body::empty()).unwrap())
                .await
                .unwrap();
            assert_eq!(res.status(), status, "{allowlist:?} {origin:?}");
        }
    }

    #[tokio::test]
    async fn mcp_rejects_unsupported_protocol_version_header() {
        let app = build_router(test_state(OidcConfig::dev_only()));
        for (method, version, status) in [
            ("ping", None, StatusCode::OK),
            ("ping", Some("2025-06-18"), StatusCode::OK),
            ("ping", Some("2099-01-01"), StatusCode::BAD_REQUEST),
            ("initialize", Some("2099-01-01"), StatusCode::OK),
        ] {
            let mut req = Request::post("/mcp").header("authorization", "Bearer dev:mcp-user");
            if let Some(version) = version {
                req = req.header("mcp-protocol-version", version);
            }
            let body = serde_json::json!({"jsonrpc": "2.0", "id": 1, "method": method});
            let res = app
                .clone()
                .oneshot(req.body(Body::from(body.to_string())).unwrap())
                .await
                .unwrap();
            assert_eq!(res.status(), status, "{method} {version:?}");
        }
    }

    #[tokio::test]
    async fn mcp_oauth_metadata_and_auth_challenge() {
        let app = build_router(test_state(OidcConfig::dev_only()));

        // 1. RFC 9728 Protected Resource Metadata on both standard paths
        for path in [
            "/.well-known/oauth-protected-resource",
            "/.well-known/oauth-protected-resource/mcp",
        ] {
            let res = app
                .clone()
                .oneshot(
                    Request::builder()
                        .uri(path)
                        .header("host", "api.komikumo.com")
                        .header("x-forwarded-proto", "https")
                        .body(Body::empty())
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(res.status(), StatusCode::OK);
            let meta: serde_json::Value =
                serde_json::from_slice(&res.into_body().collect().await.unwrap().to_bytes())
                    .unwrap();
            assert_eq!(meta["resource"], "https://api.komikumo.com/mcp");
            assert_eq!(
                meta["authorization_servers"][0],
                "https://account.glcode.id"
            );
            assert_eq!(meta["bearer_methods_supported"][0], "header");
            assert_eq!(
                meta["scopes_supported"],
                serde_json::json!(["openid", "profile"])
            );
        }

        // 2. Unauthenticated POST /mcp returns 401 with RFC 9728 WWW-Authenticate header
        let unauth = mcp_post(
            &app,
            None,
            serde_json::json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}),
        )
        .await;
        assert_eq!(unauth.status(), StatusCode::UNAUTHORIZED);
        let www_auth = unauth
            .headers()
            .get(header::WWW_AUTHENTICATE)
            .and_then(|v| v.to_str().ok())
            .expect("WWW-Authenticate header");
        assert!(www_auth.contains(
            "resource_metadata=\"https://api.komikumo.com/.well-known/oauth-protected-resource/mcp\""
        ));
        assert!(www_auth.contains("scope=\"openid profile\""));
        assert_eq!(
            unauth
                .headers()
                .get(header::CACHE_CONTROL)
                .and_then(|v| v.to_str().ok()),
            Some("no-store")
        );

        // 3. Authenticated GET /mcp returns 405 Method Not Allowed
        let get_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("GET")
                    .uri("/mcp")
                    .header("authorization", "Bearer dev:mcp-user")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(get_res.status(), StatusCode::METHOD_NOT_ALLOWED);
        assert_eq!(
            get_res
                .headers()
                .get(header::ALLOW)
                .and_then(|v| v.to_str().ok()),
            Some("POST, OPTIONS")
        );

        // 4. initialize + notifications/initialized + ping + tools/list
        let init_res = mcp_post(
            &app,
            Some("dev:mcp-user"),
            serde_json::json!({
                "jsonrpc": "2.0",
                "id": 1,
                "method": "initialize",
                "params": { "protocolVersion": "2025-06-18" }
            }),
        )
        .await;
        assert_eq!(init_res.status(), StatusCode::OK);
        let init_json: serde_json::Value =
            serde_json::from_slice(&init_res.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(init_json["result"]["protocolVersion"], "2025-06-18");
        assert_eq!(init_json["result"]["serverInfo"]["name"], "komikumo-mcp");

        let notif_res = mcp_post(
            &app,
            Some("dev:mcp-user"),
            serde_json::json!({
                "jsonrpc": "2.0",
                "method": "notifications/initialized"
            }),
        )
        .await;
        assert_eq!(notif_res.status(), StatusCode::ACCEPTED);

        let list_res = mcp_post(
            &app,
            Some("dev:mcp-user"),
            serde_json::json!({
                "jsonrpc": "2.0",
                "id": 2,
                "method": "tools/list"
            }),
        )
        .await;
        assert_eq!(list_res.status(), StatusCode::OK);
        let list_json: serde_json::Value =
            serde_json::from_slice(&list_res.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        let tools = list_json["result"]["tools"].as_array().unwrap();
        assert!(tools.iter().any(|t| t["name"] == "komikumo_upload_media"));
        assert!(tools.iter().any(|t| t["name"] == "komikumo_create_series"));
        assert!(tools
            .iter()
            .any(|t| t["name"] == "komikumo_publish_chapter"));
        assert!(tools.iter().any(|t| t["name"] == "komikumo_search_catalog"));
    }

    async fn upload(app: &Router, token: &str, size: usize) -> (StatusCode, String) {
        let mut png = vec![0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];
        png.resize(size, 0);
        let res = app
            .clone()
            .oneshot(
                Request::post("/v1/creators/media")
                    .header("authorization", format!("Bearer {token}"))
                    .body(Body::from(png))
                    .unwrap(),
            )
            .await
            .unwrap();
        let status = res.status();
        let bytes = res.into_body().collect().await.unwrap().to_bytes();
        let body: serde_json::Value = serde_json::from_slice(&bytes).unwrap_or_default();
        (status, body["assetId"].as_str().unwrap_or("").to_string())
    }

    async fn new_series(app: &Router, token: &str, title: &str) -> (String, String) {
        let (status, body) = send(
            app,
            "POST",
            "/v1/creators/series",
            Some(token),
            serde_json::json!({ "title": title, "originalWorkAttested": true }),
        )
        .await;
        assert_eq!(status, StatusCode::CREATED);
        let text = |key: &str| body[key].as_str().unwrap().to_string();
        (
            format!("/v1/creators/series/{}", text("seriesId")),
            text("workId"),
        )
    }

    async fn publish(
        app: &Router,
        token: &str,
        series_uri: &str,
        number: f64,
        title: &str,
        pages: &[&str],
    ) -> (StatusCode, String) {
        let (status, body) = send(
            app,
            "POST",
            &format!("{series_uri}/chapters"),
            Some(token),
            serde_json::json!({
                "chapterNumber": number, "title": title,
                "pageAssetIds": pages, "originalWorkAttested": true
            }),
        )
        .await;
        let id = body["chapterId"].as_str().unwrap_or("");
        (status, format!("{series_uri}/chapters/{id}"))
    }

    async fn delete(app: &Router, token: &str, uri: &str) {
        let (status, _) = send(app, "DELETE", uri, Some(token), serde_json::Value::Null).await;
        assert_eq!(status, StatusCode::NO_CONTENT);
    }

    async fn catalog_titles(store: &CatalogBackend, work_id: &str) -> Vec<String> {
        let chapters = store.list_work_chapters(work_id).await.unwrap().unwrap();
        chapters.into_iter().map(|c| c.chapter_title).collect()
    }

    /// Runs against either backend.
    async fn assert_deleted_chapters_leave_the_catalog(state: AppState) {
        let app = build_router(state.clone());
        let store = &state.store;
        let alice = "dev:chapter-owner";
        let (_, page) = upload(&app, alice, 10).await;
        let (series, work_id) = new_series(&app, alice, "Bab Yang Dihapus").await;

        // A reader's app already knew chapter 3 under another title.
        store
            .sync_work_chapters(
                &work_id,
                vec![crate::models::ChapterMetadataInput {
                    chapter_number: 3.0,
                    volume_number: None,
                    chapter_title: Some("Dari pembaca".into()),
                    published_at_ms: None,
                }],
            )
            .await
            .unwrap();

        let (_, first) = publish(&app, alice, &series, 1.0004, "Satu", &[&page]).await;
        let (_, second) = publish(&app, alice, &series, 1.0, "Satu, revisi", &[&page]).await;
        let (_, third) = publish(&app, alice, &series, 3.0, "Tiga", &[&page]).await;
        let (_, fourth) = publish(&app, alice, &series, 4.0, "Empat", &[&page]).await;
        assert_eq!(
            catalog_titles(store, &work_id).await,
            ["Empat", "Dari pembaca", "Satu"]
        );

        delete(&app, alice, &first).await;
        delete(&app, alice, &third).await;
        delete(&app, alice, &fourth).await;
        assert_eq!(
            catalog_titles(store, &work_id).await,
            ["Dari pembaca", "Satu, revisi"]
        );
        delete(&app, alice, &second).await;
        assert_eq!(catalog_titles(store, &work_id).await, ["Dari pembaca"]);

        let (_, page) = upload(&app, alice, 10).await;
        let (status, _) = publish(&app, alice, &series, 5.0, "Lima", &[&page]).await;
        assert_eq!(status, StatusCode::CREATED);
        delete(&app, alice, &series).await;
        assert_eq!(catalog_titles(store, &work_id).await, ["Dari pembaca"]);
    }

    #[tokio::test]
    async fn deleted_creator_chapters_leave_the_catalog() {
        assert_deleted_chapters_leave_the_catalog(test_state(OidcConfig::dev_only())).await;
    }

    #[tokio::test]
    async fn pg_api_deleted_creator_chapters_leave_the_catalog() {
        let Some((state, _, _guard)) = pg_test_state().await else {
            return;
        };
        assert_deleted_chapters_leave_the_catalog(state).await;
    }

    #[tokio::test]
    async fn pg_api_a_chapter_is_published_and_listed_together_or_not_at_all() {
        let Some((state, pool, _guard)) = pg_test_state().await else {
            return;
        };
        let app = build_router(state.clone());
        let alice = "dev:atomic-owner";
        let (_, page) = upload(&app, alice, 10).await;
        let (series, work_id) = new_series(&app, alice, "Terbit Bersama").await;

        sqlx::raw_sql(
            "ALTER TABLE work_chapters ADD CONSTRAINT test_refuse CHECK (chapter_number <> 7)",
        )
        .execute(&pool)
        .await
        .unwrap();
        let (failed, _) = publish(&app, alice, &series, 7.0, "Tujuh", &[&page]).await;
        sqlx::raw_sql("ALTER TABLE work_chapters DROP CONSTRAINT test_refuse")
            .execute(&pool)
            .await
            .unwrap();
        assert_eq!(failed, StatusCode::INTERNAL_SERVER_ERROR);

        let (retried, _) = publish(&app, alice, &series, 7.0, "Tujuh", &[&page]).await;
        assert_eq!(retried, StatusCode::CREATED);
        let (_, detail) = send(&app, "GET", &series, Some(alice), serde_json::Value::Null).await;
        assert_eq!(detail["chapters"].as_array().unwrap().len(), 1);
        assert_eq!(catalog_titles(&state.store, &work_id).await, ["Tujuh"]);

        // Chapters that were missed before this was one step are listed when the API starts.
        sqlx::raw_sql("DELETE FROM work_chapters")
            .execute(&pool)
            .await
            .unwrap();
        for _ in 0..2 {
            sqlx::raw_sql(include_str!(
                "../migrations/0015_relist_creator_chapters.sql"
            ))
            .execute(&pool)
            .await
            .unwrap();
            assert_eq!(catalog_titles(&state.store, &work_id).await, ["Tujuh"]);
        }
    }

    #[tokio::test]
    async fn pg_api_missed_chapters_are_relisted_under_the_number_used_when_publishing() {
        let Some((state, pool, _guard)) = pg_test_state().await else {
            return;
        };
        let app = build_router(state.clone());
        let alice = "dev:number-owner";
        let (series, work_id) = new_series(&app, alice, "Nomor Pecahan").await;
        // In binary, 2.0035 * 1000 is just below 2003.5.
        for number in [2.0035, 3.0034, 4.0625, 5.1] {
            let (_, page) = upload(&app, alice, 10).await;
            let (_, first) = publish(&app, alice, &series, number, "Satu", &[&page]).await;
            let (_, second) = publish(&app, alice, &series, number, "Dua", &[&page]).await;
            sqlx::raw_sql(include_str!(
                "../migrations/0015_relist_creator_chapters.sql"
            ))
            .execute(&pool)
            .await
            .unwrap();
            assert_eq!(catalog_titles(&state.store, &work_id).await, ["Satu"]);
            delete(&app, alice, &first).await;
            assert_eq!(catalog_titles(&state.store, &work_id).await, ["Dua"]);
            delete(&app, alice, &second).await;
            assert!(catalog_titles(&state.store, &work_id).await.is_empty());
        }
    }

    #[tokio::test]
    async fn pg_api_every_remaining_chapter_is_relisted() {
        let Some((state, pool, _guard)) = pg_test_state().await else {
            return;
        };
        let app = build_router(state.clone());
        let alice = "dev:many-chapters";
        let (first, work_id) = new_series(&app, alice, "Seri Panjang").await;
        let (_, same_work) = new_series(&app, alice, "Seri Panjang").await;
        assert_eq!(same_work, work_id);
        let count = crate::store::MAX_CHAPTER_SYNC_BATCH as i64 + 1;
        sqlx::query(
            r#"
            INSERT INTO creator_chapters (chapter_id, series_id, chapter_number, title, created_at_ms, updated_at_ms)
            SELECT s.series_id || n, s.series_id, n, 'Bab', 1, 1
            FROM creator_series s, GENERATE_SERIES(1, $1) n
            "#,
        )
        .bind(count)
        .execute(&pool)
        .await
        .unwrap();
        sqlx::raw_sql(include_str!(
            "../migrations/0015_relist_creator_chapters.sql"
        ))
        .execute(&pool)
        .await
        .unwrap();
        delete(&app, alice, &first).await;
        assert_eq!(
            catalog_titles(&state.store, &work_id).await.len() as i64,
            count
        );
    }

    #[tokio::test]
    async fn pg_api_a_cover_deleted_by_a_running_cleanup_is_refused() {
        let Some((state, pool, _guard)) = pg_test_state().await else {
            return;
        };
        let app = build_router(state.clone());
        let alice = "dev:cover-race";
        let (series, _) = new_series(&app, alice, "Sampul Berebut").await;
        let (_, cover) = upload(&app, alice, 10).await;
        let owner = dev_sub(alice).await;

        // Stands in for a cleanup that already chose this image.
        let mut cleanup = pool.begin().await.unwrap();
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('creator:' || $1, 0))")
            .bind(&owner)
            .execute(&mut *cleanup)
            .await
            .unwrap();
        let update = send(
            &app,
            "PUT",
            &series,
            Some(alice),
            serde_json::json!({ "coverAssetId": cover }),
        );
        let create = send(
            &app,
            "POST",
            "/v1/creators/series",
            Some(alice),
            serde_json::json!({
                "title": "Sampul Lain", "originalWorkAttested": true, "coverAssetId": cover
            }),
        );
        let finish = async {
            tokio::time::sleep(Duration::from_millis(300)).await;
            sqlx::query("DELETE FROM creator_media WHERE asset_id = $1")
                .bind(&cover)
                .execute(&mut *cleanup)
                .await
                .unwrap();
            cleanup.commit().await.unwrap();
        };
        let (update, create, ()) = tokio::join!(update, create, finish);
        assert_eq!(update.0, StatusCode::BAD_REQUEST);
        assert_eq!(create.0, StatusCode::BAD_REQUEST);
    }

    #[tokio::test]
    async fn pg_api_refused_creator_series_leave_no_work_behind() {
        let Some((state, _, _guard)) = pg_test_state().await else {
            return;
        };
        let app = build_router(state.clone());
        for body in [
            serde_json::json!({ "title": "Tanpa Pernyataan" }),
            serde_json::json!({
                "title": "Sampul Orang Lain", "originalWorkAttested": true,
                "coverAssetId": "ast_00000000000000000000000000000000"
            }),
            serde_json::json!({
                "title": "Status Salah", "originalWorkAttested": true, "status": "lost"
            }),
        ] {
            let (status, _) = send(
                &app,
                "POST",
                "/v1/creators/series",
                Some("dev:refused"),
                body,
            )
            .await;
            assert_eq!(status, StatusCode::BAD_REQUEST);
        }
        assert_eq!(state.store.stats().await.unwrap().work_count, 0);
    }

    async fn assert_uploads_stay_within_the_quota(state: AppState) {
        let app = build_router(state.clone());
        let (alice, bob) = ("dev:quota-alice", "dev:quota-bob");
        let half = TEST_CREATOR_QUOTA_BYTES as usize / 2;
        let (_, shared) = upload(&app, alice, half).await;
        let (_, page) = upload(&app, alice, half).await;
        assert_eq!(
            upload(&app, alice, 10).await.0,
            StatusCode::INSUFFICIENT_STORAGE
        );
        assert_eq!(upload(&app, bob, half).await.0, StatusCode::CREATED);

        let (series, _) = new_series(&app, alice, "Penuh").await;
        let (_, one) = publish(&app, alice, &series, 1.0, "Satu", &[&shared, &page]).await;
        let (_, two) = publish(&app, alice, &series, 2.0, "Dua", &[&shared, &shared]).await;
        delete(&app, alice, &one).await;
        assert!(state.media.get(&page).await.is_err());
        assert!(state.media.get(&shared).await.is_ok());
        assert_eq!(upload(&app, alice, half).await.0, StatusCode::CREATED);
        assert_eq!(
            upload(&app, alice, half).await.0,
            StatusCode::INSUFFICIENT_STORAGE
        );
        delete(&app, alice, &two).await;
        assert!(state.media.get(&shared).await.is_err());
        assert_eq!(upload(&app, alice, half).await.0, StatusCode::CREATED);
    }

    #[tokio::test]
    async fn uploads_stay_within_the_quota() {
        assert_uploads_stay_within_the_quota(test_state(OidcConfig::dev_only())).await;
    }

    #[tokio::test]
    async fn pg_api_uploads_stay_within_the_quota() {
        let Some((state, _, _guard)) = pg_test_state().await else {
            return;
        };
        assert_uploads_stay_within_the_quota(state).await;
    }

    #[tokio::test]
    async fn pg_api_a_full_quota_makes_room_from_old_unused_uploads() {
        let Some((state, pool, _guard)) = pg_test_state().await else {
            return;
        };
        let app = build_router(state.clone());
        let alice = "dev:unused-owner";
        let quarter = TEST_CREATOR_QUOTA_BYTES as usize / 4;
        let (_, cover) = upload(&app, alice, quarter).await;
        let (_, page) = upload(&app, alice, quarter).await;
        let (_, unused) = upload(&app, alice, quarter).await;
        let (status, body) = send(
            &app,
            "POST",
            "/v1/creators/series",
            Some(alice),
            serde_json::json!({
                "title": "Sampul Tetap", "originalWorkAttested": true, "coverAssetId": cover
            }),
        )
        .await;
        assert_eq!(status, StatusCode::CREATED);
        let series = format!("/v1/creators/series/{}", body["seriesId"].as_str().unwrap());
        publish(&app, alice, &series, 1.0, "Satu", &[&page]).await;
        // Its work still shows this cover once the series has another.
        let (_, new_cover) = upload(&app, alice, quarter).await;
        let (status, _) = send(
            &app,
            "PUT",
            &series,
            Some(alice),
            serde_json::json!({ "coverAssetId": new_cover }),
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(
            upload(&app, alice, quarter).await.0,
            StatusCode::INSUFFICIENT_STORAGE
        );

        sqlx::query("UPDATE creator_media SET created_at_ms = created_at_ms - 90000000")
            .execute(&pool)
            .await
            .unwrap();
        // Simultaneous uploads must not both take the space of the one unused image.
        let (a, b) = tokio::join!(upload(&app, alice, quarter), upload(&app, alice, quarter));
        let mut statuses = [a.0, b.0];
        statuses.sort();
        assert_eq!(
            statuses,
            [StatusCode::CREATED, StatusCode::INSUFFICIENT_STORAGE]
        );
        assert!(state.media.get(&unused).await.is_err());
        for kept in [&cover, &page, &new_cover] {
            assert!(state.media.get(kept).await.is_ok());
        }
    }

    #[tokio::test]
    async fn pg_api_a_failed_upload_leaves_nothing_behind() {
        let Some((mut state, pool, _guard)) = pg_test_state().await else {
            return;
        };
        let alice = "dev:failed-upload";
        sqlx::raw_sql(
            "ALTER TABLE creator_media ADD CONSTRAINT test_refuse CHECK (size_bytes <> 77)",
        )
        .execute(&pool)
        .await
        .unwrap();
        let (status, _) = upload(&build_router(state.clone()), alice, 77).await;
        sqlx::raw_sql("ALTER TABLE creator_media DROP CONSTRAINT test_refuse")
            .execute(&pool)
            .await
            .unwrap();
        assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR);
        let MediaStore::Memory(files) = &*state.media else {
            unreachable!()
        };
        assert!(files.read().unwrap().is_empty());

        // Every asset ID goes to `<root>/<2 hex digits>/<id>`, so files in those places stop the write.
        let root = std::env::temp_dir().join(format!("media-{}", uuid::Uuid::new_v4()));
        state.media = Arc::new(MediaStore::disk(root.clone()).unwrap());
        for prefix in 0..=255u8 {
            std::fs::write(root.join(format!("{prefix:02x}")), "").unwrap();
        }
        let app = build_router(state.clone());
        let full = TEST_CREATOR_QUOTA_BYTES as usize;
        let (status, _) = upload(&app, alice, full).await;
        assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR);

        std::fs::remove_dir_all(&root).unwrap();
        let (status, id) = upload(&app, alice, full).await;
        assert_eq!(status, StatusCode::CREATED);
        assert!(root.join(&id[4..6]).join(&id).exists());
        state.media.delete(&id).await.unwrap();
        state.media.delete(&id).await.unwrap();
        assert_eq!(std::fs::read_dir(root.join(&id[4..6])).unwrap().count(), 0);
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[tokio::test]
    async fn pg_api_mcp_creator_publish_and_catalog_lifecycle() {
        let Some((app, store, _guard)) = pg_test_router().await else {
            return;
        };
        let (bluelock_id, _, _) = seed_pg_catalog_fixtures(&store).await;
        let alice = "dev:mcp-alice-creator";
        let bob = "dev:mcp-bob-other";

        for path in [
            "/.well-known/oauth-protected-resource",
            "/.well-known/oauth-protected-resource/mcp",
        ] {
            let res = app
                .clone()
                .oneshot(Request::get(path).body(Body::empty()).unwrap())
                .await
                .unwrap();
            assert_eq!(res.status(), StatusCode::OK, "{path}");
            let meta: serde_json::Value =
                serde_json::from_slice(&res.into_body().collect().await.unwrap().to_bytes())
                    .unwrap();
            assert_eq!(meta["resource"], "https://api.komikumo.com/mcp");
        }

        // 1. whoami + catalog search + library read over PostgreSQL
        let who_res = mcp_post(
            &app,
            Some(alice),
            serde_json::json!({
                "jsonrpc": "2.0",
                "id": 10,
                "method": "tools/call",
                "params": { "name": "komikumo_whoami", "arguments": {} }
            }),
        )
        .await;
        assert_eq!(who_res.status(), StatusCode::OK);
        let who_json: serde_json::Value =
            serde_json::from_slice(&who_res.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(who_json["result"]["isError"], false);
        assert!(who_json["result"]["structuredContent"]["sub"]
            .as_str()
            .is_some_and(|s| !s.is_empty()));

        let search_res = mcp_post(
            &app,
            Some(alice),
            serde_json::json!({
                "jsonrpc": "2.0",
                "id": 11,
                "method": "tools/call",
                "params": {
                    "name": "komikumo_search_catalog",
                    "arguments": { "q": "Blue Lock", "limit": 5 }
                }
            }),
        )
        .await;
        assert_eq!(search_res.status(), StatusCode::OK);
        let search_json: serde_json::Value =
            serde_json::from_slice(&search_res.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(search_json["result"]["isError"], false);
        assert_eq!(
            search_json["result"]["structuredContent"]["works"][0]["canonicalTitle"],
            "Blue Lock"
        );

        let upsert_lib = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("PUT")
                    .uri(format!("/v1/me/library/{bluelock_id}"))
                    .header("authorization", format!("Bearer {alice}"))
                    .header("content-type", "application/json")
                    .body(Body::from(r#"{"status":"reading","chaptersRead":42}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(upsert_lib.status(), StatusCode::OK);

        let lib_res = mcp_post(
            &app,
            Some(alice),
            serde_json::json!({
                "jsonrpc": "2.0",
                "id": 12,
                "method": "tools/call",
                "params": {
                    "name": "komikumo_list_my_library",
                    "arguments": { "status": "reading" }
                }
            }),
        )
        .await;
        let lib_json: serde_json::Value =
            serde_json::from_slice(&lib_res.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(lib_json["result"]["isError"], false);
        assert_eq!(
            lib_json["result"]["structuredContent"]["entries"][0]["work"]["workId"],
            bluelock_id
        );

        // 2. Upload media: reject non-image bytes, accept valid PNG base64
        let bad_upload = mcp_post(
            &app,
            Some(alice),
            serde_json::json!({
                "jsonrpc": "2.0",
                "id": 13,
                "method": "tools/call",
                "params": {
                    "name": "komikumo_upload_media",
                    "arguments": { "dataBase64": "SGVsbG8gd29ybGQh" }
                }
            }),
        )
        .await;
        let bad_upload_json: serde_json::Value =
            serde_json::from_slice(&bad_upload.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(bad_upload_json["result"]["isError"], true);

        const ONE_BY_ONE_PNG_DATA_URI: &str = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
        let cover_res = mcp_post(
            &app,
            Some(alice),
            serde_json::json!({
                "jsonrpc": "2.0",
                "id": 14,
                "method": "tools/call",
                "params": {
                    "name": "komikumo_upload_media",
                    "arguments": { "dataBase64": ONE_BY_ONE_PNG_DATA_URI }
                }
            }),
        )
        .await;
        let cover_json: serde_json::Value =
            serde_json::from_slice(&cover_res.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(cover_json["result"]["isError"], false);
        let cover_asset_id = cover_json["result"]["structuredContent"]["assetId"]
            .as_str()
            .unwrap()
            .to_string();
        assert!(cover_asset_id.starts_with("ast_"));

        // 3. Create series requires originalWorkAttested=true
        let unattested_res = mcp_post(
            &app,
            Some(alice),
            serde_json::json!({
                "jsonrpc": "2.0",
                "id": 15,
                "method": "tools/call",
                "params": {
                    "name": "komikumo_create_series",
                    "arguments": {
                        "title": "Panduan Komik Komikumo",
                        "originalWorkAttested": false
                    }
                }
            }),
        )
        .await;
        let unattested_json: serde_json::Value = serde_json::from_slice(
            &unattested_res
                .into_body()
                .collect()
                .await
                .unwrap()
                .to_bytes(),
        )
        .unwrap();
        assert_eq!(unattested_json["result"]["isError"], true);

        // A series that is refused leaves no work behind in the catalog.
        let works_before = store.stats().await.unwrap().work_count;
        let stolen_cover = mcp_post(
            &app,
            Some(bob),
            serde_json::json!({
                "jsonrpc": "2.0",
                "id": 100,
                "method": "tools/call",
                "params": {
                    "name": "komikumo_create_series",
                    "arguments": {
                        "title": "Komik Dengan Sampul Orang Lain",
                        "coverAssetId": cover_asset_id,
                        "originalWorkAttested": true
                    }
                }
            }),
        )
        .await;
        let stolen_json: serde_json::Value =
            serde_json::from_slice(&stolen_cover.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(stolen_json["result"]["isError"], true);
        assert_eq!(store.stats().await.unwrap().work_count, works_before);

        // A draft stays out of the catalog.
        let draft_series = mcp_post(
            &app,
            Some(alice),
            serde_json::json!({
                "jsonrpc": "2.0",
                "id": 101,
                "method": "tools/call",
                "params": {
                    "name": "komikumo_create_series",
                    "arguments": { "title": "Komik Rahasia", "originalWorkAttested": true, "visibility": "draft" }
                }
            }),
        )
        .await;
        let draft_series: serde_json::Value =
            serde_json::from_slice(&draft_series.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(draft_series["result"]["isError"], false);
        let (_, found) = send(
            &app,
            "GET",
            "/v1/works?q=Komik+Rahasia",
            None,
            serde_json::Value::Null,
        )
        .await;
        assert_eq!(found["works"].as_array().unwrap().len(), 0);

        let create_res = mcp_post(
            &app,
            Some(alice),
            serde_json::json!({
                "jsonrpc": "2.0",
                "id": 16,
                "method": "tools/call",
                "params": {
                    "name": "komikumo_create_series",
                    "arguments": {
                        "title": "Panduan Komik Komikumo",
                        "synopsis": "Komik tutorial resmi bersama Kumo.",
                        "lang": "id",
                        "status": "ongoing",
                        "tags": ["Tutorial", "Slice of Life"],
                        "coverAssetId": format!(" {cover_asset_id} "),
                        "originalWorkAttested": true,
                        "visibility": "published"
                    }
                }
            }),
        )
        .await;
        let create_json: serde_json::Value =
            serde_json::from_slice(&create_res.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(create_json["result"]["isError"], false);
        let series_id = create_json["result"]["structuredContent"]["seriesId"]
            .as_str()
            .unwrap()
            .to_string();
        let slug = create_json["result"]["structuredContent"]["slug"]
            .as_str()
            .unwrap()
            .to_string();
        let work_id = create_json["result"]["structuredContent"]["workId"]
            .as_str()
            .unwrap()
            .to_string();

        let created_work = store.get_work(&work_id, None).await.unwrap().unwrap();
        assert!(created_work.cover_url.is_some());

        // 4. Cross-user update must be rejected (Forbidden), owner update succeeds
        let bob_update = mcp_post(
            &app,
            Some(bob),
            serde_json::json!({
                "jsonrpc": "2.0",
                "id": 17,
                "method": "tools/call",
                "params": {
                    "name": "komikumo_update_series",
                    "arguments": {
                        "seriesId": series_id,
                        "synopsis": "Hijacked"
                    }
                }
            }),
        )
        .await;
        let bob_update_json: serde_json::Value =
            serde_json::from_slice(&bob_update.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(bob_update_json["result"]["isError"], true);

        let alice_update = mcp_post(
            &app,
            Some(alice),
            serde_json::json!({
                "jsonrpc": "2.0",
                "id": 18,
                "method": "tools/call",
                "params": {
                    "name": "komikumo_update_series",
                    "arguments": {
                        "seriesId": series_id,
                        "synopsis": "Baca, Sesuai Ritmemu — Panduan Komik Komikumo."
                    }
                }
            }),
        )
        .await;
        let alice_update_json: serde_json::Value =
            serde_json::from_slice(&alice_update.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(alice_update_json["result"]["isError"], false);
        assert_eq!(
            alice_update_json["result"]["structuredContent"]["synopsis"],
            "Baca, Sesuai Ritmemu — Panduan Komik Komikumo."
        );

        // 5. Upload chapter page + publish chapter + verify synced work_chapters
        let page_res = mcp_post(
            &app,
            Some(alice),
            serde_json::json!({
                "jsonrpc": "2.0",
                "id": 19,
                "method": "tools/call",
                "params": {
                    "name": "komikumo_upload_media",
                    "arguments": { "dataBase64": ONE_BY_ONE_PNG_DATA_URI }
                }
            }),
        )
        .await;
        let page_json: serde_json::Value =
            serde_json::from_slice(&page_res.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        let page_asset_id = page_json["result"]["structuredContent"]["assetId"]
            .as_str()
            .unwrap()
            .to_string();

        let pub_res = mcp_post(
            &app,
            Some(alice),
            serde_json::json!({
                "jsonrpc": "2.0",
                "id": 20,
                "method": "tools/call",
                "params": {
                    "name": "komikumo_publish_chapter",
                    "arguments": {
                        "seriesId": series_id,
                        "chapterNumber": 1.0,
                        "title": "Halo, Komikumo!",
                        "pageAssetIds": [page_asset_id],
                        "originalWorkAttested": true,
                        "visibility": "published"
                    }
                }
            }),
        )
        .await;
        let pub_json: serde_json::Value =
            serde_json::from_slice(&pub_res.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(pub_json["result"]["isError"], false);
        let chapter_id = pub_json["result"]["structuredContent"]["chapterId"]
            .as_str()
            .unwrap()
            .to_string();

        assert!(pub_json["result"]["structuredContent"]["warning"].is_null());

        let too_high = mcp_post(
            &app,
            Some(alice),
            serde_json::json!({
                "jsonrpc": "2.0",
                "id": 102,
                "method": "tools/call",
                "params": {
                    "name": "komikumo_publish_chapter",
                    "arguments": { "seriesId": series_id, "chapterNumber": 100001, "title": "Terlalu tinggi", "pageAssetIds": [page_asset_id], "originalWorkAttested": true }
                }
            }),
        )
        .await;
        let too_high: serde_json::Value =
            serde_json::from_slice(&too_high.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(too_high["result"]["isError"], true);

        let work_ch_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri(format!("/v1/works/{work_id}/chapters"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(work_ch_res.status(), StatusCode::OK);
        let work_chapters: WorkChaptersResponse =
            serde_json::from_slice(&work_ch_res.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(work_chapters.chapters.len(), 1);
        assert_eq!(work_chapters.chapters[0].chapter_title, "Halo, Komikumo!");

        // 6. List mine + get detail by slug
        let list_mine = mcp_post(
            &app,
            Some(alice),
            serde_json::json!({
                "jsonrpc": "2.0",
                "id": 21,
                "method": "tools/call",
                "params": {
                    "name": "komikumo_list_creator_series",
                    "arguments": { "mine": true }
                }
            }),
        )
        .await;
        let list_mine_json: serde_json::Value =
            serde_json::from_slice(&list_mine.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(
            list_mine_json["result"]["structuredContent"]["series"][0]["seriesId"],
            series_id
        );

        let detail_res = mcp_post(
            &app,
            Some(alice),
            serde_json::json!({
                "jsonrpc": "2.0",
                "id": 22,
                "method": "tools/call",
                "params": {
                    "name": "komikumo_get_creator_series",
                    "arguments": { "idOrSlug": slug }
                }
            }),
        )
        .await;
        let detail_json: serde_json::Value =
            serde_json::from_slice(&detail_res.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(
            detail_json["result"]["structuredContent"]["chapters"][0]["chapterId"],
            chapter_id
        );

        // 7. Cross-user chapter delete fails; owner delete succeeds
        let bob_del = mcp_post(
            &app,
            Some(bob),
            serde_json::json!({
                "jsonrpc": "2.0",
                "id": 23,
                "method": "tools/call",
                "params": {
                    "name": "komikumo_delete_chapter",
                    "arguments": {
                        "seriesId": series_id,
                        "chapterId": chapter_id
                    }
                }
            }),
        )
        .await;
        let bob_del_json: serde_json::Value =
            serde_json::from_slice(&bob_del.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(bob_del_json["result"]["isError"], true);

        let alice_del = mcp_post(
            &app,
            Some(alice),
            serde_json::json!({
                "jsonrpc": "2.0",
                "id": 24,
                "method": "tools/call",
                "params": {
                    "name": "komikumo_delete_chapter",
                    "arguments": {
                        "seriesId": series_id,
                        "chapterId": chapter_id
                    }
                }
            }),
        )
        .await;
        let alice_del_json: serde_json::Value =
            serde_json::from_slice(&alice_del.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(alice_del_json["result"]["isError"], false);
        assert_eq!(
            alice_del_json["result"]["structuredContent"]["deleted"],
            true
        );
    }
}
