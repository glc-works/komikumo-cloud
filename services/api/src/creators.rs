use std::collections::{HashMap, HashSet};
use std::sync::RwLock;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use sqlx::{PgPool, Row};
use uuid::Uuid;

use crate::store::sanitize_chapter_number;
use crate::store::AUTO_HIDE_REPORT_THRESHOLD;

pub const MAX_SERIES_TITLE_CHARS: usize = 140;
pub const MAX_SYNOPSIS_CHARS: usize = 2000;
pub const MAX_CHAPTER_TITLE_CHARS: usize = 140;
pub const MAX_PAGES_PER_CHAPTER: usize = 120;
pub const MAX_TAGS_PER_SERIES: usize = 12;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CreatorError {
    BadRequest(&'static str),
    Forbidden,
    NotFound,
    Db,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateSeriesRequest {
    pub title: String,
    #[serde(default)]
    pub synopsis: String,
    #[serde(default = "default_lang")]
    pub lang: String,
    #[serde(default = "default_status")]
    pub status: String,
    #[serde(default)]
    pub tags: Vec<String>,
    pub cover_asset_id: Option<String>,
    #[serde(default)]
    pub support_url: Option<String>,
    #[serde(default)]
    pub is_nsfw: bool,
    #[serde(default)]
    pub original_work_attested: bool,
    #[serde(default = "default_visibility")]
    pub visibility: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateSeriesRequest {
    pub title: Option<String>,
    pub synopsis: Option<String>,
    pub lang: Option<String>,
    pub status: Option<String>,
    pub tags: Option<Vec<String>>,
    pub cover_asset_id: Option<String>,
    pub support_url: Option<String>,
    pub is_nsfw: Option<bool>,
    pub visibility: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateChapterRequest {
    pub chapter_number: f64,
    pub title: String,
    pub page_asset_ids: Vec<String>,
    #[serde(default)]
    pub original_work_attested: bool,
    #[serde(default = "default_visibility")]
    pub visibility: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReportSeriesRequest {
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreatorSeriesSummary {
    pub series_id: String,
    pub slug: String,
    pub work_id: String,
    pub author_handle: String,
    pub title: String,
    pub synopsis: String,
    pub lang: String,
    pub status: String,
    pub tags: Vec<String>,
    pub cover_url: Option<String>,
    #[serde(default)]
    pub support_url: Option<String>,
    pub is_nsfw: bool,
    pub visibility: String,
    pub chapter_count: usize,
    pub read_count: i64,
    #[serde(default)]
    pub follower_count: usize,
    #[serde(default)]
    pub viewer_following: bool,
    pub is_owner: bool,
    pub created_at_ms: i64,
    pub updated_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FollowCreatorResponse {
    pub series_id: String,
    pub author_handle: String,
    pub following: bool,
    pub follower_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreatorChapterSummary {
    pub chapter_id: String,
    pub series_id: String,
    pub chapter_number: f64,
    pub title: String,
    pub page_count: usize,
    pub visibility: String,
    pub created_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreatorSeriesDetailResponse {
    pub series: CreatorSeriesSummary,
    pub chapters: Vec<CreatorChapterSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreatorSeriesListResponse {
    pub series: Vec<CreatorSeriesSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreatorChapterPagesResponse {
    pub chapter_id: String,
    pub series_id: String,
    pub chapter_number: f64,
    pub title: String,
    pub page_urls: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaUploadResponse {
    pub asset_id: String,
    pub url: String,
    pub content_type: String,
    pub size_bytes: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReportSeriesResponse {
    pub series_id: String,
    pub reported: bool,
    pub taken_down: bool,
}

fn default_lang() -> String {
    "id".to_string()
}

fn default_status() -> String {
    "ongoing".to_string()
}

fn default_visibility() -> String {
    "published".to_string()
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as i64
}

pub fn media_url_for(asset_id: &str) -> String {
    format!("/v1/creators/media/{asset_id}")
}

pub fn slugify_series_title(title: &str) -> String {
    let mut base = String::new();
    let mut prev_dash = false;
    for ch in title.trim().to_lowercase().chars() {
        if ch.is_ascii_alphanumeric() {
            base.push(ch);
            prev_dash = false;
        } else if !prev_dash && !base.is_empty() {
            base.push('-');
            prev_dash = true;
        }
        if base.len() >= 48 {
            break;
        }
    }
    let trimmed = base.trim_matches('-');
    let stem = if trimmed.is_empty() {
        "series"
    } else {
        trimmed
    };
    let suffix = &Uuid::new_v4().simple().to_string()[..6];
    format!("{stem}-{suffix}")
}

fn normalize_status(raw: &str) -> Result<String, CreatorError> {
    match raw.trim().to_lowercase().as_str() {
        "ongoing" | "" => Ok("ongoing".to_string()),
        "completed" => Ok("completed".to_string()),
        "hiatus" => Ok("hiatus".to_string()),
        _ => Err(CreatorError::BadRequest("invalid status")),
    }
}

fn normalize_visibility(raw: &str) -> Result<String, CreatorError> {
    match raw.trim().to_lowercase().as_str() {
        "published" | "" => Ok("published".to_string()),
        "draft" => Ok("draft".to_string()),
        _ => Err(CreatorError::BadRequest("invalid visibility")),
    }
}

fn normalize_lang(raw: &str) -> String {
    let cleaned: String = raw
        .trim()
        .to_lowercase()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-')
        .take(12)
        .collect();
    if cleaned.is_empty() {
        "id".to_string()
    } else {
        cleaned
    }
}

fn sanitize_support_url(raw: Option<&str>) -> Result<Option<String>, CreatorError> {
    let Some(val) = raw else {
        return Ok(None);
    };
    let trimmed = val.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    if trimmed.len() > 300
        || !trimmed.starts_with("https://")
        || trimmed.chars().any(char::is_whitespace)
    {
        return Err(CreatorError::BadRequest(
            "supportUrl must be a valid https:// URL",
        ));
    }
    Ok(Some(trimmed.to_string()))
}

fn clean_tags(tags: &[String]) -> Vec<String> {
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    for t in tags {
        let clean = t.trim().to_lowercase();
        if clean.is_empty() || clean.chars().count() > 32 {
            continue;
        }
        if seen.insert(clean.clone()) {
            out.push(clean);
        }
        if out.len() >= MAX_TAGS_PER_SERIES {
            break;
        }
    }
    out
}

#[derive(Debug, Clone)]
struct MemMedia {
    owner_sub: String,
}

#[derive(Debug, Clone)]
struct MemChapter {
    chapter_id: String,
    series_id: String,
    chapter_number: f64,
    title: String,
    page_asset_ids: Vec<String>,
    visibility: String,
    created_at_ms: i64,
}

#[derive(Debug, Clone)]
struct MemSeries {
    series_id: String,
    slug: String,
    work_id: String,
    owner_sub: String,
    author_handle: String,
    title: String,
    synopsis: String,
    lang: String,
    status: String,
    tags: Vec<String>,
    cover_asset_id: Option<String>,
    support_url: Option<String>,
    is_nsfw: bool,
    visibility: String,
    read_count: i64,
    created_at_ms: i64,
    updated_at_ms: i64,
    chapters: Vec<MemChapter>,
    reports: HashSet<String>,
}

#[derive(Default)]
pub(crate) struct MemCreatorState {
    media: HashMap<String, MemMedia>,
    series: HashMap<String, MemSeries>,
    follows: HashMap<String, HashSet<String>>,
}

pub enum CreatorBackend {
    Memory(RwLock<MemCreatorState>),
    Postgres(PgPool),
}

/// A cleaned `CreateSeriesRequest`.
pub struct NewSeries {
    title: String,
    synopsis: String,
    status: String,
    visibility: String,
    lang: String,
    tags: Vec<String>,
    support_url: Option<String>,
    cover_asset_id: Option<String>,
}

impl CreatorBackend {
    pub fn memory() -> Self {
        Self::Memory(RwLock::new(MemCreatorState::default()))
    }

    pub fn postgres(pool: PgPool) -> Self {
        Self::Postgres(pool)
    }

    pub async fn record_media(
        &self,
        asset_id: &str,
        owner_sub: &str,
        content_type: &str,
        size_bytes: i64,
    ) -> Result<(), CreatorError> {
        let ts = now_ms();
        match self {
            Self::Memory(lock) => {
                let mut guard = lock.write().expect("creator lock");
                guard.media.insert(
                    asset_id.to_string(),
                    MemMedia {
                        owner_sub: owner_sub.to_string(),
                    },
                );
                Ok(())
            }
            Self::Postgres(pool) => {
                sqlx::query(
                    r#"
                    INSERT INTO creator_media (asset_id, owner_sub, content_type, size_bytes, created_at_ms)
                    VALUES ($1, $2, $3, $4, $5)
                    "#,
                )
                .bind(asset_id)
                .bind(owner_sub)
                .bind(content_type)
                .bind(size_bytes)
                .bind(ts)
                .execute(pool)
                .await
                .map_err(|_| CreatorError::Db)?;
                Ok(())
            }
        }
    }

    async fn verify_media_owned(
        &self,
        asset_id: &str,
        owner_sub: &str,
    ) -> Result<bool, CreatorError> {
        match self {
            Self::Memory(lock) => {
                let guard = lock.read().expect("creator lock");
                Ok(guard
                    .media
                    .get(asset_id)
                    .is_some_and(|m| m.owner_sub == owner_sub))
            }
            Self::Postgres(pool) => {
                let row: Option<String> =
                    sqlx::query_scalar("SELECT owner_sub FROM creator_media WHERE asset_id = $1")
                        .bind(asset_id)
                        .fetch_optional(pool)
                        .await
                        .map_err(|_| CreatorError::Db)?;
                Ok(row.as_deref() == Some(owner_sub))
            }
        }
    }

    /// Everything `create_series` can reject, without writing anything.
    pub async fn check_new_series(
        &self,
        owner_sub: &str,
        req: &CreateSeriesRequest,
    ) -> Result<NewSeries, CreatorError> {
        if !req.original_work_attested {
            return Err(CreatorError::BadRequest(
                "originalWorkAttested must be true",
            ));
        }
        let title = req.title.trim().to_string();
        if title.is_empty() || title.chars().count() > MAX_SERIES_TITLE_CHARS {
            return Err(CreatorError::BadRequest("invalid title length"));
        }
        let synopsis = req.synopsis.trim().to_string();
        if synopsis.chars().count() > MAX_SYNOPSIS_CHARS {
            return Err(CreatorError::BadRequest("synopsis too long"));
        }
        let status = normalize_status(&req.status)?;
        let visibility = normalize_visibility(&req.visibility)?;
        let lang = normalize_lang(&req.lang);
        let tags = clean_tags(&req.tags);
        let support_url = sanitize_support_url(req.support_url.as_deref())?;
        let cover_asset_id = req
            .cover_asset_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);

        if let Some(ref asset_id) = cover_asset_id {
            if !self.verify_media_owned(asset_id, owner_sub).await? {
                return Err(CreatorError::BadRequest("invalid coverAssetId"));
            }
        }

        Ok(NewSeries {
            title,
            synopsis,
            status,
            visibility,
            lang,
            tags,
            support_url,
            cover_asset_id,
        })
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn create_series(
        &self,
        work_id: String,
        owner_sub: &str,
        author_handle: &str,
        req: CreateSeriesRequest,
    ) -> Result<CreatorSeriesSummary, CreatorError> {
        let NewSeries {
            title,
            synopsis,
            status,
            visibility,
            lang,
            tags,
            support_url,
            cover_asset_id,
        } = self.check_new_series(owner_sub, &req).await?;

        let series_id = format!("crs_{}", Uuid::new_v4().simple());
        let slug = slugify_series_title(&title);
        let ts = now_ms();

        let follower_count = match self {
            Self::Memory(lock) => {
                let mut guard = lock.write().expect("creator lock");
                let count = guard.follows.get(owner_sub).map_or(0, HashSet::len);
                let rec = MemSeries {
                    series_id: series_id.clone(),
                    slug: slug.clone(),
                    work_id: work_id.clone(),
                    owner_sub: owner_sub.to_string(),
                    author_handle: author_handle.to_string(),
                    title: title.clone(),
                    synopsis: synopsis.clone(),
                    lang: lang.clone(),
                    status: status.clone(),
                    tags: tags.clone(),
                    cover_asset_id: cover_asset_id.clone(),
                    support_url: support_url.clone(),
                    is_nsfw: req.is_nsfw,
                    visibility: visibility.clone(),
                    read_count: 0,
                    created_at_ms: ts,
                    updated_at_ms: ts,
                    chapters: Vec::new(),
                    reports: HashSet::new(),
                };
                guard.series.insert(series_id.clone(), rec);
                count
            }
            Self::Postgres(pool) => {
                sqlx::query(
                    r#"
                    INSERT INTO creator_series (
                        series_id, slug, work_id, owner_sub, author_handle,
                        title, synopsis, lang, status, tags, cover_asset_id,
                        support_url, is_nsfw, original_work_attested, visibility,
                        report_count, read_count, created_at_ms, updated_at_ms
                    )
                    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, TRUE, $14, 0, 0, $15, $15)
                    "#,
                )
                .bind(&series_id)
                .bind(&slug)
                .bind(&work_id)
                .bind(owner_sub)
                .bind(author_handle)
                .bind(&title)
                .bind(&synopsis)
                .bind(&lang)
                .bind(&status)
                .bind(&tags)
                .bind(cover_asset_id.as_deref())
                .bind(support_url.as_deref())
                .bind(req.is_nsfw)
                .bind(&visibility)
                .bind(ts)
                .execute(pool)
                .await
                .map_err(|_| CreatorError::Db)?;

                let count: i64 = sqlx::query_scalar(
                    "SELECT COUNT(*) FROM creator_follows WHERE creator_sub = $1",
                )
                .bind(owner_sub)
                .fetch_one(pool)
                .await
                .map_err(|_| CreatorError::Db)?;
                count.max(0) as usize
            }
        };

        Ok(CreatorSeriesSummary {
            series_id,
            slug,
            work_id,
            author_handle: author_handle.to_string(),
            title,
            synopsis,
            lang,
            status,
            tags,
            cover_url: cover_asset_id.as_deref().map(media_url_for),
            support_url,
            is_nsfw: req.is_nsfw,
            visibility,
            chapter_count: 0,
            read_count: 0,
            follower_count,
            viewer_following: false,
            is_owner: true,
            created_at_ms: ts,
            updated_at_ms: ts,
        })
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn list_series(
        &self,
        query: Option<&str>,
        lang: Option<&str>,
        allow_nsfw: bool,
        sort: &str,
        mine_only: bool,
        following_only: bool,
        viewer_sub: Option<&str>,
    ) -> Result<Vec<CreatorSeriesSummary>, CreatorError> {
        let q = query
            .map(|s| s.trim().to_lowercase())
            .filter(|s| !s.is_empty());
        let lang_filter = lang
            .map(|s| s.trim().to_lowercase())
            .filter(|s| !s.is_empty() && s != "all");

        match self {
            Self::Memory(lock) => {
                let guard = lock.read().expect("creator lock");
                let mut items: Vec<CreatorSeriesSummary> = guard
                    .series
                    .values()
                    .filter(|s| {
                        if mine_only {
                            return viewer_sub.is_some_and(|v| v == s.owner_sub);
                        }
                        if s.visibility != "published" {
                            return false;
                        }
                        if s.is_nsfw && !allow_nsfw {
                            return false;
                        }
                        if following_only {
                            let is_following = viewer_sub.is_some_and(|v| {
                                guard
                                    .follows
                                    .get(&s.owner_sub)
                                    .is_some_and(|followers| followers.contains(v))
                            });
                            if !is_following {
                                return false;
                            }
                        }
                        true
                    })
                    .filter(|s| {
                        if let Some(ref lf) = lang_filter {
                            if &s.lang != lf {
                                return false;
                            }
                        }
                        if let Some(ref needle) = q {
                            let hit = s.title.to_lowercase().contains(needle)
                                || s.author_handle.to_lowercase().contains(needle)
                                || s.synopsis.to_lowercase().contains(needle)
                                || s.tags.iter().any(|t| t.contains(needle));
                            if !hit {
                                return false;
                            }
                        }
                        true
                    })
                    .map(|s| {
                        let is_owner = viewer_sub.is_some_and(|v| v == s.owner_sub);
                        let ch_count = s
                            .chapters
                            .iter()
                            .filter(|c| is_owner || c.visibility == "published")
                            .count();
                        let followers = guard.follows.get(&s.owner_sub);
                        let follower_count = followers.map_or(0, HashSet::len);
                        let viewer_following = viewer_sub
                            .is_some_and(|v| followers.is_some_and(|set| set.contains(v)));
                        CreatorSeriesSummary {
                            series_id: s.series_id.clone(),
                            slug: s.slug.clone(),
                            work_id: s.work_id.clone(),
                            author_handle: s.author_handle.clone(),
                            title: s.title.clone(),
                            synopsis: s.synopsis.clone(),
                            lang: s.lang.clone(),
                            status: s.status.clone(),
                            tags: s.tags.clone(),
                            cover_url: s.cover_asset_id.as_deref().map(media_url_for),
                            support_url: s.support_url.clone(),
                            is_nsfw: s.is_nsfw,
                            visibility: s.visibility.clone(),
                            chapter_count: ch_count,
                            read_count: s.read_count,
                            follower_count,
                            viewer_following,
                            is_owner,
                            created_at_ms: s.created_at_ms,
                            updated_at_ms: s.updated_at_ms,
                        }
                    })
                    .collect();

                if sort == "popular" {
                    items.sort_by(|a, b| {
                        b.read_count
                            .cmp(&a.read_count)
                            .then_with(|| b.updated_at_ms.cmp(&a.updated_at_ms))
                    });
                } else {
                    items.sort_by_key(|a| std::cmp::Reverse(a.updated_at_ms));
                }
                Ok(items)
            }
            Self::Postgres(pool) => {
                let order_sql = if sort == "popular" {
                    "s.read_count DESC, s.updated_at_ms DESC"
                } else {
                    "s.updated_at_ms DESC"
                };
                let sql = format!(
                    r#"
                    SELECT
                        s.series_id, s.slug, s.work_id, s.owner_sub, s.author_handle,
                        s.title, s.synopsis, s.lang, s.status, s.tags, s.cover_asset_id,
                        s.support_url, s.is_nsfw, s.visibility, s.read_count,
                        s.created_at_ms, s.updated_at_ms,
                        (
                            SELECT COUNT(*)
                            FROM creator_chapters c
                            WHERE c.series_id = s.series_id
                              AND (c.visibility = 'published' OR ($1::TEXT IS NOT NULL AND s.owner_sub = $1))
                        )::BIGINT AS chapter_count,
                        (
                            SELECT COUNT(*)
                            FROM creator_follows f
                            WHERE f.creator_sub = s.owner_sub
                        )::BIGINT AS follower_count,
                        CASE
                            WHEN $1::TEXT IS NOT NULL AND EXISTS (
                                SELECT 1 FROM creator_follows f2
                                WHERE f2.creator_sub = s.owner_sub AND f2.follower_sub = $1
                            ) THEN TRUE
                            ELSE FALSE
                        END AS viewer_following
                    FROM creator_series s
                    WHERE (
                        ($2::BOOLEAN = TRUE AND $1::TEXT IS NOT NULL AND s.owner_sub = $1)
                        OR (
                            $2::BOOLEAN = FALSE
                            AND s.visibility = 'published'
                            AND ($3::BOOLEAN = TRUE OR s.is_nsfw = FALSE)
                        )
                    )
                    AND (
                        $6::BOOLEAN = FALSE
                        OR (
                            $1::TEXT IS NOT NULL AND EXISTS (
                                SELECT 1 FROM creator_follows f3
                                WHERE f3.creator_sub = s.owner_sub AND f3.follower_sub = $1
                            )
                        )
                    )
                    AND ($4::TEXT IS NULL OR s.lang = $4)
                    AND (
                        $5::TEXT IS NULL
                        OR LOWER(s.title) LIKE '%' || $5 || '%'
                        OR LOWER(s.author_handle) LIKE '%' || $5 || '%'
                        OR LOWER(s.synopsis) LIKE '%' || $5 || '%'
                        OR EXISTS (SELECT 1 FROM unnest(s.tags) t WHERE t LIKE '%' || $5 || '%')
                    )
                    ORDER BY {order_sql}
                    LIMIT 100
                    "#
                );
                let rows = sqlx::query(&sql)
                    .bind(viewer_sub)
                    .bind(mine_only)
                    .bind(allow_nsfw)
                    .bind(lang_filter.as_deref())
                    .bind(q.as_deref())
                    .bind(following_only)
                    .fetch_all(pool)
                    .await
                    .map_err(|_| CreatorError::Db)?;

                Ok(rows
                    .into_iter()
                    .map(|row| row_to_series_summary(&row, viewer_sub))
                    .collect())
            }
        }
    }

    pub async fn get_series_detail(
        &self,
        id_or_slug: &str,
        viewer_sub: Option<&str>,
    ) -> Result<CreatorSeriesDetailResponse, CreatorError> {
        match self {
            Self::Memory(lock) => {
                let guard = lock.read().expect("creator lock");
                let s = guard
                    .series
                    .values()
                    .find(|item| item.series_id == id_or_slug || item.slug == id_or_slug)
                    .ok_or(CreatorError::NotFound)?;
                let is_owner = viewer_sub.is_some_and(|v| v == s.owner_sub);
                if s.visibility != "published" && !is_owner {
                    return Err(CreatorError::NotFound);
                }
                let mut chapters: Vec<CreatorChapterSummary> = s
                    .chapters
                    .iter()
                    .filter(|c| is_owner || c.visibility == "published")
                    .map(|c| CreatorChapterSummary {
                        chapter_id: c.chapter_id.clone(),
                        series_id: c.series_id.clone(),
                        chapter_number: c.chapter_number,
                        title: c.title.clone(),
                        page_count: c.page_asset_ids.len(),
                        visibility: c.visibility.clone(),
                        created_at_ms: c.created_at_ms,
                    })
                    .collect();
                chapters.sort_by(|a, b| {
                    b.chapter_number
                        .partial_cmp(&a.chapter_number)
                        .unwrap_or(std::cmp::Ordering::Equal)
                        .then_with(|| b.created_at_ms.cmp(&a.created_at_ms))
                });
                let followers = guard.follows.get(&s.owner_sub);
                let follower_count = followers.map_or(0, HashSet::len);
                let viewer_following =
                    viewer_sub.is_some_and(|v| followers.is_some_and(|set| set.contains(v)));
                let summary = CreatorSeriesSummary {
                    series_id: s.series_id.clone(),
                    slug: s.slug.clone(),
                    work_id: s.work_id.clone(),
                    author_handle: s.author_handle.clone(),
                    title: s.title.clone(),
                    synopsis: s.synopsis.clone(),
                    lang: s.lang.clone(),
                    status: s.status.clone(),
                    tags: s.tags.clone(),
                    cover_url: s.cover_asset_id.as_deref().map(media_url_for),
                    support_url: s.support_url.clone(),
                    is_nsfw: s.is_nsfw,
                    visibility: s.visibility.clone(),
                    chapter_count: chapters.len(),
                    read_count: s.read_count,
                    follower_count,
                    viewer_following,
                    is_owner,
                    created_at_ms: s.created_at_ms,
                    updated_at_ms: s.updated_at_ms,
                };
                Ok(CreatorSeriesDetailResponse {
                    series: summary,
                    chapters,
                })
            }
            Self::Postgres(pool) => {
                let row = sqlx::query(
                    r#"
                    SELECT
                        s.series_id, s.slug, s.work_id, s.owner_sub, s.author_handle,
                        s.title, s.synopsis, s.lang, s.status, s.tags, s.cover_asset_id,
                        s.support_url, s.is_nsfw, s.visibility, s.read_count,
                        s.created_at_ms, s.updated_at_ms,
                        0::BIGINT AS chapter_count,
                        (
                            SELECT COUNT(*)
                            FROM creator_follows f
                            WHERE f.creator_sub = s.owner_sub
                        )::BIGINT AS follower_count,
                        CASE
                            WHEN $2::TEXT IS NOT NULL AND EXISTS (
                                SELECT 1 FROM creator_follows f2
                                WHERE f2.creator_sub = s.owner_sub AND f2.follower_sub = $2
                            ) THEN TRUE
                            ELSE FALSE
                        END AS viewer_following
                    FROM creator_series s
                    WHERE s.series_id = $1 OR s.slug = $1
                    LIMIT 1
                    "#,
                )
                .bind(id_or_slug)
                .bind(viewer_sub)
                .fetch_optional(pool)
                .await
                .map_err(|_| CreatorError::Db)?
                .ok_or(CreatorError::NotFound)?;

                let mut summary = row_to_series_summary(&row, viewer_sub);
                if summary.visibility != "published" && !summary.is_owner {
                    return Err(CreatorError::NotFound);
                }

                let ch_rows = sqlx::query(
                    r#"
                    SELECT chapter_id, series_id, chapter_number, title, page_count, visibility, created_at_ms
                    FROM creator_chapters
                    WHERE series_id = $1
                      AND ($2::BOOLEAN = TRUE OR visibility = 'published')
                    ORDER BY chapter_number DESC, created_at_ms DESC
                    "#,
                )
                .bind(&summary.series_id)
                .bind(summary.is_owner)
                .fetch_all(pool)
                .await
                .map_err(|_| CreatorError::Db)?;

                let chapters: Vec<CreatorChapterSummary> = ch_rows
                    .into_iter()
                    .map(|r| CreatorChapterSummary {
                        chapter_id: r.get("chapter_id"),
                        series_id: r.get("series_id"),
                        chapter_number: r.get("chapter_number"),
                        title: r.get("title"),
                        page_count: r.get::<i32, _>("page_count").max(0) as usize,
                        visibility: r.get("visibility"),
                        created_at_ms: r.get("created_at_ms"),
                    })
                    .collect();
                summary.chapter_count = chapters.len();

                Ok(CreatorSeriesDetailResponse {
                    series: summary,
                    chapters,
                })
            }
        }
    }

    pub async fn update_series(
        &self,
        series_id: &str,
        owner_sub: &str,
        req: UpdateSeriesRequest,
    ) -> Result<CreatorSeriesSummary, CreatorError> {
        if let Some(ref asset_id) = req.cover_asset_id {
            let trimmed = asset_id.trim();
            if !trimmed.is_empty() && !self.verify_media_owned(trimmed, owner_sub).await? {
                return Err(CreatorError::BadRequest("invalid coverAssetId"));
            }
        }
        let next_status = req.status.as_deref().map(normalize_status).transpose()?;
        let next_vis = req
            .visibility
            .as_deref()
            .map(normalize_visibility)
            .transpose()?;
        let next_support = match req.support_url.as_deref() {
            Some(raw) => Some(sanitize_support_url(Some(raw))?),
            None => None,
        };
        let ts = now_ms();

        match self {
            Self::Memory(lock) => {
                let mut guard = lock.write().expect("creator lock");
                let follower_count = guard.follows.get(owner_sub).map_or(0, HashSet::len);
                let s = guard
                    .series
                    .get_mut(series_id)
                    .ok_or(CreatorError::NotFound)?;
                if s.owner_sub != owner_sub {
                    return Err(CreatorError::Forbidden);
                }
                if s.visibility == "taken_down" {
                    return Err(CreatorError::Forbidden);
                }
                if let Some(t) = req.title {
                    let trimmed = t.trim().to_string();
                    if trimmed.is_empty() || trimmed.chars().count() > MAX_SERIES_TITLE_CHARS {
                        return Err(CreatorError::BadRequest("invalid title length"));
                    }
                    s.title = trimmed;
                }
                if let Some(syn) = req.synopsis {
                    let trimmed = syn.trim().to_string();
                    if trimmed.chars().count() > MAX_SYNOPSIS_CHARS {
                        return Err(CreatorError::BadRequest("synopsis too long"));
                    }
                    s.synopsis = trimmed;
                }
                if let Some(l) = req.lang {
                    s.lang = normalize_lang(&l);
                }
                if let Some(st) = next_status {
                    s.status = st;
                }
                if let Some(tags) = req.tags {
                    s.tags = clean_tags(&tags);
                }
                if let Some(cover) = req.cover_asset_id {
                    let trimmed = cover.trim().to_string();
                    s.cover_asset_id = if trimmed.is_empty() {
                        None
                    } else {
                        Some(trimmed)
                    };
                }
                if let Some(sup) = next_support {
                    s.support_url = sup;
                }
                if let Some(nsfw) = req.is_nsfw {
                    s.is_nsfw = nsfw;
                }
                if let Some(vis) = next_vis {
                    s.visibility = vis;
                }
                s.updated_at_ms = ts;
                Ok(CreatorSeriesSummary {
                    series_id: s.series_id.clone(),
                    slug: s.slug.clone(),
                    work_id: s.work_id.clone(),
                    author_handle: s.author_handle.clone(),
                    title: s.title.clone(),
                    synopsis: s.synopsis.clone(),
                    lang: s.lang.clone(),
                    status: s.status.clone(),
                    tags: s.tags.clone(),
                    cover_url: s.cover_asset_id.as_deref().map(media_url_for),
                    support_url: s.support_url.clone(),
                    is_nsfw: s.is_nsfw,
                    visibility: s.visibility.clone(),
                    chapter_count: s.chapters.len(),
                    read_count: s.read_count,
                    follower_count,
                    viewer_following: false,
                    is_owner: true,
                    created_at_ms: s.created_at_ms,
                    updated_at_ms: s.updated_at_ms,
                })
            }
            Self::Postgres(pool) => {
                let existing = sqlx::query(
                    "SELECT owner_sub, visibility, title, synopsis, lang, status, tags, cover_asset_id, support_url, is_nsfw FROM creator_series WHERE series_id = $1",
                )
                .bind(series_id)
                .fetch_optional(pool)
                .await
                .map_err(|_| CreatorError::Db)?
                .ok_or(CreatorError::NotFound)?;

                let db_owner: String = existing.get("owner_sub");
                let db_vis: String = existing.get("visibility");
                if db_owner != owner_sub || db_vis == "taken_down" {
                    return Err(CreatorError::Forbidden);
                }

                let title = match req.title {
                    Some(t) => {
                        let trimmed = t.trim().to_string();
                        if trimmed.is_empty() || trimmed.chars().count() > MAX_SERIES_TITLE_CHARS {
                            return Err(CreatorError::BadRequest("invalid title length"));
                        }
                        trimmed
                    }
                    None => existing.get("title"),
                };
                let synopsis = match req.synopsis {
                    Some(syn) => {
                        let trimmed = syn.trim().to_string();
                        if trimmed.chars().count() > MAX_SYNOPSIS_CHARS {
                            return Err(CreatorError::BadRequest("synopsis too long"));
                        }
                        trimmed
                    }
                    None => existing.get("synopsis"),
                };
                let lang = req
                    .lang
                    .as_deref()
                    .map(normalize_lang)
                    .unwrap_or_else(|| existing.get("lang"));
                let status = next_status.unwrap_or_else(|| existing.get("status"));
                let tags = req
                    .tags
                    .as_deref()
                    .map(clean_tags)
                    .unwrap_or_else(|| existing.get("tags"));
                let cover_asset_id: Option<String> = match req.cover_asset_id {
                    Some(c) => {
                        let trimmed = c.trim().to_string();
                        if trimmed.is_empty() {
                            None
                        } else {
                            Some(trimmed)
                        }
                    }
                    None => existing.get("cover_asset_id"),
                };
                let support_url: Option<String> = match next_support {
                    Some(sup) => sup,
                    None => existing.get("support_url"),
                };
                let is_nsfw = req.is_nsfw.unwrap_or_else(|| existing.get("is_nsfw"));
                let visibility = next_vis.unwrap_or(db_vis);

                sqlx::query(
                    r#"
                    UPDATE creator_series
                    SET title = $2, synopsis = $3, lang = $4, status = $5,
                        tags = $6, cover_asset_id = $7, support_url = $8, is_nsfw = $9,
                        visibility = $10, updated_at_ms = $11
                    WHERE series_id = $1
                    "#,
                )
                .bind(series_id)
                .bind(&title)
                .bind(&synopsis)
                .bind(&lang)
                .bind(&status)
                .bind(&tags)
                .bind(cover_asset_id.as_deref())
                .bind(support_url.as_deref())
                .bind(is_nsfw)
                .bind(&visibility)
                .bind(ts)
                .execute(pool)
                .await
                .map_err(|_| CreatorError::Db)?;

                Ok(self
                    .get_series_detail(series_id, Some(owner_sub))
                    .await?
                    .series)
            }
        }
    }

    pub async fn delete_series(
        &self,
        series_id: &str,
        owner_sub: &str,
    ) -> Result<(), CreatorError> {
        match self {
            Self::Memory(lock) => {
                let mut guard = lock.write().expect("creator lock");
                let s = guard.series.get(series_id).ok_or(CreatorError::NotFound)?;
                if s.owner_sub != owner_sub {
                    return Err(CreatorError::Forbidden);
                }
                guard.series.remove(series_id);
                Ok(())
            }
            Self::Postgres(pool) => {
                let row: Option<String> =
                    sqlx::query_scalar("SELECT owner_sub FROM creator_series WHERE series_id = $1")
                        .bind(series_id)
                        .fetch_optional(pool)
                        .await
                        .map_err(|_| CreatorError::Db)?;
                let Some(db_owner) = row else {
                    return Err(CreatorError::NotFound);
                };
                if db_owner != owner_sub {
                    return Err(CreatorError::Forbidden);
                }
                sqlx::query("DELETE FROM creator_series WHERE series_id = $1")
                    .bind(series_id)
                    .execute(pool)
                    .await
                    .map_err(|_| CreatorError::Db)?;
                Ok(())
            }
        }
    }

    pub async fn create_chapter(
        &self,
        series_id: &str,
        owner_sub: &str,
        req: CreateChapterRequest,
    ) -> Result<CreatorChapterSummary, CreatorError> {
        if !req.original_work_attested {
            return Err(CreatorError::BadRequest(
                "originalWorkAttested must be true",
            ));
        }
        if sanitize_chapter_number(req.chapter_number).is_none() {
            return Err(CreatorError::BadRequest("invalid chapterNumber"));
        }
        let title = req.title.trim().to_string();
        if title.is_empty() || title.chars().count() > MAX_CHAPTER_TITLE_CHARS {
            return Err(CreatorError::BadRequest("invalid chapter title"));
        }
        if req.page_asset_ids.is_empty() || req.page_asset_ids.len() > MAX_PAGES_PER_CHAPTER {
            return Err(CreatorError::BadRequest("invalid page count"));
        }
        let visibility = normalize_visibility(&req.visibility)?;
        for asset_id in &req.page_asset_ids {
            if !self.verify_media_owned(asset_id, owner_sub).await? {
                return Err(CreatorError::BadRequest("unowned or missing page asset"));
            }
        }

        let chapter_id = format!("cch_{}", Uuid::new_v4().simple());
        let page_count = req.page_asset_ids.len();
        let ts = now_ms();

        match self {
            Self::Memory(lock) => {
                let mut guard = lock.write().expect("creator lock");
                let s = guard
                    .series
                    .get_mut(series_id)
                    .ok_or(CreatorError::NotFound)?;
                if s.owner_sub != owner_sub || s.visibility == "taken_down" {
                    return Err(CreatorError::Forbidden);
                }
                s.chapters.push(MemChapter {
                    chapter_id: chapter_id.clone(),
                    series_id: series_id.to_string(),
                    chapter_number: req.chapter_number,
                    title: title.clone(),
                    page_asset_ids: req.page_asset_ids,
                    visibility: visibility.clone(),
                    created_at_ms: ts,
                });
                s.updated_at_ms = ts;
            }
            Self::Postgres(pool) => {
                let row = sqlx::query(
                    "SELECT owner_sub, visibility FROM creator_series WHERE series_id = $1",
                )
                .bind(series_id)
                .fetch_optional(pool)
                .await
                .map_err(|_| CreatorError::Db)?
                .ok_or(CreatorError::NotFound)?;

                let db_owner: String = row.get("owner_sub");
                let db_vis: String = row.get("visibility");
                if db_owner != owner_sub || db_vis == "taken_down" {
                    return Err(CreatorError::Forbidden);
                }

                sqlx::query(
                    r#"
                    INSERT INTO creator_chapters (
                        chapter_id, series_id, chapter_number, title,
                        page_asset_ids, page_count, visibility, created_at_ms, updated_at_ms
                    )
                    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)
                    "#,
                )
                .bind(&chapter_id)
                .bind(series_id)
                .bind(req.chapter_number)
                .bind(&title)
                .bind(&req.page_asset_ids)
                .bind(page_count as i32)
                .bind(&visibility)
                .bind(ts)
                .execute(pool)
                .await
                .map_err(|_| CreatorError::Db)?;

                sqlx::query("UPDATE creator_series SET updated_at_ms = $2 WHERE series_id = $1")
                    .bind(series_id)
                    .bind(ts)
                    .execute(pool)
                    .await
                    .map_err(|_| CreatorError::Db)?;
            }
        }

        Ok(CreatorChapterSummary {
            chapter_id,
            series_id: series_id.to_string(),
            chapter_number: req.chapter_number,
            title,
            page_count,
            visibility,
            created_at_ms: ts,
        })
    }

    pub async fn delete_chapter(
        &self,
        series_id: &str,
        chapter_id: &str,
        owner_sub: &str,
    ) -> Result<(), CreatorError> {
        match self {
            Self::Memory(lock) => {
                let mut guard = lock.write().expect("creator lock");
                let s = guard
                    .series
                    .get_mut(series_id)
                    .ok_or(CreatorError::NotFound)?;
                if s.owner_sub != owner_sub {
                    return Err(CreatorError::Forbidden);
                }
                let before = s.chapters.len();
                s.chapters.retain(|c| c.chapter_id != chapter_id);
                if s.chapters.len() == before {
                    return Err(CreatorError::NotFound);
                }
                Ok(())
            }
            Self::Postgres(pool) => {
                let row: Option<String> =
                    sqlx::query_scalar("SELECT owner_sub FROM creator_series WHERE series_id = $1")
                        .bind(series_id)
                        .fetch_optional(pool)
                        .await
                        .map_err(|_| CreatorError::Db)?;
                let Some(db_owner) = row else {
                    return Err(CreatorError::NotFound);
                };
                if db_owner != owner_sub {
                    return Err(CreatorError::Forbidden);
                }
                let res = sqlx::query(
                    "DELETE FROM creator_chapters WHERE chapter_id = $1 AND series_id = $2",
                )
                .bind(chapter_id)
                .bind(series_id)
                .execute(pool)
                .await
                .map_err(|_| CreatorError::Db)?;
                if res.rows_affected() == 0 {
                    return Err(CreatorError::NotFound);
                }
                Ok(())
            }
        }
    }

    pub async fn get_chapter_pages(
        &self,
        chapter_id: &str,
        viewer_sub: Option<&str>,
    ) -> Result<CreatorChapterPagesResponse, CreatorError> {
        match self {
            Self::Memory(lock) => {
                let mut guard = lock.write().expect("creator lock");
                for s in guard.series.values_mut() {
                    if let Some(ch) = s.chapters.iter().find(|c| c.chapter_id == chapter_id) {
                        let is_owner = viewer_sub.is_some_and(|v| v == s.owner_sub);
                        if (s.visibility != "published" || ch.visibility != "published")
                            && !is_owner
                        {
                            return Err(CreatorError::NotFound);
                        }
                        let resp = CreatorChapterPagesResponse {
                            chapter_id: ch.chapter_id.clone(),
                            series_id: ch.series_id.clone(),
                            chapter_number: ch.chapter_number,
                            title: ch.title.clone(),
                            page_urls: ch
                                .page_asset_ids
                                .iter()
                                .map(|id| media_url_for(id))
                                .collect(),
                        };
                        if !is_owner {
                            s.read_count += 1;
                        }
                        return Ok(resp);
                    }
                }
                Err(CreatorError::NotFound)
            }
            Self::Postgres(pool) => {
                let row = sqlx::query(
                    r#"
                    SELECT
                        c.chapter_id, c.series_id, c.chapter_number, c.title,
                        c.page_asset_ids, c.visibility AS ch_vis,
                        s.owner_sub, s.visibility AS series_vis
                    FROM creator_chapters c
                    JOIN creator_series s ON s.series_id = c.series_id
                    WHERE c.chapter_id = $1
                    "#,
                )
                .bind(chapter_id)
                .fetch_optional(pool)
                .await
                .map_err(|_| CreatorError::Db)?
                .ok_or(CreatorError::NotFound)?;

                let owner_sub: String = row.get("owner_sub");
                let ch_vis: String = row.get("ch_vis");
                let series_vis: String = row.get("series_vis");
                let is_owner = viewer_sub.is_some_and(|v| v == owner_sub);
                if (series_vis != "published" || ch_vis != "published") && !is_owner {
                    return Err(CreatorError::NotFound);
                }

                let series_id: String = row.get("series_id");
                if !is_owner {
                    let _ = sqlx::query(
                        "UPDATE creator_series SET read_count = read_count + 1 WHERE series_id = $1",
                    )
                    .bind(&series_id)
                    .execute(pool)
                    .await;
                }

                let page_assets: Vec<String> = row.get("page_asset_ids");
                Ok(CreatorChapterPagesResponse {
                    chapter_id: row.get("chapter_id"),
                    series_id,
                    chapter_number: row.get("chapter_number"),
                    title: row.get("title"),
                    page_urls: page_assets.iter().map(|id| media_url_for(id)).collect(),
                })
            }
        }
    }

    pub async fn report_series(
        &self,
        series_id: &str,
        reporter_sub: &str,
        reason: Option<&str>,
    ) -> Result<ReportSeriesResponse, CreatorError> {
        let clean_reason: String = reason.unwrap_or("").trim().chars().take(300).collect();
        let ts = now_ms();

        match self {
            Self::Memory(lock) => {
                let mut guard = lock.write().expect("creator lock");
                let s = guard
                    .series
                    .get_mut(series_id)
                    .ok_or(CreatorError::NotFound)?;
                s.reports.insert(reporter_sub.to_string());
                if s.reports.len() >= AUTO_HIDE_REPORT_THRESHOLD {
                    s.visibility = "taken_down".to_string();
                }
                Ok(ReportSeriesResponse {
                    series_id: series_id.to_string(),
                    reported: true,
                    taken_down: s.visibility == "taken_down",
                })
            }
            Self::Postgres(pool) => {
                let exists: Option<String> =
                    sqlx::query_scalar("SELECT series_id FROM creator_series WHERE series_id = $1")
                        .bind(series_id)
                        .fetch_optional(pool)
                        .await
                        .map_err(|_| CreatorError::Db)?;
                if exists.is_none() {
                    return Err(CreatorError::NotFound);
                }

                sqlx::query(
                    r#"
                    INSERT INTO creator_reports (series_id, reporter_sub, reason, created_at_ms)
                    VALUES ($1, $2, $3, $4)
                    ON CONFLICT (series_id, reporter_sub) DO UPDATE SET reason = EXCLUDED.reason
                    "#,
                )
                .bind(series_id)
                .bind(reporter_sub)
                .bind(&clean_reason)
                .bind(ts)
                .execute(pool)
                .await
                .map_err(|_| CreatorError::Db)?;

                let count: i64 =
                    sqlx::query_scalar("SELECT COUNT(*) FROM creator_reports WHERE series_id = $1")
                        .bind(series_id)
                        .fetch_one(pool)
                        .await
                        .map_err(|_| CreatorError::Db)?;

                let taken_down = (count as usize) >= AUTO_HIDE_REPORT_THRESHOLD;
                sqlx::query(
                    r#"
                    UPDATE creator_series
                    SET report_count = $2,
                        visibility = CASE WHEN $3 THEN 'taken_down' ELSE visibility END
                    WHERE series_id = $1
                    "#,
                )
                .bind(series_id)
                .bind(count as i32)
                .bind(taken_down)
                .execute(pool)
                .await
                .map_err(|_| CreatorError::Db)?;

                Ok(ReportSeriesResponse {
                    series_id: series_id.to_string(),
                    reported: true,
                    taken_down,
                })
            }
        }
    }

    pub async fn toggle_follow_series(
        &self,
        series_id: &str,
        follower_sub: &str,
    ) -> Result<FollowCreatorResponse, CreatorError> {
        let ts = now_ms();
        match self {
            Self::Memory(lock) => {
                let mut guard = lock.write().expect("creator lock");
                let (creator_sub, author_handle, visibility) = guard
                    .series
                    .get(series_id)
                    .map(|s| {
                        (
                            s.owner_sub.clone(),
                            s.author_handle.clone(),
                            s.visibility.clone(),
                        )
                    })
                    .ok_or(CreatorError::NotFound)?;
                if visibility != "published" {
                    return Err(CreatorError::NotFound);
                }
                if creator_sub == follower_sub {
                    return Err(CreatorError::BadRequest("cannot follow yourself"));
                }
                let set = guard.follows.entry(creator_sub).or_default();
                let following = if set.contains(follower_sub) {
                    set.remove(follower_sub);
                    false
                } else {
                    set.insert(follower_sub.to_string());
                    true
                };
                Ok(FollowCreatorResponse {
                    series_id: series_id.to_string(),
                    author_handle,
                    following,
                    follower_count: set.len(),
                })
            }
            Self::Postgres(pool) => {
                let row = sqlx::query(
                    "SELECT owner_sub, author_handle, visibility FROM creator_series WHERE series_id = $1",
                )
                .bind(series_id)
                .fetch_optional(pool)
                .await
                .map_err(|_| CreatorError::Db)?
                .ok_or(CreatorError::NotFound)?;

                let creator_sub: String = row.get("owner_sub");
                let author_handle: String = row.get("author_handle");
                let visibility: String = row.get("visibility");
                if visibility != "published" {
                    return Err(CreatorError::NotFound);
                }
                if creator_sub == follower_sub {
                    return Err(CreatorError::BadRequest("cannot follow yourself"));
                }

                let mut tx = pool.begin().await.map_err(|_| CreatorError::Db)?;
                let removed = sqlx::query(
                    "DELETE FROM creator_follows WHERE follower_sub = $1 AND creator_sub = $2",
                )
                .bind(follower_sub)
                .bind(&creator_sub)
                .execute(&mut *tx)
                .await
                .map_err(|_| CreatorError::Db)?
                .rows_affected();

                let following = if removed > 0 {
                    false
                } else {
                    sqlx::query(
                        r#"
                        INSERT INTO creator_follows (follower_sub, creator_sub, created_at_ms)
                        VALUES ($1, $2, $3)
                        ON CONFLICT (follower_sub, creator_sub) DO NOTHING
                        "#,
                    )
                    .bind(follower_sub)
                    .bind(&creator_sub)
                    .bind(ts)
                    .execute(&mut *tx)
                    .await
                    .map_err(|_| CreatorError::Db)?;
                    true
                };

                let count: i64 = sqlx::query_scalar(
                    "SELECT COUNT(*) FROM creator_follows WHERE creator_sub = $1",
                )
                .bind(&creator_sub)
                .fetch_one(&mut *tx)
                .await
                .map_err(|_| CreatorError::Db)?;
                tx.commit().await.map_err(|_| CreatorError::Db)?;

                Ok(FollowCreatorResponse {
                    series_id: series_id.to_string(),
                    author_handle,
                    following,
                    follower_count: count.max(0) as usize,
                })
            }
        }
    }
}

fn row_to_series_summary(
    row: &sqlx::postgres::PgRow,
    viewer_sub: Option<&str>,
) -> CreatorSeriesSummary {
    let owner_sub: String = row.get("owner_sub");
    let cover_asset_id: Option<String> = row.get("cover_asset_id");
    CreatorSeriesSummary {
        series_id: row.get("series_id"),
        slug: row.get("slug"),
        work_id: row.get("work_id"),
        author_handle: row.get("author_handle"),
        title: row.get("title"),
        synopsis: row.get("synopsis"),
        lang: row.get("lang"),
        status: row.get("status"),
        tags: row.get("tags"),
        cover_url: cover_asset_id.as_deref().map(media_url_for),
        support_url: row.get("support_url"),
        is_nsfw: row.get("is_nsfw"),
        visibility: row.get("visibility"),
        chapter_count: row.get::<i64, _>("chapter_count").max(0) as usize,
        read_count: row.get("read_count"),
        follower_count: row.get::<i64, _>("follower_count").max(0) as usize,
        viewer_following: row.get("viewer_following"),
        is_owner: viewer_sub.is_some_and(|v| v == owner_sub),
        created_at_ms: row.get("created_at_ms"),
        updated_at_ms: row.get("updated_at_ms"),
    }
}
