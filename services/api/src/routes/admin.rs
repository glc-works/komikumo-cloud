use axum::{
    extract::{Path, Query, State},
    http::{header, HeaderMap, StatusCode},
    response::IntoResponse,
    Json,
};

use crate::models::{AdminDeniedResponse, CanonicalWorkFingerprint, WorkResolveRequest};
use crate::proposals::WorkQuery;

use super::{
    check_read_rate, internal_error, rate_limited_response, AdminOverviewQuery,
    AdminTelemetryQuery, AppState, ADMIN_CHAPTERS_MAX_LIMIT, ADMIN_CHAPTERS_MAX_OFFSET,
    ADMIN_PROPOSALS_LIMIT, ADMIN_TELEMETRY_MAX_DAYS,
};

/// Returns the refusal to send, or `None` when the caller is on the admin allowlist.
pub(super) async fn deny_non_admin(
    state: &AppState,
    headers: &HeaderMap,
) -> Option<axum::response::Response> {
    let Some(actor) = state.auth.authenticate(headers).await else {
        return Some(StatusCode::UNAUTHORIZED.into_response());
    };
    if !check_read_rate(state, headers, Some(&actor.sub)) {
        return Some(rate_limited_response());
    }
    if state.admin.is_admin(&actor.sub) {
        return None;
    }
    Some(
        (
            StatusCode::FORBIDDEN,
            [(header::CACHE_CONTROL, "private, no-store")],
            Json(AdminDeniedResponse {
                account_id: actor.sub,
            }),
        )
            .into_response(),
    )
}

pub(super) async fn get_admin_overview(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<AdminOverviewQuery>,
) -> Result<axum::response::Response, StatusCode> {
    if let Some(denied) = deny_non_admin(&state, &headers).await {
        return Ok(denied);
    }
    let limit = q.limit.unwrap_or(25).clamp(1, ADMIN_CHAPTERS_MAX_LIMIT);
    let offset = q.offset.unwrap_or(0).min(ADMIN_CHAPTERS_MAX_OFFSET);
    let overview = state
        .store
        .admin_overview(q.sort, limit, offset)
        .await
        .map_err(|err| {
            tracing::error!(error = %err, "get_admin_overview failed");
            StatusCode::INTERNAL_SERVER_ERROR
        })?;
    Ok((
        [(header::CACHE_CONTROL, "private, no-store")],
        Json(overview),
    )
        .into_response())
}

pub(super) async fn get_admin_telemetry(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<AdminTelemetryQuery>,
) -> axum::response::Response {
    if let Some(denied) = deny_non_admin(&state, &headers).await {
        return denied;
    }
    let days = q.days.unwrap_or(30).clamp(1, ADMIN_TELEMETRY_MAX_DAYS);
    (
        [(header::CACHE_CONTROL, "private, no-store")],
        Json(state.admin.telemetry(days).await),
    )
        .into_response()
}

pub(super) async fn list_admin_proposals(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<axum::response::Response, StatusCode> {
    if let Some(denied) = deny_non_admin(&state, &headers).await {
        return Ok(denied);
    }
    let proposals = state
        .store
        .list_proposals(ADMIN_PROPOSALS_LIMIT)
        .await
        .map_err(internal_error("list_proposals"))?;
    Ok((
        [(header::CACHE_CONTROL, "private, no-store")],
        Json(proposals),
    )
        .into_response())
}

pub(super) async fn approve_proposal(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(proposal_id): Path<String>,
) -> Result<axum::response::Response, StatusCode> {
    if let Some(denied) = deny_non_admin(&state, &headers).await {
        return Ok(denied);
    }
    let proposal = state
        .store
        .get_proposal(&proposal_id)
        .await
        .map_err(internal_error("get_proposal"))?
        .ok_or(StatusCode::NOT_FOUND)?;
    let changes = proposal.changes;

    let work_id = match proposal.work_id {
        Some(work_id) => work_id,
        None => {
            let title = changes.titles.first().cloned().unwrap_or_default();
            let req = WorkResolveRequest {
                fingerprint: CanonicalWorkFingerprint {
                    external_ids: changes.external_ids.clone(),
                    ..Default::default()
                },
                title,
                author: changes.author.clone(),
                synopsis: None,
                status: None,
                release_year: None,
                cover_url: None,
            };
            let found = state
                .store
                .find_work(&WorkQuery::from_request(&req))
                .await
                .map_err(internal_error("find_work"))?;
            if found.is_some_and(|m| !m.agrees) {
                return Err(StatusCode::CONFLICT);
            }
            state
                .store
                .resolve_or_create(req, None)
                .await
                .map_err(internal_error("approve_proposal resolve"))?
                .work_id
        }
    };
    state
        .store
        .apply_proposal(&proposal_id, &work_id, &changes)
        .await
        .map_err(internal_error("apply_proposal"))?;
    Ok(StatusCode::NO_CONTENT.into_response())
}

pub(super) async fn reject_proposal(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(proposal_id): Path<String>,
) -> Result<axum::response::Response, StatusCode> {
    if let Some(denied) = deny_non_admin(&state, &headers).await {
        return Ok(denied);
    }
    let rejected = state
        .store
        .reject_proposal(&proposal_id)
        .await
        .map_err(internal_error("reject_proposal"))?;
    Ok(if rejected {
        StatusCode::NO_CONTENT
    } else {
        StatusCode::NOT_FOUND
    }
    .into_response())
}
