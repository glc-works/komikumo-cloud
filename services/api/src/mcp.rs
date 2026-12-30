use std::sync::Arc;

use axum::{
    body::Bytes,
    extract::{Request, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    middleware::Next,
    response::{IntoResponse, Response},
    Json,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use uuid::Uuid;

use crate::auth::ActorIdentity;
use crate::creators::{
    media_url_for, CreateChapterRequest, CreateSeriesRequest, CreatorError,
    CreatorSeriesListResponse, MediaUploadResponse, UpdateSeriesRequest,
};
use crate::media::{detect_image_mime, MediaError, MAX_MEDIA_BYTES};
use crate::models::{
    CanonicalWorkFingerprint, ChapterMetadataInput, UserLibraryResponse, WorkListResponse,
    WorkResolveRequest,
};
use crate::normalize::normalize_text;
use crate::routes::{
    check_read_rate, check_write_rate, AppState, LIST_WORKS_AUTH_MAX_OFFSET, LIST_WORKS_MAX_LIMIT,
    MAX_SEARCH_QUERY_CHARS, MEDIA_RATE_MAX_PER_WINDOW, MEDIA_RATE_WINDOW,
};
use crate::store::ListWorksFilter;

pub const MCP_MAX_BODY_BYTES: usize = 10 * 1024 * 1024;
const DEFAULT_AUTHORIZATION_SERVER: &str = "https://account.glcode.id";
const RESOURCE_DOCUMENTATION_URL: &str = "https://komikumo.com/docs";
const SUPPORTED_PROTOCOL_VERSIONS: &[&str] =
    &["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

#[derive(Debug, Serialize)]
struct ProtectedResourceMetadata {
    resource: String,
    authorization_servers: Vec<String>,
    bearer_methods_supported: Vec<&'static str>,
    scopes_supported: Vec<&'static str>,
    resource_name: &'static str,
    resource_documentation: &'static str,
}

#[derive(Debug, Deserialize)]
struct JsonRpcRequest {
    jsonrpc: String,
    #[serde(default)]
    id: Option<Value>,
    method: String,
    #[serde(default)]
    params: Value,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SearchCatalogArgs {
    q: Option<String>,
    tag: Option<String>,
    subtag: Option<String>,
    status: Option<String>,
    format: Option<String>,
    year: Option<i16>,
    year_min: Option<i16>,
    year_max: Option<i16>,
    sort: Option<String>,
    limit: Option<usize>,
    offset: Option<usize>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ListCreatorSeriesArgs {
    q: Option<String>,
    lang: Option<String>,
    #[serde(default)]
    nsfw: bool,
    sort: Option<String>,
    #[serde(default)]
    mine: bool,
    #[serde(default)]
    following: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GetCreatorSeriesArgs {
    id_or_slug: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UploadMediaArgs {
    data_base64: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateSeriesArgs {
    series_id: String,
    title: Option<String>,
    synopsis: Option<String>,
    lang: Option<String>,
    status: Option<String>,
    tags: Option<Vec<String>>,
    cover_asset_id: Option<String>,
    support_url: Option<String>,
    is_nsfw: Option<bool>,
    visibility: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PublishChapterArgs {
    series_id: String,
    chapter_number: f64,
    title: String,
    page_asset_ids: Vec<String>,
    #[serde(default)]
    original_work_attested: bool,
    #[serde(default = "default_published_visibility")]
    visibility: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DeleteChapterArgs {
    series_id: String,
    chapter_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ListMyLibraryArgs {
    status: Option<String>,
}

fn default_published_visibility() -> String {
    "published".to_string()
}

fn authorization_server_issuer(state: &AppState) -> String {
    state
        .auth
        .oidc_issuer()
        .map(|s| s.trim_end_matches('/').to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| DEFAULT_AUTHORIZATION_SERVER.to_string())
}

fn unauthorized_mcp_response(state: &AppState) -> Response {
    let resource = state.auth.mcp_resource();
    let origin = resource.trim_end_matches("/mcp");
    let challenge = format!(
        "Bearer resource_metadata=\"{origin}/.well-known/oauth-protected-resource/mcp\", scope=\"openid profile\""
    );
    let mut res = (
        StatusCode::UNAUTHORIZED,
        Json(json!({
            "error": "unauthorized",
            "message": "Sign in with GLC ID via OAuth 2.1 to access Komikumo MCP."
        })),
    )
        .into_response();
    if let Ok(val) = HeaderValue::from_str(&challenge) {
        res.headers_mut().insert(header::WWW_AUTHENTICATE, val);
    }
    res.headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    res
}

pub async fn oauth_protected_resource_metadata(State(state): State<AppState>) -> Response {
    let body = ProtectedResourceMetadata {
        resource: state.auth.mcp_resource().to_string(),
        authorization_servers: vec![authorization_server_issuer(&state)],
        bearer_methods_supported: vec!["header"],
        scopes_supported: vec!["openid", "profile"],
        resource_name: "Komikumo MCP",
        resource_documentation: RESOURCE_DOCUMENTATION_URL,
    };
    ([(header::CACHE_CONTROL, "public, max-age=300")], Json(body)).into_response()
}

pub async fn mcp_method_not_allowed(State(state): State<AppState>, headers: HeaderMap) -> Response {
    if state.auth.authenticate_mcp(&headers).await.is_none() {
        return unauthorized_mcp_response(&state);
    }
    (
        StatusCode::METHOD_NOT_ALLOWED,
        [
            (header::ALLOW, "POST, OPTIONS"),
            (header::CACHE_CONTROL, "no-store"),
        ],
    )
        .into_response()
}

pub async fn handle_mcp_post(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    let Some(actor) = state.auth.authenticate_mcp(&headers).await else {
        return unauthorized_mcp_response(&state);
    };
    if !check_read_rate(&state, &headers, Some(&actor.sub)) {
        return (
            StatusCode::TOO_MANY_REQUESTS,
            [
                (header::RETRY_AFTER, "60"),
                (header::CACHE_CONTROL, "no-store"),
            ],
        )
            .into_response();
    }

    let req: JsonRpcRequest = match serde_json::from_slice(&body) {
        Ok(r) => r,
        Err(_) => {
            return jsonrpc_error_response(
                StatusCode::BAD_REQUEST,
                Value::Null,
                -32700,
                "Parse error: request body must be valid JSON-RPC 2.0.",
            );
        }
    };

    if req.jsonrpc != "2.0" || req.method.trim().is_empty() {
        return jsonrpc_error_response(
            StatusCode::BAD_REQUEST,
            req.id.unwrap_or(Value::Null),
            -32600,
            "Invalid Request: jsonrpc must be \"2.0\" and method is required.",
        );
    }

    if req.method != "initialize" && !has_supported_protocol_version(&headers) {
        return jsonrpc_error_response(
            StatusCode::BAD_REQUEST,
            req.id.unwrap_or(Value::Null),
            -32600,
            "Invalid Request: unsupported MCP-Protocol-Version header.",
        );
    }

    // Notifications (no id) receive 202 Accepted with an empty body per MCP Streamable HTTP.
    let Some(id) = req.id else {
        return (StatusCode::ACCEPTED, [(header::CACHE_CONTROL, "no-store")]).into_response();
    };

    match req.method.as_str() {
        "initialize" => {
            let requested = req.params.get("protocolVersion").and_then(Value::as_str);
            let negotiated = negotiate_protocol_version(requested);
            jsonrpc_ok_response(
                id,
                json!({
                    "protocolVersion": negotiated,
                    "capabilities": {
                        "tools": {
                            "listChanged": false
                        }
                    },
                    "serverInfo": {
                        "name": "komikumo-mcp",
                        "title": "Komikumo MCP",
                        "version": env!("CARGO_PKG_VERSION")
                    },
                    "instructions": "Authenticated with your GLC ID account. Upload cover and page images with komikumo_upload_media first, then pass the returned assetId values into komikumo_create_series or komikumo_publish_chapter. Set originalWorkAttested=true only for original works you have rights to publish."
                }),
            )
        }
        "ping" => jsonrpc_ok_response(id, json!({})),
        "tools/list" => jsonrpc_ok_response(id, json!({ "tools": tool_definitions() })),
        "tools/call" => {
            let Some(name) = req.params.get("name").and_then(Value::as_str) else {
                return jsonrpc_error_response(
                    StatusCode::OK,
                    id,
                    -32602,
                    "Invalid params: tools/call requires a string 'name'.",
                );
            };
            let args = req
                .params
                .get("arguments")
                .cloned()
                .unwrap_or_else(|| json!({}));
            if !args.is_object() {
                return jsonrpc_error_response(
                    StatusCode::OK,
                    id,
                    -32602,
                    "Invalid params: 'arguments' must be a JSON object.",
                );
            }
            match dispatch_tool(&state, &actor, name, args).await {
                ToolDispatch::Ok(result) => jsonrpc_ok_response(id, tool_ok_payload(result)),
                ToolDispatch::ToolError(message) => {
                    jsonrpc_ok_response(id, tool_error_payload(&message))
                }
                ToolDispatch::UnknownTool(unknown) => jsonrpc_error_response(
                    StatusCode::OK,
                    id,
                    -32602,
                    &format!("Unknown tool: {unknown}"),
                ),
            }
        }
        other => jsonrpc_error_response(
            StatusCode::OK,
            id,
            -32601,
            &format!("Method not found: {other}"),
        ),
    }
}

/// Clients that predate the header leave it out, and the spec has servers accept that.
fn has_supported_protocol_version(headers: &HeaderMap) -> bool {
    headers.get("mcp-protocol-version").is_none_or(|value| {
        SUPPORTED_PROTOCOL_VERSIONS
            .iter()
            .any(|supported| value.as_bytes() == supported.as_bytes())
    })
}

/// Rejects browser pages outside the CORS allowlist. Clients that aren't browsers send no Origin.
pub async fn check_origin(
    State(allowed): State<Arc<[HeaderValue]>>,
    req: Request,
    next: Next,
) -> Response {
    let origin = req.headers().get(header::ORIGIN);
    if !allowed.is_empty() && origin.is_some_and(|origin| !allowed.contains(origin)) {
        return jsonrpc_error_response(
            StatusCode::FORBIDDEN,
            Value::Null,
            -32600,
            "Forbidden: this Origin may not call Komikumo MCP.",
        );
    }
    next.run(req).await
}

fn negotiate_protocol_version(requested: Option<&str>) -> &'static str {
    if let Some(req) = requested {
        if let Some(&matched) = SUPPORTED_PROTOCOL_VERSIONS.iter().find(|&&v| v == req) {
            return matched;
        }
    }
    SUPPORTED_PROTOCOL_VERSIONS[0]
}

fn jsonrpc_ok_response(id: Value, result: Value) -> Response {
    (
        StatusCode::OK,
        [(header::CACHE_CONTROL, "no-store")],
        Json(json!({
            "jsonrpc": "2.0",
            "id": id,
            "result": result,
        })),
    )
        .into_response()
}

fn jsonrpc_error_response(status: StatusCode, id: Value, code: i32, message: &str) -> Response {
    (
        status,
        [(header::CACHE_CONTROL, "no-store")],
        Json(json!({
            "jsonrpc": "2.0",
            "id": id,
            "error": {
                "code": code,
                "message": message,
            }
        })),
    )
        .into_response()
}

fn tool_ok_payload(structured: Value) -> Value {
    let text = serde_json::to_string_pretty(&structured).unwrap_or_else(|_| "{}".to_string());
    json!({
        "content": [
            {
                "type": "text",
                "text": text
            }
        ],
        "structuredContent": structured,
        "isError": false
    })
}

fn tool_error_payload(message: &str) -> Value {
    json!({
        "content": [
            {
                "type": "text",
                "text": message
            }
        ],
        "isError": true
    })
}

enum ToolDispatch {
    Ok(Value),
    ToolError(String),
    UnknownTool(String),
}

fn map_creator_error_message(err: CreatorError) -> String {
    match err {
        CreatorError::BadRequest(msg) => format!("Invalid creator request: {msg}"),
        CreatorError::Forbidden => "Forbidden: you do not own this series or media asset.".into(),
        CreatorError::NotFound => "Not found: requested series or chapter does not exist.".into(),
        CreatorError::Db => "Internal error while saving creator data.".into(),
    }
}

async fn dispatch_tool(
    state: &AppState,
    actor: &ActorIdentity,
    name: &str,
    args: Value,
) -> ToolDispatch {
    match name {
        "komikumo_whoami" => ToolDispatch::Ok(json!({
            "sub": actor.sub,
            "handle": actor.handle,
        })),
        "komikumo_search_catalog" => {
            let parsed: SearchCatalogArgs = match serde_json::from_value(args) {
                Ok(a) => a,
                Err(err) => return ToolDispatch::ToolError(format!("Invalid arguments: {err}")),
            };
            let offset = parsed.offset.unwrap_or(0);
            if offset > LIST_WORKS_AUTH_MAX_OFFSET {
                return ToolDispatch::ToolError(format!(
                    "offset exceeds maximum allowed ({LIST_WORKS_AUTH_MAX_OFFSET})."
                ));
            }
            let capped_q = parsed
                .q
                .as_deref()
                .map(|s| s.chars().take(MAX_SEARCH_QUERY_CHARS).collect::<String>());
            let filter = ListWorksFilter {
                query: capped_q.as_deref(),
                tag: parsed.tag.as_deref(),
                subtag: parsed.subtag.as_deref(),
                status: parsed.status.as_deref(),
                format: parsed.format.as_deref(),
                year: parsed.year,
                year_min: parsed.year_min,
                year_max: parsed.year_max,
                sort: parsed.sort.as_deref(),
                limit: parsed.limit.unwrap_or(20).clamp(1, LIST_WORKS_MAX_LIMIT),
                offset,
            };
            match state.store.list_works(&filter, Some(&actor.sub)).await {
                Ok(works) => match serde_json::to_value(WorkListResponse { works }) {
                    Ok(v) => ToolDispatch::Ok(v),
                    Err(_) => {
                        ToolDispatch::ToolError("Failed to serialize catalog results.".into())
                    }
                },
                Err(err) => {
                    tracing::error!(error = %err, "MCP komikumo_search_catalog failed");
                    ToolDispatch::ToolError("Failed to query catalog.".into())
                }
            }
        }
        "komikumo_list_creator_series" => {
            let parsed: ListCreatorSeriesArgs = match serde_json::from_value(args) {
                Ok(a) => a,
                Err(err) => return ToolDispatch::ToolError(format!("Invalid arguments: {err}")),
            };
            let sort = parsed.sort.as_deref().unwrap_or("latest");
            match state
                .creators
                .list_series(
                    parsed.q.as_deref(),
                    parsed.lang.as_deref(),
                    parsed.nsfw,
                    sort,
                    parsed.mine,
                    parsed.following,
                    Some(&actor.sub),
                )
                .await
            {
                Ok(series) => match serde_json::to_value(CreatorSeriesListResponse { series }) {
                    Ok(v) => ToolDispatch::Ok(v),
                    Err(_) => ToolDispatch::ToolError("Failed to serialize series list.".into()),
                },
                Err(err) => ToolDispatch::ToolError(map_creator_error_message(err)),
            }
        }
        "komikumo_get_creator_series" => {
            let parsed: GetCreatorSeriesArgs = match serde_json::from_value(args) {
                Ok(a) => a,
                Err(err) => return ToolDispatch::ToolError(format!("Invalid arguments: {err}")),
            };
            if parsed.id_or_slug.trim().is_empty() {
                return ToolDispatch::ToolError("idOrSlug must not be empty.".into());
            }
            match state
                .creators
                .get_series_detail(parsed.id_or_slug.trim(), Some(&actor.sub))
                .await
            {
                Ok(detail) => match serde_json::to_value(detail) {
                    Ok(v) => ToolDispatch::Ok(v),
                    Err(_) => ToolDispatch::ToolError("Failed to serialize series detail.".into()),
                },
                Err(err) => ToolDispatch::ToolError(map_creator_error_message(err)),
            }
        }
        "komikumo_upload_media" => {
            let parsed: UploadMediaArgs = match serde_json::from_value(args) {
                Ok(a) => a,
                Err(err) => return ToolDispatch::ToolError(format!("Invalid arguments: {err}")),
            };
            if !state.rate_limiter.allow(
                &format!("media:{}", actor.sub),
                MEDIA_RATE_MAX_PER_WINDOW,
                MEDIA_RATE_WINDOW,
            ) {
                return ToolDispatch::ToolError(
                    "Rate limit exceeded for media uploads. Please retry in a few minutes.".into(),
                );
            }
            let raw_bytes = match decode_base64_image(&parsed.data_base64, MAX_MEDIA_BYTES) {
                Ok(bytes) => bytes,
                Err(msg) => return ToolDispatch::ToolError(msg.to_string()),
            };
            if raw_bytes.is_empty() {
                return ToolDispatch::ToolError("Decoded image payload is empty.".into());
            }
            let Some(mime) = detect_image_mime(&raw_bytes) else {
                return ToolDispatch::ToolError(
                    "Unsupported image format. Only PNG, JPEG, WebP, and GIF images are accepted."
                        .into(),
                );
            };
            let asset_id = format!("ast_{}", Uuid::new_v4().simple());
            let size_bytes = raw_bytes.len();
            if let Err(err) = state.media.put(&asset_id, mime, raw_bytes).await {
                let msg = match err {
                    MediaError::TooLarge => "Image exceeds the 6 MiB upload limit.",
                    MediaError::NotFound => "Media asset not found.",
                    MediaError::Io => "Failed to store media asset.",
                };
                return ToolDispatch::ToolError(msg.into());
            }
            if let Err(err) = state
                .creators
                .record_media(&asset_id, &actor.sub, mime, size_bytes as i64)
                .await
            {
                return ToolDispatch::ToolError(map_creator_error_message(err));
            }
            let response = MediaUploadResponse {
                url: media_url_for(&asset_id),
                asset_id,
                content_type: mime.to_string(),
                size_bytes,
            };
            match serde_json::to_value(response) {
                Ok(v) => ToolDispatch::Ok(v),
                Err(_) => ToolDispatch::ToolError("Failed to serialize upload response.".into()),
            }
        }
        "komikumo_create_series" => {
            if !check_write_rate(state, &actor.sub, "creator_series") {
                return ToolDispatch::ToolError(
                    "Rate limit exceeded for creator writes. Please retry shortly.".into(),
                );
            }
            let req: CreateSeriesRequest = match serde_json::from_value(args) {
                Ok(r) => r,
                Err(err) => return ToolDispatch::ToolError(format!("Invalid arguments: {err}")),
            };
            if !req.original_work_attested {
                return ToolDispatch::ToolError(
                    "originalWorkAttested must be true to publish an original series.".into(),
                );
            }
            // The catalog has no visibility, so it would show a draft's title, synopsis and cover.
            if req.visibility.trim().eq_ignore_ascii_case("draft") {
                return ToolDispatch::ToolError(
                    "Draft series can't be created here yet: the public catalog would show them. \
                     Nothing was created. Draft chapters are supported."
                        .into(),
                );
            }
            let norm_title = normalize_text(&req.title);
            if norm_title.is_empty() {
                return ToolDispatch::ToolError("title must not be empty.".into());
            }
            // Checked first so a rejected series leaves no work behind in the catalog.
            if let Err(err) = state.creators.check_new_series(&actor.sub, &req).await {
                return ToolDispatch::ToolError(map_creator_error_message(err));
            }
            let cover_url = req
                .cover_asset_id
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(media_url_for);
            let work = match state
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
            {
                Ok(w) => w,
                Err(err) => {
                    tracing::error!(error = %err, "MCP komikumo_create_series resolve_creator_original failed");
                    return ToolDispatch::ToolError(
                        "Failed to create canonical work entry for series.".into(),
                    );
                }
            };
            match state
                .creators
                .create_series(work.work_id, &actor.sub, &actor.handle, req)
                .await
            {
                Ok(summary) => match serde_json::to_value(summary) {
                    Ok(v) => ToolDispatch::Ok(v),
                    Err(_) => ToolDispatch::ToolError("Failed to serialize created series.".into()),
                },
                Err(err) => ToolDispatch::ToolError(map_creator_error_message(err)),
            }
        }
        "komikumo_update_series" => {
            if !check_write_rate(state, &actor.sub, "creator_series") {
                return ToolDispatch::ToolError(
                    "Rate limit exceeded for creator writes. Please retry shortly.".into(),
                );
            }
            let parsed: UpdateSeriesArgs = match serde_json::from_value(args) {
                Ok(a) => a,
                Err(err) => return ToolDispatch::ToolError(format!("Invalid arguments: {err}")),
            };
            if parsed.series_id.trim().is_empty() {
                return ToolDispatch::ToolError("seriesId must not be empty.".into());
            }
            let req = UpdateSeriesRequest {
                title: parsed.title,
                synopsis: parsed.synopsis,
                lang: parsed.lang,
                status: parsed.status,
                tags: parsed.tags,
                cover_asset_id: parsed.cover_asset_id,
                support_url: parsed.support_url,
                is_nsfw: parsed.is_nsfw,
                visibility: parsed.visibility,
            };
            match state
                .creators
                .update_series(parsed.series_id.trim(), &actor.sub, req)
                .await
            {
                Ok(summary) => match serde_json::to_value(summary) {
                    Ok(v) => ToolDispatch::Ok(v),
                    Err(_) => ToolDispatch::ToolError("Failed to serialize updated series.".into()),
                },
                Err(err) => ToolDispatch::ToolError(map_creator_error_message(err)),
            }
        }
        "komikumo_publish_chapter" => {
            if !check_write_rate(state, &actor.sub, "creator_chapter") {
                return ToolDispatch::ToolError(
                    "Rate limit exceeded for chapter writes. Please retry shortly.".into(),
                );
            }
            let parsed: PublishChapterArgs = match serde_json::from_value(args) {
                Ok(a) => a,
                Err(err) => return ToolDispatch::ToolError(format!("Invalid arguments: {err}")),
            };
            let series_id = parsed.series_id.trim().to_string();
            if series_id.is_empty() {
                return ToolDispatch::ToolError("seriesId must not be empty.".into());
            }
            let req = CreateChapterRequest {
                chapter_number: parsed.chapter_number,
                title: parsed.title,
                page_asset_ids: parsed.page_asset_ids,
                original_work_attested: parsed.original_work_attested,
                visibility: parsed.visibility,
            };
            let ch = match state
                .creators
                .create_chapter(&series_id, &actor.sub, req)
                .await
            {
                Ok(ch) => ch,
                Err(err) => return ToolDispatch::ToolError(map_creator_error_message(err)),
            };
            let mut catalog_synced = true;
            if ch.visibility == "published" {
                catalog_synced = false;
                if let Ok(detail) = state
                    .creators
                    .get_series_detail(&series_id, Some(&actor.sub))
                    .await
                {
                    catalog_synced = state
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
                        .await
                        .is_ok_and(|synced| synced.is_some());
                }
            }
            match serde_json::to_value(ch) {
                Ok(mut v) => {
                    if !catalog_synced {
                        // The chapter exists, so an error would invite a retry that duplicates it.
                        tracing::error!(series_id, "MCP chapter published but catalog sync failed");
                        v["warning"] = json!(
                            "The chapter is published, but its catalog entry could not be updated. Do not publish it again."
                        );
                    }
                    ToolDispatch::Ok(v)
                }
                Err(_) => ToolDispatch::ToolError("Failed to serialize published chapter.".into()),
            }
        }
        "komikumo_delete_chapter" => {
            if !check_write_rate(state, &actor.sub, "creator_chapter") {
                return ToolDispatch::ToolError(
                    "Rate limit exceeded for chapter writes. Please retry shortly.".into(),
                );
            }
            let parsed: DeleteChapterArgs = match serde_json::from_value(args) {
                Ok(a) => a,
                Err(err) => return ToolDispatch::ToolError(format!("Invalid arguments: {err}")),
            };
            let series_id = parsed.series_id.trim();
            let chapter_id = parsed.chapter_id.trim();
            if series_id.is_empty() || chapter_id.is_empty() {
                return ToolDispatch::ToolError("seriesId and chapterId are required.".into());
            }
            match state
                .creators
                .delete_chapter(series_id, chapter_id, &actor.sub)
                .await
            {
                Ok(()) => ToolDispatch::Ok(json!({
                    "deleted": true,
                    "seriesId": series_id,
                    "chapterId": chapter_id,
                })),
                Err(err) => ToolDispatch::ToolError(map_creator_error_message(err)),
            }
        }
        "komikumo_list_my_library" => {
            let parsed: ListMyLibraryArgs = match serde_json::from_value(args) {
                Ok(a) => a,
                Err(err) => return ToolDispatch::ToolError(format!("Invalid arguments: {err}")),
            };
            match state
                .store
                .list_user_library(&actor.sub, parsed.status.as_deref())
                .await
            {
                Ok(entries) => match serde_json::to_value(UserLibraryResponse { entries }) {
                    Ok(v) => ToolDispatch::Ok(v),
                    Err(_) => {
                        ToolDispatch::ToolError("Failed to serialize library entries.".into())
                    }
                },
                Err(err) => {
                    tracing::error!(error = %err, "MCP komikumo_list_my_library failed");
                    ToolDispatch::ToolError("Failed to list user library.".into())
                }
            }
        }
        other => ToolDispatch::UnknownTool(other.to_string()),
    }
}

/// Strict RFC 4648 base64 decoder accepting an optional `data:image/...;base64,` URI prefix
/// and ignoring ASCII whitespace, rejecting payloads that would exceed `max_bytes`.
fn decode_base64_image(input: &str, max_bytes: usize) -> Result<Vec<u8>, &'static str> {
    let trimmed = input.trim();
    let payload = if let Some(rest) = trimmed.strip_prefix("data:") {
        let Some((meta, b64)) = rest.split_once(',') else {
            return Err("Invalid data URI: missing comma separator.");
        };
        if !meta.ends_with(";base64") {
            return Err("Invalid data URI: only base64-encoded image data URIs are supported.");
        }
        b64
    } else {
        trimmed
    };

    let mut clean: Vec<u8> = Vec::with_capacity(payload.len());
    for b in payload.bytes() {
        if b.is_ascii_whitespace() {
            continue;
        }
        clean.push(b);
    }
    if clean.is_empty() {
        return Err("dataBase64 must not be empty.");
    }
    if !clean.len().is_multiple_of(4) {
        return Err("Invalid base64 length (must be a multiple of 4).");
    }

    let padding = clean.iter().rev().take(2).filter(|&&b| b == b'=').count();
    let expected_len = (clean.len() / 4) * 3 - padding;
    if expected_len > max_bytes {
        return Err("Image exceeds the 6 MiB upload limit.");
    }

    let mut out = Vec::with_capacity(expected_len);
    for (chunk_idx, chunk) in clean.as_chunks::<4>().0.iter().enumerate() {
        let is_last = (chunk_idx + 1) * 4 == clean.len();
        let a = b64_val(chunk[0]).ok_or("Invalid base64 character.")?;
        let b = b64_val(chunk[1]).ok_or("Invalid base64 character.")?;
        let c_pad = chunk[2] == b'=';
        let d_pad = chunk[3] == b'=';

        if (c_pad || d_pad) && !is_last {
            return Err("Invalid base64 padding position.");
        }
        if c_pad && !d_pad {
            return Err("Invalid base64 padding sequence.");
        }

        out.push((a << 2) | (b >> 4));
        if !c_pad {
            let c = b64_val(chunk[2]).ok_or("Invalid base64 character.")?;
            out.push((b << 4) | (c >> 2));
            if !d_pad {
                let d = b64_val(chunk[3]).ok_or("Invalid base64 character.")?;
                out.push((c << 6) | d);
            }
        }
    }
    Ok(out)
}

fn b64_val(b: u8) -> Option<u8> {
    match b {
        b'A'..=b'Z' => Some(b - b'A'),
        b'a'..=b'z' => Some(b - b'a' + 26),
        b'0'..=b'9' => Some(b - b'0' + 52),
        b'+' => Some(62),
        b'/' => Some(63),
        _ => None,
    }
}

fn tool_definitions() -> Value {
    json!([
        {
            "name": "komikumo_whoami",
            "title": "Current GLC ID Account",
            "description": "Return the authenticated GLC ID subject and creator handle for this MCP session.",
            "inputSchema": {
                "type": "object",
                "properties": {},
                "additionalProperties": false
            },
            "annotations": {
                "readOnlyHint": true,
                "destructiveHint": false,
                "idempotentHint": true,
                "openWorldHint": false
            }
        },
        {
            "name": "komikumo_search_catalog",
            "title": "Search Komikumo Catalog",
            "description": "Search and filter works in the Komikumo canonical catalog.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "q": { "type": "string", "description": "Search query across title, author, and aliases." },
                    "tag": { "type": "string" },
                    "subtag": { "type": "string" },
                    "status": { "type": "string", "enum": ["ongoing", "completed", "hiatus", "cancelled"] },
                    "format": { "type": "string", "enum": ["manga", "manhwa", "manhua"] },
                    "year": { "type": "integer" },
                    "yearMin": { "type": "integer" },
                    "yearMax": { "type": "integer" },
                    "sort": { "type": "string", "enum": ["top_rated", "trending", "updated", "comments"], "default": "top_rated" },
                    "limit": { "type": "integer", "minimum": 1, "maximum": 60 },
                    "offset": { "type": "integer", "minimum": 0, "maximum": 10000 }
                },
                "additionalProperties": false
            },
            "annotations": {
                "readOnlyHint": true,
                "destructiveHint": false,
                "idempotentHint": true,
                "openWorldHint": false
            }
        },
        {
            "name": "komikumo_list_creator_series",
            "title": "List Creator Series",
            "description": "List published Komikumo Creators series, or pass mine=true to list all series owned by the signed-in creator (including drafts).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "q": { "type": "string" },
                    "lang": { "type": "string", "description": "Language code such as 'id' or 'en'." },
                    "nsfw": { "type": "boolean", "default": false },
                    "sort": { "type": "string", "enum": ["latest", "popular"], "default": "latest" },
                    "mine": { "type": "boolean", "default": false },
                    "following": { "type": "boolean", "default": false }
                },
                "additionalProperties": false
            },
            "annotations": {
                "readOnlyHint": true,
                "destructiveHint": false,
                "idempotentHint": true,
                "openWorldHint": false
            }
        },
        {
            "name": "komikumo_get_creator_series",
            "title": "Get Creator Series Detail",
            "description": "Fetch full metadata and chapter list for a Komikumo Creators series by seriesId or slug.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "idOrSlug": { "type": "string", "description": "Series ID (e.g. ser_...) or URL slug." }
                },
                "required": ["idOrSlug"],
                "additionalProperties": false
            },
            "annotations": {
                "readOnlyHint": true,
                "destructiveHint": false,
                "idempotentHint": true,
                "openWorldHint": false
            }
        },
        {
            "name": "komikumo_upload_media",
            "title": "Upload Creator Image",
            "description": "Upload a PNG, JPEG, WebP, or GIF image (max 6 MiB) as base64 and receive a Komikumo media assetId for use as a series cover or chapter page.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "dataBase64": {
                        "type": "string",
                        "description": "Raw base64-encoded image bytes or a data:image/...;base64,... URI."
                    }
                },
                "required": ["dataBase64"],
                "additionalProperties": false
            },
            "annotations": {
                "readOnlyHint": false,
                "destructiveHint": false,
                "idempotentHint": false,
                "openWorldHint": false
            }
        },
        {
            "name": "komikumo_create_series",
            "title": "Create Creator Series",
            "description": "Create a new original comic series in Komikumo Creators owned by the signed-in GLC ID account.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "title": { "type": "string", "minLength": 1, "maxLength": 140 },
                    "synopsis": { "type": "string", "maxLength": 2000 },
                    "lang": { "type": "string", "default": "id" },
                    "status": { "type": "string", "enum": ["ongoing", "completed", "hiatus"], "default": "ongoing" },
                    "tags": {
                        "type": "array",
                        "items": { "type": "string" },
                        "maxItems": 12
                    },
                    "coverAssetId": { "type": "string", "description": "assetId returned by komikumo_upload_media." },
                    "supportUrl": { "type": "string" },
                    "isNsfw": { "type": "boolean", "default": false },
                    "originalWorkAttested": {
                        "type": "boolean",
                        "description": "Must be true to confirm the series is an original work you have rights to publish."
                    },
                    "visibility": { "type": "string", "enum": ["published"], "default": "published" }
                },
                "required": ["title", "originalWorkAttested"],
                "additionalProperties": false
            },
            "annotations": {
                "readOnlyHint": false,
                "destructiveHint": false,
                "idempotentHint": false,
                "openWorldHint": false
            }
        },
        {
            "name": "komikumo_update_series",
            "title": "Update Creator Series",
            "description": "Update metadata, cover, tags, or visibility for a Komikumo Creators series you own.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "seriesId": { "type": "string" },
                    "title": { "type": "string", "minLength": 1, "maxLength": 140 },
                    "synopsis": { "type": "string", "maxLength": 2000 },
                    "lang": { "type": "string" },
                    "status": { "type": "string", "enum": ["ongoing", "completed", "hiatus"] },
                    "tags": {
                        "type": "array",
                        "items": { "type": "string" },
                        "maxItems": 12
                    },
                    "coverAssetId": { "type": "string" },
                    "supportUrl": { "type": "string" },
                    "isNsfw": { "type": "boolean" },
                    "visibility": { "type": "string", "enum": ["published", "draft"] }
                },
                "required": ["seriesId"],
                "additionalProperties": false
            },
            "annotations": {
                "readOnlyHint": false,
                "destructiveHint": false,
                "idempotentHint": true,
                "openWorldHint": false
            }
        },
        {
            "name": "komikumo_publish_chapter",
            "title": "Publish Creator Chapter",
            "description": "Create and publish (or save as draft) a chapter with ordered pageAssetIds on a Komikumo Creators series you own.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "seriesId": { "type": "string" },
                    "chapterNumber": { "type": "number", "minimum": 0, "maximum": 100000 },
                    "title": { "type": "string", "minLength": 1, "maxLength": 140 },
                    "pageAssetIds": {
                        "type": "array",
                        "items": { "type": "string" },
                        "minItems": 1,
                        "maxItems": 120
                    },
                    "originalWorkAttested": {
                        "type": "boolean",
                        "description": "Must be true to confirm the chapter is an original work you have rights to publish."
                    },
                    "visibility": { "type": "string", "enum": ["published", "draft"], "default": "published" }
                },
                "required": ["seriesId", "chapterNumber", "title", "pageAssetIds", "originalWorkAttested"],
                "additionalProperties": false
            },
            "annotations": {
                "readOnlyHint": false,
                "destructiveHint": false,
                "idempotentHint": false,
                "openWorldHint": false
            }
        },
        {
            "name": "komikumo_delete_chapter",
            "title": "Delete Creator Chapter",
            "description": "Permanently delete a chapter from a Komikumo Creators series you own.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "seriesId": { "type": "string" },
                    "chapterId": { "type": "string" }
                },
                "required": ["seriesId", "chapterId"],
                "additionalProperties": false
            },
            "annotations": {
                "readOnlyHint": false,
                "destructiveHint": true,
                "idempotentHint": true,
                "openWorldHint": false
            }
        },
        {
            "name": "komikumo_list_my_library",
            "title": "List My Reading Library",
            "description": "List works in the signed-in user's Komikumo reading library, optionally filtered by reading status.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "status": {
                        "type": "string",
                        "enum": ["reading", "completed", "plan_to_read", "on_hold", "dropped"]
                    }
                },
                "additionalProperties": false
            },
            "annotations": {
                "readOnlyHint": true,
                "destructiveHint": false,
                "idempotentHint": true,
                "openWorldHint": false
            }
        }
    ])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decode_base64_image_handles_raw_data_uri_and_errors() {
        // "Hello!" -> SGVsbG8h
        assert_eq!(decode_base64_image("SGVsbG8h", 64).unwrap(), b"Hello!");
        // Data URI with whitespace
        assert_eq!(
            decode_base64_image("data:image/png;base64, SGVs\nbG8= ", 64).unwrap(),
            b"Hello"
        );
        // Reject oversized before full allocation
        assert!(decode_base64_image("SGVsbG8h", 4).is_err());
        // Reject bad alphabet and invalid padding
        assert!(decode_base64_image("SGVs*G8h", 64).is_err());
        assert!(decode_base64_image("SGV=bG8h", 64).is_err());
        assert!(decode_base64_image("SGVsbG8", 64).is_err());
        assert!(decode_base64_image("data:image/png,abc", 64).is_err());
    }

    #[test]
    fn protocol_version_negotiation_echoes_supported_or_defaults_latest() {
        assert_eq!(negotiate_protocol_version(Some("2025-03-26")), "2025-03-26");
        assert_eq!(negotiate_protocol_version(Some("2025-11-25")), "2025-11-25");
        assert_eq!(negotiate_protocol_version(Some("2099-01-01")), "2025-11-25");
        assert_eq!(negotiate_protocol_version(None), "2025-11-25");
    }
}
