use axum::{
    extract::{Path, Query, State},
    http::{header, HeaderMap, StatusCode},
    response::IntoResponse,
    Json,
};
use serde::Deserialize;

use crate::models::{
    CloneListRequest, CreateUserListRequest, ReplaceUserListItemsRequest, SyncCategoriesRequest,
    SyncCategoriesResponse, UpdateUserListRequest, UpsertUserLibraryRequest, UserLibraryResponse,
};

use super::{
    check_read_rate, check_write_rate, rate_limited_response, AppState, ListUserLibraryQuery,
    MAX_SEARCH_QUERY_CHARS,
};

pub(super) async fn list_my_library(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<ListUserLibraryQuery>,
) -> Result<axum::response::Response, StatusCode> {
    let actor = state
        .auth
        .authenticate(&headers)
        .await
        .ok_or(StatusCode::UNAUTHORIZED)?;
    if !check_read_rate(&state, &headers, Some(&actor.sub)) {
        return Ok(rate_limited_response());
    }
    let entries = state
        .store
        .list_user_library(&actor.sub, q.status.as_deref())
        .await
        .map_err(|err| {
            tracing::error!(error = %err, "list_my_library failed");
            StatusCode::INTERNAL_SERVER_ERROR
        })?;
    Ok((
        [(header::CACHE_CONTROL, "private, no-store")],
        Json(UserLibraryResponse { entries }),
    )
        .into_response())
}

pub(super) async fn upsert_my_library(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(work_id): Path<String>,
    Json(req): Json<UpsertUserLibraryRequest>,
) -> Result<axum::response::Response, StatusCode> {
    let actor = state
        .auth
        .authenticate(&headers)
        .await
        .ok_or(StatusCode::UNAUTHORIZED)?;
    if !check_write_rate(&state, &actor.sub, "library") {
        return Ok(rate_limited_response());
    }
    let entry = state
        .store
        .upsert_user_library(&actor.sub, &work_id, req)
        .await
        .map_err(|err| {
            tracing::error!(error = %err, "upsert_my_library failed");
            StatusCode::INTERNAL_SERVER_ERROR
        })?
        .ok_or(StatusCode::NOT_FOUND)?;
    Ok(([(header::CACHE_CONTROL, "private, no-store")], Json(entry)).into_response())
}

pub(super) async fn delete_my_library(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(work_id): Path<String>,
) -> Result<StatusCode, StatusCode> {
    let actor = state
        .auth
        .authenticate(&headers)
        .await
        .ok_or(StatusCode::UNAUTHORIZED)?;
    if !check_write_rate(&state, &actor.sub, "library") {
        return Err(StatusCode::TOO_MANY_REQUESTS);
    }
    let deleted = state
        .store
        .delete_user_library(&actor.sub, &work_id)
        .await
        .map_err(|err| {
            tracing::error!(error = %err, "delete_my_library failed");
            StatusCode::INTERNAL_SERVER_ERROR
        })?;
    if deleted {
        Ok(StatusCode::NO_CONTENT)
    } else {
        Err(StatusCode::NOT_FOUND)
    }
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct ListPublicListsQuery {
    q: Option<String>,
    sort: Option<String>,
    include_nsfw: Option<bool>,
    limit: Option<usize>,
    offset: Option<usize>,
}

pub(super) async fn list_public_lists(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<ListPublicListsQuery>,
) -> Result<axum::response::Response, StatusCode> {
    let actor = state.auth.authenticate(&headers).await;
    let viewer_sub = actor.as_ref().map(|a| a.sub.as_str());
    if !check_read_rate(&state, &headers, viewer_sub) {
        return Ok(rate_limited_response());
    }
    let query_text =
        q.q.as_deref()
            .map(|s| {
                s.trim()
                    .chars()
                    .take(MAX_SEARCH_QUERY_CHARS)
                    .collect::<String>()
            })
            .filter(|s| !s.is_empty());
    let sort = match q.sort.as_deref() {
        Some("recent") => "recent",
        _ => "popular",
    };
    let include_nsfw = q.include_nsfw.unwrap_or(false);
    let limit = q.limit.unwrap_or(24).clamp(1, 60);
    let offset = q.offset.unwrap_or(0).min(2000);

    let res = state
        .store
        .list_public_lists(
            query_text.as_deref(),
            sort,
            include_nsfw,
            limit,
            offset,
            viewer_sub,
        )
        .await
        .map_err(|err| {
            tracing::error!(error = %err, "list_public_lists failed");
            StatusCode::INTERNAL_SERVER_ERROR
        })?;
    let cache_ctrl = if viewer_sub.is_some() {
        "private, no-store"
    } else {
        "public, max-age=30, stale-while-revalidate=60"
    };
    Ok(([(header::CACHE_CONTROL, cache_ctrl)], Json(res)).into_response())
}

pub(super) async fn get_user_list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id_or_slug): Path<String>,
) -> Result<axum::response::Response, StatusCode> {
    let actor = state.auth.authenticate(&headers).await;
    let viewer_sub = actor.as_ref().map(|a| a.sub.as_str());
    if !check_read_rate(&state, &headers, viewer_sub) {
        return Ok(rate_limited_response());
    }
    let detail = state
        .store
        .get_user_list(&id_or_slug, viewer_sub)
        .await
        .map_err(|err| {
            tracing::error!(error = %err, "get_user_list failed");
            StatusCode::INTERNAL_SERVER_ERROR
        })?
        .ok_or(StatusCode::NOT_FOUND)?;
    let cache_ctrl = if detail.list.visibility == "public" && viewer_sub.is_none() {
        "public, max-age=30, stale-while-revalidate=60"
    } else {
        "private, no-store"
    };
    Ok(([(header::CACHE_CONTROL, cache_ctrl)], Json(detail)).into_response())
}

pub(super) async fn list_my_lists(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<axum::response::Response, StatusCode> {
    let actor = state
        .auth
        .authenticate(&headers)
        .await
        .ok_or(StatusCode::UNAUTHORIZED)?;
    if !check_read_rate(&state, &headers, Some(&actor.sub)) {
        return Ok(rate_limited_response());
    }
    let res = state.store.list_my_lists(&actor.sub).await.map_err(|err| {
        tracing::error!(error = %err, "list_my_lists failed");
        StatusCode::INTERNAL_SERVER_ERROR
    })?;
    Ok(([(header::CACHE_CONTROL, "private, no-store")], Json(res)).into_response())
}

pub(super) async fn create_my_list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<CreateUserListRequest>,
) -> Result<axum::response::Response, StatusCode> {
    let actor = state
        .auth
        .authenticate(&headers)
        .await
        .ok_or(StatusCode::UNAUTHORIZED)?;
    if !check_write_rate(&state, &actor.sub, "lists") {
        return Ok(rate_limited_response());
    }
    let created = state
        .store
        .create_user_list(&actor.sub, &actor.handle, req)
        .await
        .map_err(|err| {
            tracing::error!(error = %err, "create_my_list failed");
            StatusCode::INTERNAL_SERVER_ERROR
        })?
        .ok_or(StatusCode::BAD_REQUEST)?;
    Ok((
        StatusCode::CREATED,
        [(header::CACHE_CONTROL, "private, no-store")],
        Json(created),
    )
        .into_response())
}

pub(super) async fn update_my_list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(list_id): Path<String>,
    Json(req): Json<UpdateUserListRequest>,
) -> Result<axum::response::Response, StatusCode> {
    let actor = state
        .auth
        .authenticate(&headers)
        .await
        .ok_or(StatusCode::UNAUTHORIZED)?;
    if !check_write_rate(&state, &actor.sub, "lists") {
        return Ok(rate_limited_response());
    }
    let updated = state
        .store
        .update_user_list(&actor.sub, &list_id, req)
        .await
        .map_err(|err| {
            tracing::error!(error = %err, "update_my_list failed");
            StatusCode::INTERNAL_SERVER_ERROR
        })?
        .ok_or(StatusCode::NOT_FOUND)?;
    Ok((
        [(header::CACHE_CONTROL, "private, no-store")],
        Json(updated),
    )
        .into_response())
}

pub(super) async fn delete_my_list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(list_id): Path<String>,
) -> Result<StatusCode, StatusCode> {
    let actor = state
        .auth
        .authenticate(&headers)
        .await
        .ok_or(StatusCode::UNAUTHORIZED)?;
    if !check_write_rate(&state, &actor.sub, "lists") {
        return Err(StatusCode::TOO_MANY_REQUESTS);
    }
    let deleted = state
        .store
        .delete_user_list(&actor.sub, &list_id)
        .await
        .map_err(|err| {
            tracing::error!(error = %err, "delete_my_list failed");
            StatusCode::INTERNAL_SERVER_ERROR
        })?;
    if deleted {
        Ok(StatusCode::NO_CONTENT)
    } else {
        Err(StatusCode::NOT_FOUND)
    }
}

pub(super) async fn replace_my_list_items(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(list_id): Path<String>,
    Json(req): Json<ReplaceUserListItemsRequest>,
) -> Result<axum::response::Response, StatusCode> {
    let actor = state
        .auth
        .authenticate(&headers)
        .await
        .ok_or(StatusCode::UNAUTHORIZED)?;
    if !check_write_rate(&state, &actor.sub, "lists") {
        return Ok(rate_limited_response());
    }
    let detail = state
        .store
        .replace_user_list_items(&actor.sub, &list_id, req.items)
        .await
        .map_err(|err| {
            tracing::error!(error = %err, "replace_my_list_items failed");
            StatusCode::INTERNAL_SERVER_ERROR
        })?
        .ok_or(StatusCode::NOT_FOUND)?;
    Ok(([(header::CACHE_CONTROL, "private, no-store")], Json(detail)).into_response())
}

pub(super) async fn sync_my_category_lists(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<SyncCategoriesRequest>,
) -> Result<axum::response::Response, StatusCode> {
    let actor = state
        .auth
        .authenticate(&headers)
        .await
        .ok_or(StatusCode::UNAUTHORIZED)?;
    if !check_write_rate(&state, &actor.sub, "lists") {
        return Ok(rate_limited_response());
    }
    let lists = state
        .store
        .sync_category_lists(&actor.sub, &actor.handle, req.categories)
        .await
        .map_err(|err| {
            tracing::error!(error = %err, "sync_my_category_lists failed");
            StatusCode::INTERNAL_SERVER_ERROR
        })?;
    Ok((
        [(header::CACHE_CONTROL, "private, no-store")],
        Json(SyncCategoriesResponse { lists }),
    )
        .into_response())
}

pub(super) async fn toggle_follow_list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id_or_slug): Path<String>,
) -> Result<axum::response::Response, StatusCode> {
    let actor = state
        .auth
        .authenticate(&headers)
        .await
        .ok_or(StatusCode::UNAUTHORIZED)?;
    if !check_write_rate(&state, &actor.sub, "lists") {
        return Ok(rate_limited_response());
    }
    let res = state
        .store
        .toggle_follow_list(&id_or_slug, &actor.sub)
        .await
        .map_err(|err| {
            tracing::error!(error = %err, "toggle_follow_list failed");
            StatusCode::INTERNAL_SERVER_ERROR
        })?
        .ok_or(StatusCode::NOT_FOUND)?;
    Ok(([(header::CACHE_CONTROL, "private, no-store")], Json(res)).into_response())
}

pub(super) async fn clone_user_list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id_or_slug): Path<String>,
    body: Option<Json<CloneListRequest>>,
) -> Result<axum::response::Response, StatusCode> {
    let actor = state
        .auth
        .authenticate(&headers)
        .await
        .ok_or(StatusCode::UNAUTHORIZED)?;
    if !check_write_rate(&state, &actor.sub, "lists") {
        return Ok(rate_limited_response());
    }
    let req = body.map(|b| b.0).unwrap_or_default();
    let res = state
        .store
        .clone_list(&id_or_slug, &actor.sub, &actor.handle, req)
        .await
        .map_err(|err| {
            tracing::error!(error = %err, "clone_user_list failed");
            StatusCode::INTERNAL_SERVER_ERROR
        })?
        .ok_or(StatusCode::NOT_FOUND)?;
    Ok((
        StatusCode::CREATED,
        [(header::CACHE_CONTROL, "private, no-store")],
        Json(res),
    )
        .into_response())
}
