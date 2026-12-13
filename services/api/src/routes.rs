use std::collections::{HashMap, VecDeque};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use axum::{
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    routing::{delete, get, post, put},
    Json, Router,
};
use serde::Deserialize;
use tower_http::cors::{AllowOrigin, Any, CorsLayer};
use tower_http::trace::TraceLayer;

use crate::auth::AuthVerifier;
use crate::models::{
    CatalogStatsResponse, ChapterCountsResponse, CommentRecord, CommentSort, CommentVoteResponse,
    CommentsResponse, PostCommentRequest, RateRequest, ReportCommentRequest, ReportCommentResponse,
    ReviewsResponse, WorkListResponse, WorkResolveRequest, WorkSummary,
};
use crate::normalize::normalize_text;
use crate::store::{CatalogBackend, DeleteCommentOutcome};

const COMMENT_RATE_WINDOW: Duration = Duration::from_secs(60);
const COMMENT_RATE_MAX_PER_WINDOW: usize = 5;

#[derive(Clone, Default)]
pub struct WriteRateLimiter {
    buckets: Arc<Mutex<HashMap<String, VecDeque<Instant>>>>,
}

impl WriteRateLimiter {
    pub fn allow(&self, key: &str, max_in_window: usize, window: Duration) -> bool {
        let now = Instant::now();
        let mut guard = self.buckets.lock().expect("rate limiter lock");
        if guard.len() > 10_000 {
            guard.retain(|_, q| q.back().is_some_and(|t| now.duration_since(*t) < window));
        }
        let q = guard.entry(key.to_string()).or_default();
        while q.front().is_some_and(|t| now.duration_since(*t) >= window) {
            q.pop_front();
        }
        if q.len() >= max_in_window {
            return false;
        }
        q.push_back(now);
        true
    }
}

#[derive(Clone)]
pub struct AppState {
    pub store: Arc<CatalogBackend>,
    pub auth: AuthVerifier,
    pub rate_limiter: WriteRateLimiter,
}

#[derive(Debug, Deserialize)]
pub struct ListWorksQuery {
    pub q: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct ListCommentsQuery {
    pub chapter: Option<f64>,
    #[serde(default)]
    pub sort: CommentSort,
}

// CORS_ALLOWED_ORIGIN is a comma-separated list; unset means any origin (local dev); deploy/compose.yaml sets it.
fn cors_layer(origins: Option<String>) -> CorsLayer {
    let allow = match origins {
        Some(list) => AllowOrigin::list(list.split(',').map(|o| {
            o.trim()
                .parse()
                .expect("CORS_ALLOWED_ORIGIN has an invalid origin")
        })),
        None => AllowOrigin::any(),
    };
    CorsLayer::new()
        .allow_origin(allow)
        .allow_methods(Any)
        .allow_headers(Any)
}

pub fn build_router(state: AppState) -> Router {
    let cors = cors_layer(std::env::var("CORS_ALLOWED_ORIGIN").ok());

    Router::new()
        .route("/health", get(health))
        .route("/v1/stats", get(get_stats))
        .route("/v1/works", get(list_works))
        .route("/v1/works/resolve", post(resolve_work))
        .route("/v1/works/{work_id}", get(get_work))
        .route("/v1/works/{work_id}/rating", put(rate_work))
        .route("/v1/works/{work_id}/reviews", get(list_reviews))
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
        .layer(TraceLayer::new_for_http())
        .layer(cors)
        .with_state(state)
}

async fn health(State(state): State<AppState>) -> Json<serde_json::Value> {
    let backend = match state.store.as_ref() {
        CatalogBackend::Memory(_) => "memory",
        CatalogBackend::Postgres(_) => "postgres",
    };
    Json(serde_json::json!({
        "status": "ok",
        "service": "msync-cloud-api",
        "storage": backend,
        "hostsChapters": false
    }))
}

async fn get_stats(
    State(state): State<AppState>,
) -> Result<Json<CatalogStatsResponse>, StatusCode> {
    state.store.stats().await.map(Json).map_err(|err| {
        tracing::error!(error = %err, "get_stats failed");
        StatusCode::INTERNAL_SERVER_ERROR
    })
}

async fn list_works(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<ListWorksQuery>,
) -> Result<Json<WorkListResponse>, StatusCode> {
    let viewer = state.auth.authenticate(&headers).await;
    let works = state
        .store
        .list_works(query.q.as_deref(), viewer.as_ref().map(|v| v.sub.as_str()))
        .await
        .map_err(|err| {
            tracing::error!(error = %err, "list_works failed");
            StatusCode::INTERNAL_SERVER_ERROR
        })?;
    Ok(Json(WorkListResponse { works }))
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
    let summary = state
        .store
        .resolve_or_create(req, viewer.as_ref().map(|v| v.sub.as_str()))
        .await
        .map_err(|err| {
            tracing::error!(error = %err, "resolve_work failed");
            StatusCode::INTERNAL_SERVER_ERROR
        })?;
    Ok(Json(summary))
}

async fn get_work(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(work_id): Path<String>,
) -> Result<Json<WorkSummary>, StatusCode> {
    let viewer = state.auth.authenticate(&headers).await;
    state
        .store
        .get_work(&work_id, viewer.as_ref().map(|v| v.sub.as_str()))
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
        .map(Json)
        .ok_or(StatusCode::NOT_FOUND)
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
    Path(work_id): Path<String>,
) -> Result<Json<ReviewsResponse>, StatusCode> {
    state
        .store
        .list_reviews(&work_id)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
        .map(|reviews| Json(ReviewsResponse { reviews }))
        .ok_or(StatusCode::NOT_FOUND)
}

async fn list_chapter_counts(
    State(state): State<AppState>,
    Path(work_id): Path<String>,
) -> Result<Json<ChapterCountsResponse>, StatusCode> {
    state
        .store
        .list_chapter_counts(&work_id)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
        .map(|counts| Json(ChapterCountsResponse { counts }))
        .ok_or(StatusCode::NOT_FOUND)
}

async fn list_comments(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(work_id): Path<String>,
    Query(query): Query<ListCommentsQuery>,
) -> Result<Json<CommentsResponse>, StatusCode> {
    let viewer = state.auth.authenticate(&headers).await;
    state
        .store
        .list_comments(
            &work_id,
            query.chapter,
            query.sort,
            viewer.as_ref().map(|v| v.sub.as_str()),
        )
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
        .map(|comments| Json(CommentsResponse { comments }))
        .ok_or(StatusCode::NOT_FOUND)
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::auth::OidcConfig;
    use axum::body::Body;
    use axum::http::Request;
    use http_body_util::BodyExt;
    use tower::ServiceExt;

    #[tokio::test]
    async fn cors_allows_only_the_configured_origins() {
        let app: Router = Router::new()
            .route("/", get(|| async {}))
            .layer(cors_layer(Some(
                "https://msync.glcode.id, https://msync-app.glcode.id".into(),
            )));
        for (origin, allowed) in [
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
        let app = build_router(AppState {
            store: Arc::new(CatalogBackend::memory()),
            auth: AuthVerifier::new(OidcConfig::dev_only()),
            rate_limiter: WriteRateLimiter::default(),
        });

        let resolve_1 = Request::builder()
            .method("POST")
            .uri("/v1/works/resolve")
            .header("content-type", "application/json")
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
            allow_dev_bearer: false,
        };
        let app = build_router(AppState {
            store: Arc::new(CatalogBackend::memory()),
            auth: AuthVerifier::new(strict_cfg),
            rate_limiter: WriteRateLimiter::default(),
        });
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
        let app = build_router(AppState {
            store: Arc::new(CatalogBackend::memory()),
            auth: AuthVerifier::new(OidcConfig::dev_only()),
            rate_limiter: WriteRateLimiter::default(),
        });

        let resolve_req = Request::builder()
            .method("POST")
            .uri("/v1/works/resolve")
            .header("content-type", "application/json")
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
}
