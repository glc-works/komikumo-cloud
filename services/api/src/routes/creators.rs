use axum::{
    body::Bytes,
    extract::{Path, Query, State},
    http::{header, HeaderMap, StatusCode},
    response::IntoResponse,
    Json,
};
use uuid::Uuid;

use crate::creators::{
    media_url_for, CreateChapterRequest, CreateSeriesRequest, CreatorChapterSummary,
    CreatorSeriesListResponse, CreatorSeriesSummary, FollowCreatorResponse, MediaUploadResponse,
    ReportSeriesRequest, ReportSeriesResponse, UpdateSeriesRequest,
};
use crate::media::{detect_image_mime, MediaError, MAX_MEDIA_BYTES};
use crate::models::{CanonicalWorkFingerprint, ChapterMetadataInput, WorkResolveRequest};
use crate::normalize::normalize_text;

use super::{
    check_read_rate, check_write_rate, map_creator_err, rate_limited_response, AppState,
    ListCreatorSeriesQuery, MEDIA_RATE_MAX_PER_WINDOW, MEDIA_RATE_WINDOW,
};

pub(super) async fn list_creator_series(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<ListCreatorSeriesQuery>,
) -> Result<axum::response::Response, StatusCode> {
    let viewer = state.auth.authenticate(&headers).await;
    let viewer_sub = viewer.as_ref().map(|v| v.sub.as_str());
    if !check_read_rate(&state, &headers, viewer_sub) {
        return Ok(rate_limited_response());
    }
    if (query.mine || query.following) && viewer.is_none() {
        return Err(StatusCode::UNAUTHORIZED);
    }
    let sort = query.sort.as_deref().unwrap_or("latest");
    let series = state
        .creators
        .list_series(
            query.q.as_deref(),
            query.lang.as_deref(),
            query.nsfw,
            sort,
            query.mine,
            query.following,
            viewer_sub,
        )
        .await
        .map_err(map_creator_err)?;
    let cache_control = if viewer.is_some() || query.mine || query.following {
        "private, max-age=30"
    } else {
        "public, max-age=30, s-maxage=120"
    };
    Ok((
        [
            (header::CACHE_CONTROL, cache_control),
            (header::VARY, "Authorization"),
        ],
        Json(CreatorSeriesListResponse { series }),
    )
        .into_response())
}

pub(super) async fn create_creator_series(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<CreateSeriesRequest>,
) -> Result<(StatusCode, Json<CreatorSeriesSummary>), StatusCode> {
    let actor = state
        .auth
        .authenticate(&headers)
        .await
        .ok_or(StatusCode::UNAUTHORIZED)?;
    if !check_write_rate(&state, &actor.sub, "creator_series") {
        return Err(StatusCode::TOO_MANY_REQUESTS);
    }

    let norm_title = normalize_text(&req.title);
    if norm_title.is_empty() {
        return Err(StatusCode::BAD_REQUEST);
    }
    let cover_url = req
        .cover_asset_id
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .map(media_url_for);
    let work = state
        .store
        .resolve_creator_original(
            WorkResolveRequest {
                title: req.title.trim().to_string(),
                author: Some(actor.handle.clone()),
                fingerprint: CanonicalWorkFingerprint {
                    normalized_title: norm_title,
                    normalized_author: Some(normalize_text(&actor.handle)),
                    external_ids: None,
                    canonical_tags: Some(req.tags.clone()),
                },
                synopsis: Some(req.synopsis.clone()),
                status: Some(req.status.clone()),
                release_year: None,
                cover_url,
            },
            Some(&actor.sub),
        )
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    let summary = state
        .creators
        .create_series(work.work_id, &actor.sub, &actor.handle, req)
        .await
        .map_err(map_creator_err)?;
    Ok((StatusCode::CREATED, Json(summary)))
}

pub(super) async fn get_creator_series(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id_or_slug): Path<String>,
) -> Result<axum::response::Response, StatusCode> {
    let viewer = state.auth.authenticate(&headers).await;
    let viewer_sub = viewer.as_ref().map(|v| v.sub.as_str());
    if !check_read_rate(&state, &headers, viewer_sub) {
        return Ok(rate_limited_response());
    }
    let detail = state
        .creators
        .get_series_detail(&id_or_slug, viewer_sub)
        .await
        .map_err(map_creator_err)?;
    Ok(Json(detail).into_response())
}

pub(super) async fn update_creator_series(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(series_id): Path<String>,
    Json(req): Json<UpdateSeriesRequest>,
) -> Result<Json<CreatorSeriesSummary>, StatusCode> {
    let actor = state
        .auth
        .authenticate(&headers)
        .await
        .ok_or(StatusCode::UNAUTHORIZED)?;
    if !check_write_rate(&state, &actor.sub, "creator_series") {
        return Err(StatusCode::TOO_MANY_REQUESTS);
    }
    let summary = state
        .creators
        .update_series(&series_id, &actor.sub, req)
        .await
        .map_err(map_creator_err)?;
    Ok(Json(summary))
}

pub(super) async fn delete_creator_series(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(series_id): Path<String>,
) -> Result<StatusCode, StatusCode> {
    let actor = state
        .auth
        .authenticate(&headers)
        .await
        .ok_or(StatusCode::UNAUTHORIZED)?;
    if !check_write_rate(&state, &actor.sub, "creator_series") {
        return Err(StatusCode::TOO_MANY_REQUESTS);
    }
    state
        .creators
        .delete_series(&series_id, &actor.sub)
        .await
        .map_err(map_creator_err)?;
    Ok(StatusCode::NO_CONTENT)
}

pub(super) async fn create_creator_chapter(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(series_id): Path<String>,
    Json(req): Json<CreateChapterRequest>,
) -> Result<(StatusCode, Json<CreatorChapterSummary>), StatusCode> {
    let actor = state
        .auth
        .authenticate(&headers)
        .await
        .ok_or(StatusCode::UNAUTHORIZED)?;
    if !check_write_rate(&state, &actor.sub, "creator_chapter") {
        return Err(StatusCode::TOO_MANY_REQUESTS);
    }
    let ch = state
        .creators
        .create_chapter(&series_id, &actor.sub, req)
        .await
        .map_err(map_creator_err)?;

    if ch.visibility == "published" {
        if let Ok(detail) = state
            .creators
            .get_series_detail(&series_id, Some(&actor.sub))
            .await
        {
            let _ = state
                .store
                .sync_work_chapters(
                    &detail.series.work_id,
                    vec![ChapterMetadataInput {
                        chapter_number: ch.chapter_number,
                        volume_number: None,
                        chapter_title: Some(ch.title.clone()),
                        published_at_ms: Some(ch.created_at_ms),
                    }],
                )
                .await;
        }
    }

    Ok((StatusCode::CREATED, Json(ch)))
}

pub(super) async fn delete_creator_chapter(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((series_id, chapter_id)): Path<(String, String)>,
) -> Result<StatusCode, StatusCode> {
    let actor = state
        .auth
        .authenticate(&headers)
        .await
        .ok_or(StatusCode::UNAUTHORIZED)?;
    if !check_write_rate(&state, &actor.sub, "creator_chapter") {
        return Err(StatusCode::TOO_MANY_REQUESTS);
    }
    state
        .creators
        .delete_chapter(&series_id, &chapter_id, &actor.sub)
        .await
        .map_err(map_creator_err)?;
    Ok(StatusCode::NO_CONTENT)
}

pub(super) async fn get_creator_chapter_pages(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(chapter_id): Path<String>,
) -> Result<axum::response::Response, StatusCode> {
    let viewer = state.auth.authenticate(&headers).await;
    let viewer_sub = viewer.as_ref().map(|v| v.sub.as_str());
    if !check_read_rate(&state, &headers, viewer_sub) {
        return Ok(rate_limited_response());
    }
    let pages = state
        .creators
        .get_chapter_pages(&chapter_id, viewer_sub)
        .await
        .map_err(map_creator_err)?;
    Ok(Json(pages).into_response())
}

pub(super) async fn upload_creator_media(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<(StatusCode, Json<MediaUploadResponse>), StatusCode> {
    let actor = state
        .auth
        .authenticate(&headers)
        .await
        .ok_or(StatusCode::UNAUTHORIZED)?;
    if !state.rate_limiter.allow(
        &format!("media:{}", actor.sub),
        MEDIA_RATE_MAX_PER_WINDOW,
        MEDIA_RATE_WINDOW,
    ) {
        return Err(StatusCode::TOO_MANY_REQUESTS);
    }
    if body.is_empty() {
        return Err(StatusCode::BAD_REQUEST);
    }
    if body.len() > MAX_MEDIA_BYTES {
        return Err(StatusCode::PAYLOAD_TOO_LARGE);
    }
    let mime = detect_image_mime(&body).ok_or(StatusCode::UNSUPPORTED_MEDIA_TYPE)?;
    let asset_id = format!("ast_{}", Uuid::new_v4().simple());
    let size_bytes = body.len();

    state
        .media
        .put(&asset_id, mime, body.to_vec())
        .await
        .map_err(|err| match err {
            MediaError::TooLarge => StatusCode::PAYLOAD_TOO_LARGE,
            MediaError::NotFound => StatusCode::NOT_FOUND,
            MediaError::Io => StatusCode::INTERNAL_SERVER_ERROR,
        })?;
    state
        .creators
        .record_media(&asset_id, &actor.sub, mime, size_bytes as i64)
        .await
        .map_err(map_creator_err)?;

    Ok((
        StatusCode::CREATED,
        Json(MediaUploadResponse {
            url: media_url_for(&asset_id),
            asset_id,
            content_type: mime.to_string(),
            size_bytes,
        }),
    ))
}

pub(super) async fn get_creator_media(
    State(state): State<AppState>,
    Path(asset_id): Path<String>,
) -> Result<axum::response::Response, StatusCode> {
    if let Some(cdn_url) = state.media.public_asset_url(&asset_id) {
        return Ok((
            StatusCode::FOUND,
            [
                (header::LOCATION, cdn_url),
                (header::CACHE_CONTROL, "public, max-age=86400".to_string()),
            ],
        )
            .into_response());
    }
    let (content_type, bytes) = state.media.get(&asset_id).await.map_err(|err| match err {
        MediaError::NotFound => StatusCode::NOT_FOUND,
        _ => StatusCode::INTERNAL_SERVER_ERROR,
    })?;
    Ok((
        [
            (header::CONTENT_TYPE, content_type),
            (
                header::CACHE_CONTROL,
                "public, max-age=31536000, immutable".to_string(),
            ),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff".to_string()),
        ],
        bytes,
    )
        .into_response())
}

pub(super) async fn get_catalog_cover(
    State(state): State<AppState>,
    Path(cover_id): Path<String>,
) -> Result<axum::response::Response, StatusCode> {
    if let Some(cdn_url) = state.media.public_cover_url(&cover_id) {
        return Ok((
            StatusCode::FOUND,
            [
                (header::LOCATION, cdn_url),
                (header::CACHE_CONTROL, "public, max-age=86400".to_string()),
            ],
        )
            .into_response());
    }
    let (content_type, bytes) =
        state
            .media
            .get_cover(&cover_id)
            .await
            .map_err(|err| match err {
                MediaError::NotFound => StatusCode::NOT_FOUND,
                _ => StatusCode::INTERNAL_SERVER_ERROR,
            })?;
    Ok((
        [
            (header::CONTENT_TYPE, content_type),
            (
                header::CACHE_CONTROL,
                "public, max-age=31536000, immutable".to_string(),
            ),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff".to_string()),
            (
                header::HeaderName::from_static("cross-origin-resource-policy"),
                "cross-origin".to_string(),
            ),
        ],
        bytes,
    )
        .into_response())
}

pub(super) async fn report_creator_series(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(series_id): Path<String>,
    body: Option<Json<ReportSeriesRequest>>,
) -> Result<Json<ReportSeriesResponse>, StatusCode> {
    let actor = state
        .auth
        .authenticate(&headers)
        .await
        .ok_or(StatusCode::UNAUTHORIZED)?;
    if !check_write_rate(&state, &actor.sub, "report") {
        return Err(StatusCode::TOO_MANY_REQUESTS);
    }
    let reason = body.and_then(|Json(r)| r.reason);
    let resp = state
        .creators
        .report_series(&series_id, &actor.sub, reason.as_deref())
        .await
        .map_err(map_creator_err)?;
    Ok(Json(resp))
}

pub(super) async fn toggle_follow_creator(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(series_id): Path<String>,
) -> Result<Json<FollowCreatorResponse>, StatusCode> {
    let actor = state
        .auth
        .authenticate(&headers)
        .await
        .ok_or(StatusCode::UNAUTHORIZED)?;
    if !check_write_rate(&state, &actor.sub, "creator_follow") {
        return Err(StatusCode::TOO_MANY_REQUESTS);
    }
    let resp = state
        .creators
        .toggle_follow_series(&series_id, &actor.sub)
        .await
        .map_err(map_creator_err)?;
    Ok(Json(resp))
}
