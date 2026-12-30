use std::collections::{HashMap, HashSet};
use std::sync::RwLock;
use std::time::{SystemTime, UNIX_EPOCH};

use uuid::Uuid;

use crate::anilist::AnilistEnrichment;
use crate::dedup::AnilistIdentity;
use crate::models::{
    AdminChapterRow, AdminChapterSort, AdminOverviewResponse, BatchContributeItem,
    CatalogCheckItem, CatalogCheckResult, CatalogProposal, CatalogProposalPayload,
    CatalogProposalsResponse, CatalogStatsResponse, ChapterCommentCount, ChapterMetadataInput,
    CloneListRequest, CloneListResponse, CommentRecord, CommentSort, CommentVoteResponse,
    CreateUserListRequest, FollowListResponse, GenreCount, MyListsResponse, OfficialLinkRecord,
    PostCommentRequest, PublicListsResponse, RankedWorkEntry, RateRequest, ReportCommentResponse,
    ReviewRecord, SitemapIndexResponse, SitemapSlugEntry, SitemapWorkEntry,
    SourceAvailabilityRecord, SourceAvailabilitySignal, SyncCategoryListInput,
    SyncChaptersResponse, TrackerListingRecord, UpdateUserListRequest, UpdateWorkMetadataRequest,
    UpsertUserLibraryRequest, UserLibraryEntry, UserListDetailResponse, UserListItemInput,
    UserListItemRecord, UserListSummary, WireExternalIds, WorkAliasRecord, WorkChapterMetadata,
    WorkMetadataDetailsResponse, WorkResolveRequest, WorkSummary,
};
use crate::normalize::{normalize_text, trigram_similarity};
use crate::pg_store::PgCatalogStore;
use crate::proposals::{
    dedupe_key, ids_overlap, new_title_key, pick_match, proposal_payload, similar_match,
    title_fits, KnownWork, WorkCandidate, WorkMatch, WorkQuery, MAX_PENDING_PROPOSALS,
    MAX_PENDING_PROPOSALS_PER_WORK, TITLE_SIMILARITY, TITLE_SIMILARITY_SAME_AUTHOR,
};

pub const AUTO_HIDE_REPORT_THRESHOLD: usize = 3;
pub const MAX_COMMENT_CHARS: usize = 1000;
pub const MAX_CHAPTER_SYNC_BATCH: usize = 1000;
pub const MAX_LIST_ITEMS: usize = 500;
pub const MAX_SYNC_CATEGORIES_BATCH: usize = 100;

pub(crate) fn sanitize_list_visibility(raw: Option<&str>) -> Option<String> {
    let norm = raw?.trim().to_ascii_lowercase();
    match norm.as_str() {
        "private" => Some("private".to_string()),
        "unlisted" => Some("unlisted".to_string()),
        "public" => Some("public".to_string()),
        _ => None,
    }
}

pub(crate) fn sanitize_list_title(raw: &str) -> Option<String> {
    let clean: String = raw.trim().chars().take(120).collect();
    if clean.is_empty() {
        None
    } else {
        Some(clean)
    }
}

pub(crate) fn sanitize_list_description(raw: Option<&str>) -> String {
    raw.map(|s| s.trim().chars().take(600).collect::<String>())
        .unwrap_or_default()
}

pub(crate) fn sanitize_list_note(raw: Option<&str>) -> String {
    raw.map(|s| s.trim().chars().take(300).collect::<String>())
        .unwrap_or_default()
}

pub(crate) fn sanitize_source_category_key(raw: Option<&str>) -> Option<String> {
    raw.map(|s| s.trim().chars().take(160).collect::<String>())
        .filter(|s| !s.is_empty())
}

pub(crate) fn make_list_slug(title: &str) -> String {
    let mut base = String::new();
    let mut prev_dash = false;
    for ch in title.chars() {
        let lower = ch.to_ascii_lowercase();
        if lower.is_ascii_alphanumeric() {
            base.push(lower);
            prev_dash = false;
        } else if !prev_dash && !base.is_empty() {
            base.push('-');
            prev_dash = true;
        }
        if base.len() >= 44 {
            break;
        }
    }
    let trimmed = base.trim_matches('-');
    let suffix = &Uuid::new_v4().simple().to_string()[..6];
    if trimmed.is_empty() {
        format!("list-{suffix}")
    } else {
        format!("{trimmed}-{suffix}")
    }
}

pub(crate) fn sanitize_author(raw: Option<&str>) -> Option<String> {
    raw.map(|s| s.trim().chars().take(160).collect::<String>())
        .filter(|s| !s.is_empty())
}

pub(crate) fn sanitize_synopsis(raw: Option<&str>) -> Option<String> {
    raw.map(|s| s.trim().chars().take(2000).collect::<String>())
        .filter(|s| !s.is_empty())
}

pub(crate) fn sanitize_status(raw: Option<&str>) -> Option<String> {
    let norm = raw?.trim().to_ascii_lowercase();
    match norm.as_str() {
        "ongoing" | "publishing" | "releasing" => Some("ongoing".to_string()),
        "completed" | "finished" | "complete" => Some("completed".to_string()),
        "hiatus" | "on hiatus" => Some("hiatus".to_string()),
        "cancelled" | "canceled" | "dropped" => Some("cancelled".to_string()),
        _ => None,
    }
}

pub(crate) fn sanitize_reading_status(raw: Option<&str>) -> Option<String> {
    let norm = raw?.trim().to_ascii_lowercase();
    match norm.as_str() {
        "reading" => Some("reading".to_string()),
        "plan_to_read" | "planning" | "plan" => Some("plan_to_read".to_string()),
        "completed" | "complete" => Some("completed".to_string()),
        "on_hold" | "paused" | "hold" => Some("on_hold".to_string()),
        "dropped" => Some("dropped".to_string()),
        _ => None,
    }
}

pub(crate) fn sanitize_release_year(raw: Option<i16>) -> Option<i16> {
    raw.filter(|&y| (1900..=2100).contains(&y))
}

const BLOCKED_COVER_HOST_SUFFIXES: &[&str] = &["asurascans.com", "asuracomic.net", "asuratoon.com"];

const TRUSTED_COVER_HOST_SUFFIXES: &[&str] = &[
    "s4.anilist.co",
    "cdn.myanimelist.net",
    "media.kitsu.app",
    "media.kitsu.io",
    "uploads.mangadex.org",
    "api.komikumo.com",
    "komikumo.com",
    "komikumo-api.glcode.id",
    "komikumo.glcode.id",
    "msync-api.glcode.id",
    "msync.glcode.id",
];

fn extract_https_host(url: &str) -> Option<&str> {
    let rest = url.strip_prefix("https://")?;
    let host_port = rest.split(['/', '?', '#']).next()?;
    let host = host_port.split(':').next()?;
    if host.is_empty() {
        None
    } else {
        Some(host)
    }
}

pub(crate) fn is_self_hosted_cover_url(url: &str) -> bool {
    url.starts_with("/v1/media/covers/")
        || url.starts_with("/v1/creators/media/")
        || url.starts_with("/assets/")
}

pub(crate) fn is_trusted_public_cover_url(url: &str) -> bool {
    if is_self_hosted_cover_url(url) {
        return true;
    }
    let Some(host) = extract_https_host(url) else {
        return false;
    };
    let lower = host.to_ascii_lowercase();
    TRUSTED_COVER_HOST_SUFFIXES
        .iter()
        .any(|s| lower == *s || lower.ends_with(&format!(".{s}")))
}

pub(crate) fn should_upgrade_cover(existing: Option<&str>, candidate: &str) -> bool {
    match existing {
        None => true,
        Some(cur) if is_self_hosted_cover_url(cur) => false,
        Some(_) if is_self_hosted_cover_url(candidate) => true,
        Some(cur) => !is_trusted_public_cover_url(cur),
    }
}

pub(crate) fn sanitize_cover_url(raw: Option<&str>) -> Option<String> {
    let s = raw?.trim();
    if s.is_empty() || s.len() > 500 || s.chars().any(char::is_whitespace) {
        return None;
    }
    if is_self_hosted_cover_url(s) {
        return Some(s.to_string());
    }
    if let Some(host) = extract_https_host(s) {
        let lower = host.to_ascii_lowercase();
        if BLOCKED_COVER_HOST_SUFFIXES
            .iter()
            .any(|b| lower == *b || lower.ends_with(&format!(".{b}")))
        {
            return None;
        }
        return Some(s.to_string());
    }
    None
}

pub(crate) fn sanitize_tags(raw: Option<&[String]>) -> Vec<String> {
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    if let Some(items) = raw {
        for tag in items {
            let clean: String = tag.trim().chars().take(40).collect();
            if clean.is_empty() {
                continue;
            }
            let key = normalize_tag_key(&clean);
            if !key.is_empty() && seen.insert(key) {
                out.push(clean);
            }
            if out.len() >= 18 {
                break;
            }
        }
    }
    out
}

pub(crate) fn merge_tags(existing: &[String], incoming: &[String]) -> Vec<String> {
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    for tag in existing.iter().chain(incoming.iter()) {
        let clean: String = tag.trim().chars().take(40).collect();
        if clean.is_empty() {
            continue;
        }
        let key = normalize_tag_key(&clean);
        if !key.is_empty() && seen.insert(key) {
            out.push(clean);
        }
        if out.len() >= 18 {
            break;
        }
    }
    out
}

pub(crate) fn sanitize_chapter_number(n: f64) -> Option<f64> {
    if !n.is_finite() || n < 0.0 || n > 100_000.0 {
        return None;
    }
    Some((n * 1000.0).round() / 1000.0)
}

pub(crate) fn chapter_key(n: f64) -> i64 {
    (n * 1000.0).round() as i64
}

pub(crate) fn sanitize_chapter_title(raw: Option<&str>) -> String {
    raw.map(|s| s.trim().chars().take(240).collect::<String>())
        .unwrap_or_default()
}

pub(crate) fn sanitize_published_at(raw: Option<i64>) -> Option<i64> {
    // Allow reasonable unix epoch timestamps in ms (1970..=2200)
    raw.filter(|&ms| ms > 0 && ms < 7_258_118_400_000)
}

pub(crate) fn sanitize_alias_record(raw: &WorkAliasRecord) -> Option<(String, String, String)> {
    let title: String = raw.title.trim().chars().take(240).collect();
    if title.is_empty() {
        return None;
    }
    let norm = normalize_text(&title);
    if norm.is_empty() {
        return None;
    }
    let kind = match raw.kind.trim().to_ascii_lowercase().as_str() {
        "anilist_english" => "anilist_english",
        "anilist_romaji" => "anilist_romaji",
        "anilist_native" => "anilist_native",
        "anilist_synonym" => "anilist_synonym",
        "mal" => "mal",
        "kitsu" => "kitsu",
        "mangadex" => "mangadex",
        "mangaupdates" => "mangaupdates",
        _ => "community",
    };
    Some((norm, title, kind.to_string()))
}

pub(crate) fn sanitize_tracker_listing(raw: &TrackerListingRecord) -> Option<TrackerListingRecord> {
    let tracker = match raw.tracker.trim().to_ascii_lowercase().as_str() {
        "anilist" => "anilist",
        "mal" | "myanimelist" => "mal",
        "kitsu" => "kitsu",
        "mangadex" => "mangadex",
        "mangaupdates" => "mangaupdates",
        _ => return None,
    };
    let remote_id: String = raw.remote_id.trim().chars().take(80).collect();
    if remote_id.is_empty()
        || !remote_id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return None;
    }
    let listed_title: String = raw.listed_title.trim().chars().take(240).collect();
    let default_url = match tracker {
        "anilist" => format!("https://anilist.co/manga/{remote_id}"),
        "mal" => format!("https://myanimelist.net/manga/{remote_id}"),
        "kitsu" => format!("https://kitsu.app/manga/{remote_id}"),
        "mangadex" => format!("https://mangadex.org/title/{remote_id}"),
        "mangaupdates" => format!("https://www.mangaupdates.com/series/{remote_id}"),
        _ => String::new(),
    };
    let allowed_host = match tracker {
        "anilist" => "anilist.co",
        "mal" => "myanimelist.net",
        "kitsu" => "kitsu.",
        "mangadex" => "mangadex.org",
        "mangaupdates" => "mangaupdates.com",
        _ => "",
    };
    let clean_url = raw
        .url
        .as_deref()
        .map(str::trim)
        .filter(|u| {
            u.starts_with("https://")
                && u.len() <= 500
                && !u.chars().any(char::is_whitespace)
                && extract_https_host(u)
                    .map(|h| h.to_ascii_lowercase().contains(allowed_host))
                    .unwrap_or(false)
        })
        .map(str::to_string)
        .or_else(|| (!default_url.is_empty()).then_some(default_url));

    Some(TrackerListingRecord {
        tracker: tracker.to_string(),
        remote_id,
        listed_title,
        url: clean_url,
    })
}

pub(crate) fn sanitize_official_link(raw: &OfficialLinkRecord) -> Option<OfficialLinkRecord> {
    let site: String = raw.site.trim().chars().take(80).collect();
    let url = raw.url.trim();
    if site.is_empty()
        || !url.starts_with("https://")
        || url.len() > 500
        || url.chars().any(char::is_whitespace)
    {
        return None;
    }
    Some(OfficialLinkRecord {
        site,
        url: url.to_string(),
        lang: raw
            .lang
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| s.chars().take(40).collect()),
    })
}

/// Strictly accepts ONLY opaque source identifiers (e.g. `mihon:123456` or `msync:mangadex`) —
/// never URLs, domains, or chapter paths.
pub(crate) fn sanitize_source_signal(
    raw: &SourceAvailabilitySignal,
) -> Option<(String, String, Option<f64>)> {
    let key = raw.source_key.trim();
    if key.len() < 2
        || key.len() > 80
        || key.contains("://")
        || !key
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b':' | b'-' | b'_' | b'.'))
    {
        return None;
    }
    let lang = raw
        .lang
        .as_deref()
        .map(str::trim)
        .filter(|s| {
            !s.is_empty()
                && s.len() <= 16
                && s.bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
        })
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_else(|| "unknown".to_string());
    let latest_chapter = raw.latest_chapter.and_then(sanitize_chapter_number);
    Some((key.to_string(), lang, latest_chapter))
}

pub(crate) fn compute_needs_chapters(
    local_max_chapter: Option<f64>,
    local_chapter_count: Option<usize>,
    server_latest_chapter: Option<f64>,
    server_chapter_count: usize,
) -> bool {
    let local_max = local_max_chapter.and_then(sanitize_chapter_number);
    let has_newer = match (local_max, server_latest_chapter) {
        (Some(l), Some(s)) => l > s + 0.001,
        (Some(_), None) => true,
        (None, _) => false,
    };
    if has_newer {
        return true;
    }
    if let Some(local_count) = local_chapter_count {
        if local_count > 0 && server_chapter_count == 0 {
            return true;
        }
    }
    false
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DeleteCommentOutcome {
    Deleted,
    Forbidden,
    NotFound,
}

#[derive(Debug, Clone)]
struct RatingEntry {
    author_handle: String,
    stars: u8,
    review: Option<String>,
    updated_at_ms: i64,
}

#[derive(Debug, Clone)]
struct StoredChapter {
    chapter_number: f64,
    volume_number: Option<f64>,
    chapter_title: String,
    published_at_ms: Option<i64>,
}

#[derive(Debug, Clone)]
struct StoredComment {
    id: String,
    work_id: String,
    chapter_number: Option<f64>,
    user_sub: String,
    author_handle: String,
    body: String,
    is_spoiler: bool,
    created_at_ms: i64,
    deleted_at_ms: Option<i64>,
    hidden_at_ms: Option<i64>,
    votes: HashSet<String>,
    reports: HashSet<String>,
}

impl StoredComment {
    fn is_visible(&self) -> bool {
        self.deleted_at_ms.is_none() && self.hidden_at_ms.is_none()
    }

    fn to_record(&self, viewer_sub: Option<&str>) -> CommentRecord {
        CommentRecord {
            id: self.id.clone(),
            work_id: self.work_id.clone(),
            chapter_number: self.chapter_number,
            author_handle: self.author_handle.clone(),
            body: self.body.clone(),
            is_spoiler: self.is_spoiler,
            created_at_ms: self.created_at_ms,
            like_count: self.votes.len(),
            viewer_liked: viewer_sub.is_some_and(|s| self.votes.contains(s)),
            is_own: viewer_sub.is_some_and(|s| self.user_sub == s),
        }
    }
}

#[derive(Debug, Clone)]
struct WorkRecord {
    work_id: String,
    canonical_title: String,
    normalized_title: String,
    normalized_author: Option<String>,
    author: Option<String>,
    synopsis: Option<String>,
    status: Option<String>,
    release_year: Option<i16>,
    cover_url: Option<String>,
    tags: Vec<String>,
    anilist_popularity: Option<i32>,
    anilist_score: Option<i16>,
    external_ids: WireExternalIds,
    aliases: Vec<String>,
    alias_records: HashMap<String, WorkAliasRecord>,
    tracker_listings: HashMap<String, TrackerListingRecord>,
    official_links: HashMap<String, OfficialLinkRecord>,
    source_availability: HashMap<String, SourceAvailabilityRecord>,
    chapters: HashMap<i64, StoredChapter>,
    ratings: HashMap<String, RatingEntry>,
    comments: Vec<StoredComment>,
}

#[derive(Debug, Clone)]
struct StoredLibraryEntry {
    status: String,
    progress_chapter: Option<f64>,
    is_favorite: bool,
    updated_at_ms: i64,
}

#[derive(Debug, Clone)]
struct StoredUserListItem {
    work_id: String,
    position: i32,
    note: String,
    added_at_ms: i64,
}

#[derive(Debug, Clone)]
struct StoredUserList {
    list_id: String,
    slug: String,
    owner_sub: String,
    owner_handle: String,
    title: String,
    description: String,
    visibility: String,
    is_nsfw: bool,
    source_category_key: Option<String>,
    items: Vec<StoredUserListItem>,
    followers: HashSet<String>,
    created_at_ms: i64,
    updated_at_ms: i64,
}

pub struct CatalogStore {
    works: RwLock<HashMap<String, WorkRecord>>,
    reading_lists: RwLock<HashMap<(String, String), StoredLibraryEntry>>,
    user_lists: RwLock<HashMap<String, StoredUserList>>,
    seed_state: RwLock<HashMap<String, (i32, Option<i64>)>>,
    proposals: RwLock<Vec<StoredProposal>>,
}

#[derive(Debug, Clone)]
struct StoredProposal {
    key: String,
    rejected: bool,
    record: CatalogProposal,
}

impl Default for CatalogStore {
    fn default() -> Self {
        Self::new()
    }
}

impl CatalogStore {
    pub fn new() -> Self {
        Self {
            works: RwLock::new(HashMap::new()),
            reading_lists: RwLock::new(HashMap::new()),
            user_lists: RwLock::new(HashMap::new()),
            seed_state: RwLock::new(HashMap::new()),
            proposals: RwLock::new(Vec::new()),
        }
    }

    pub fn resolve_or_create(
        &self,
        req: WorkResolveRequest,
        viewer_sub: Option<&str>,
    ) -> WorkSummary {
        self.resolve_inner(req, viewer_sub, false)
    }

    /// `verified` is `Submitter::Seeder` in `PgCatalogStore::resolve_or_create_tx`.
    fn resolve_inner(
        &self,
        req: WorkResolveRequest,
        viewer_sub: Option<&str>,
        verified: bool,
    ) -> WorkSummary {
        let query = WorkQuery::from_request(&req);
        let clean_author = sanitize_author(req.author.as_deref());
        let clean_synopsis = sanitize_synopsis(req.synopsis.as_deref());
        let clean_status = sanitize_status(req.status.as_deref());
        let clean_year = sanitize_release_year(req.release_year);
        let clean_cover = sanitize_cover_url(req.cover_url.as_deref());
        let clean_tags = sanitize_tags(req.fingerprint.canonical_tags.as_deref());

        let mut guard = self.works.write().expect("catalog lock");

        let verified_owner = guard
            .values()
            .find(|w| verified && ids_overlap(&w.external_ids, &query.ids))
            .map(|w| w.work_id.clone());
        let matched_id = if verified_owner.is_some() {
            verified_owner
        } else {
            match find_in(&guard, &query) {
                Some(found) if !found.agrees && !verified => {
                    return summarize(&guard[&found.work_id], viewer_sub);
                }
                Some(found) if !found.agrees => None,
                found => found.map(|m| m.work_id),
            }
        };
        let WorkQuery {
            title: norm_title,
            author: norm_author,
            ids: incoming_ids,
        } = query;

        if let Some(work_id) = matched_id {
            let record = guard.get_mut(&work_id).expect("matched work exists");
            merge_external_ids(&mut record.external_ids, &incoming_ids);
            if record.author.is_none() {
                record.author = clean_author;
            }
            if record.synopsis.is_none() {
                record.synopsis = clean_synopsis;
            }
            if record.status.is_none() {
                record.status = clean_status;
            }
            if record.release_year.is_none() {
                record.release_year = clean_year;
            }
            if record.cover_url.is_none() {
                record.cover_url = clean_cover;
            }
            if record.tags.is_empty() && !clean_tags.is_empty() {
                record.tags = clean_tags;
            }
            if !norm_title.is_empty() && record.normalized_title != norm_title {
                if !record.aliases.contains(&norm_title) {
                    record.aliases.push(norm_title.clone());
                }
                record
                    .alias_records
                    .entry(norm_title)
                    .or_insert_with(|| WorkAliasRecord {
                        title: req.title.trim().to_string(),
                        kind: "community".to_string(),
                    });
            }
            return summarize(record, viewer_sub);
        }

        self.proposals
            .write()
            .expect("proposals lock")
            .retain(|p| p.key != new_title_key(&norm_title));
        let work_id = format!("wrk_{}", Uuid::new_v4().simple());
        let record = WorkRecord {
            work_id: work_id.clone(),
            canonical_title: req.title.trim().to_string(),
            normalized_title: norm_title,
            normalized_author: norm_author,
            author: clean_author,
            synopsis: clean_synopsis,
            status: clean_status,
            release_year: clean_year,
            cover_url: clean_cover,
            tags: clean_tags,
            anilist_popularity: None,
            anilist_score: None,
            external_ids: incoming_ids,
            aliases: Vec::new(),
            alias_records: HashMap::new(),
            tracker_listings: HashMap::new(),
            official_links: HashMap::new(),
            source_availability: HashMap::new(),
            chapters: HashMap::new(),
            ratings: HashMap::new(),
            comments: Vec::new(),
        };
        let summary = summarize(&record, viewer_sub);
        guard.insert(work_id, record);
        summary
    }
}

#[derive(Debug, Default, Clone)]
pub struct ListWorksFilter<'a> {
    pub query: Option<&'a str>,
    pub tag: Option<&'a str>,
    pub subtag: Option<&'a str>,
    pub status: Option<&'a str>,
    pub format: Option<&'a str>,
    pub year: Option<i16>,
    pub year_min: Option<i16>,
    pub year_max: Option<i16>,
    pub sort: Option<&'a str>,
    pub limit: usize,
    pub offset: usize,
}

pub(crate) fn normalize_tag_key(raw: &str) -> String {
    raw.trim()
        .to_ascii_lowercase()
        .replace(['-', '_'], " ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

/// Tags whose works stay out of search results and public submissions. Keep in lowercase.
pub(crate) const PRIVATE_INDEX_TAGS: &[&str] = &[
    "nsfw",
    "hentai",
    "adult",
    "erotica",
    "18+",
    "r18",
    "smut",
    "pornographic",
    "doujinshi-18",
];

pub(crate) fn has_private_index_tag(tags: &[String]) -> bool {
    tags.iter()
        .any(|t| PRIVATE_INDEX_TAGS.contains(&t.trim().to_ascii_lowercase().as_str()))
}

fn work_has_tag(tags: &[String], norm_key: &str) -> bool {
    tags.iter().any(|t| normalize_tag_key(t) == norm_key)
}

fn matches_format_tags(tags: &[String], format: &str) -> bool {
    let is_manhwa = tags.iter().any(|t| {
        let lower = t.trim().to_ascii_lowercase();
        matches!(
            lower.as_str(),
            "manhwa" | "webtoon" | "webtoons" | "korean" | "long strip" | "long-strip"
        )
    });
    let is_manhua = tags.iter().any(|t| {
        let lower = t.trim().to_ascii_lowercase();
        matches!(lower.as_str(), "manhua" | "chinese")
    });
    match format {
        "manhwa" => is_manhwa,
        "manhua" => is_manhua,
        "manga" => !is_manhwa && !is_manhua,
        _ => true,
    }
}

pub(crate) fn is_format_meta_tag(lower: &str) -> bool {
    matches!(
        lower,
        "manga"
            | "manhwa"
            | "manhua"
            | "webtoon"
            | "webtoons"
            | "korean"
            | "chinese"
            | "japanese"
            | "long strip"
            | "long-strip"
            | "full color"
            | "full-color"
    )
}

impl CatalogStore {
    pub fn list_works(
        &self,
        filter: &ListWorksFilter<'_>,
        viewer_sub: Option<&str>,
    ) -> Vec<WorkSummary> {
        let guard = self.works.read().expect("catalog lock");
        let norm_q = filter.query.map(normalize_text).filter(|q| !q.is_empty());
        let norm_tag = filter.tag.map(normalize_tag_key).filter(|t| !t.is_empty());
        let norm_subtag = filter
            .subtag
            .map(normalize_tag_key)
            .filter(|t| !t.is_empty());
        let norm_status = filter.status.and_then(|s| sanitize_status(Some(s)));
        let norm_format = filter
            .format
            .map(|f| f.trim().to_ascii_lowercase())
            .filter(|f| matches!(f.as_str(), "manga" | "manhwa" | "manhua"));
        let eff_year_min = filter.year.or(filter.year_min);
        let eff_year_max = filter.year.or(filter.year_max);
        let sort_mode = filter
            .sort
            .map(|s| s.trim().to_ascii_lowercase())
            .unwrap_or_default();

        let mut results: Vec<(f64, i64, i32, i16, i32, WorkSummary)> = guard
            .values()
            .filter_map(|w| {
                if let Some(st) = norm_status.as_deref() {
                    if w.status.as_deref() != Some(st) {
                        return None;
                    }
                }
                if let Some(tg) = norm_tag.as_deref() {
                    if !work_has_tag(&w.tags, tg) {
                        return None;
                    }
                }
                if let Some(stg) = norm_subtag.as_deref() {
                    if !work_has_tag(&w.tags, stg) {
                        return None;
                    }
                }
                if let Some(fmt) = norm_format.as_deref() {
                    if !matches_format_tags(&w.tags, fmt) {
                        return None;
                    }
                }
                if let Some(ymin) = eff_year_min {
                    match w.release_year {
                        Some(y) if y >= ymin => {}
                        _ => return None,
                    }
                }
                if let Some(ymax) = eff_year_max {
                    match w.release_year {
                        Some(y) if y <= ymax => {}
                        _ => return None,
                    }
                }
                let score = match &norm_q {
                    None => 1.0,
                    Some(q) => {
                        let author_match = w
                            .normalized_author
                            .as_deref()
                            .is_some_and(|a| a.contains(q));
                        if w.normalized_title.contains(q)
                            || author_match
                            || w.aliases.iter().any(|a| a.contains(q))
                        {
                            1.0
                        } else {
                            let sim = trigram_similarity(&w.normalized_title, q);
                            if sim >= 0.35 {
                                sim
                            } else {
                                return None;
                            }
                        }
                    }
                };
                let latest_activity_ms = w
                    .chapters
                    .values()
                    .filter_map(|c| c.published_at_ms)
                    .max()
                    .unwrap_or(0)
                    .max(
                        w.comments
                            .iter()
                            .map(|c| c.created_at_ms)
                            .max()
                            .unwrap_or(0),
                    )
                    .max(
                        w.ratings
                            .values()
                            .map(|r| r.updated_at_ms)
                            .max()
                            .unwrap_or(0),
                    );
                let discovery_pts = (w.anilist_popularity.unwrap_or(0).max(0) / 2500).min(120)
                    + (w.anilist_score.unwrap_or(0).max(0) as i32 / 2);
                Some((
                    score,
                    latest_activity_ms,
                    discovery_pts,
                    w.anilist_score.unwrap_or(0),
                    w.anilist_popularity.unwrap_or(0),
                    summarize(w, viewer_sub),
                ))
            })
            .collect();

        results.sort_by(|a, b| {
            let score_ord = if norm_q.is_some() {
                b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal)
            } else {
                std::cmp::Ordering::Equal
            };
            score_ord
                .then_with(|| match sort_mode.as_str() {
                    "comments" => {
                        b.5.comment_count
                            .cmp(&a.5.comment_count)
                            .then_with(|| b.5.rating_count.cmp(&a.5.rating_count))
                    }
                    "trending" => {
                        let a_eng = (a.5.comment_count as i64 * 5)
                            + (a.5.rating_count as i64 * 6)
                            + (a.5.chapter_count.min(200) as i64)
                            + (a.2 as i64);
                        let b_eng = (b.5.comment_count as i64 * 5)
                            + (b.5.rating_count as i64 * 6)
                            + (b.5.chapter_count.min(200) as i64)
                            + (b.2 as i64);
                        b_eng.cmp(&a_eng).then_with(|| b.1.cmp(&a.1)).then_with(|| {
                            b.5.average_rating
                                .partial_cmp(&a.5.average_rating)
                                .unwrap_or(std::cmp::Ordering::Equal)
                        })
                    }
                    "updated" => (b.5.chapter_count > 0)
                        .cmp(&(a.5.chapter_count > 0))
                        .then_with(|| b.1.cmp(&a.1))
                        .then_with(|| {
                            b.5.latest_chapter
                                .unwrap_or(-1.0)
                                .partial_cmp(&a.5.latest_chapter.unwrap_or(-1.0))
                                .unwrap_or(std::cmp::Ordering::Equal)
                        })
                        .then_with(|| b.5.chapter_count.cmp(&a.5.chapter_count)),
                    _ => {
                        b.5.average_rating
                            .partial_cmp(&a.5.average_rating)
                            .unwrap_or(std::cmp::Ordering::Equal)
                            .then_with(|| b.5.rating_count.cmp(&a.5.rating_count))
                            .then_with(|| b.3.cmp(&a.3))
                            .then_with(|| b.4.cmp(&a.4))
                    }
                })
                .then_with(|| a.5.work_id.cmp(&b.5.work_id))
        });

        results
            .into_iter()
            .skip(filter.offset)
            .take(filter.limit.clamp(1, 200))
            .map(|(_, _, _, _, _, s)| s)
            .collect()
    }
}

impl CatalogStore {
    pub fn get_work(&self, work_id: &str, viewer_sub: Option<&str>) -> Option<WorkSummary> {
        let guard = self.works.read().expect("catalog lock");
        guard.get(work_id).map(|w| summarize(w, viewer_sub))
    }

    pub fn rate_work(
        &self,
        work_id: &str,
        user_sub: &str,
        author_handle: &str,
        req: RateRequest,
    ) -> Option<WorkSummary> {
        let stars = req.stars.clamp(1, 5);
        let review = req
            .review
            .map(|r| r.trim().chars().take(2000).collect::<String>())
            .filter(|r| !r.is_empty());
        let mut guard = self.works.write().expect("catalog lock");
        let record = guard.get_mut(work_id)?;
        record.ratings.insert(
            user_sub.to_string(),
            RatingEntry {
                author_handle: author_handle.to_string(),
                stars,
                review,
                updated_at_ms: now_ms(),
            },
        );
        Some(summarize(record, Some(user_sub)))
    }

    pub fn list_reviews(&self, work_id: &str) -> Option<Vec<ReviewRecord>> {
        let guard = self.works.read().expect("catalog lock");
        let record = guard.get(work_id)?;
        let mut list: Vec<ReviewRecord> = record
            .ratings
            .values()
            .filter_map(|r| {
                let text = r.review.as_ref()?.trim();
                if text.is_empty() {
                    return None;
                }
                Some(ReviewRecord {
                    work_id: work_id.to_string(),
                    author_handle: r.author_handle.clone(),
                    stars: r.stars,
                    review: text.to_string(),
                    updated_at_ms: r.updated_at_ms,
                })
            })
            .collect();
        list.sort_by_key(|a| std::cmp::Reverse(a.updated_at_ms));
        Some(list)
    }

    pub fn list_comments(
        &self,
        work_id: &str,
        chapter: Option<f64>,
        sort: CommentSort,
        viewer_sub: Option<&str>,
    ) -> Option<Vec<CommentRecord>> {
        let guard = self.works.read().expect("catalog lock");
        let record = guard.get(work_id)?;
        let mut list: Vec<CommentRecord> = record
            .comments
            .iter()
            .filter(|c| c.is_visible())
            .filter(|c| match chapter {
                None => true,
                Some(ch) => c.chapter_number.is_some_and(|cn| (cn - ch).abs() < 0.001),
            })
            .map(|c| c.to_record(viewer_sub))
            .collect();
        match sort {
            CommentSort::New => list.sort_by_key(|a| std::cmp::Reverse(a.created_at_ms)),
            CommentSort::Top => list.sort_by(|a, b| {
                b.like_count
                    .cmp(&a.like_count)
                    .then_with(|| b.created_at_ms.cmp(&a.created_at_ms))
            }),
        }
        Some(list)
    }

    pub fn list_chapter_counts(&self, work_id: &str) -> Option<Vec<ChapterCommentCount>> {
        let guard = self.works.read().expect("catalog lock");
        let record = guard.get(work_id)?;
        let mut by_chapter: HashMap<i64, (f64, usize)> = HashMap::new();
        for c in record.comments.iter().filter(|c| c.is_visible()) {
            if let Some(ch) = c.chapter_number {
                let bucket = (ch * 1000.0).round() as i64;
                let entry = by_chapter.entry(bucket).or_insert((ch, 0));
                entry.1 += 1;
            }
        }
        let mut counts: Vec<ChapterCommentCount> = by_chapter
            .into_values()
            .map(|(chapter_number, count)| ChapterCommentCount {
                chapter_number,
                count,
            })
            .collect();
        counts.sort_by(|a, b| {
            a.chapter_number
                .partial_cmp(&b.chapter_number)
                .unwrap_or(std::cmp::Ordering::Equal)
        });
        Some(counts)
    }

    pub fn add_comment(
        &self,
        work_id: &str,
        user_sub: &str,
        author_handle: &str,
        req: PostCommentRequest,
    ) -> Option<CommentRecord> {
        let clean_body = req.body.trim();
        if clean_body.is_empty() {
            return None;
        }
        let mut guard = self.works.write().expect("catalog lock");
        let record = guard.get_mut(work_id)?;
        let stored = StoredComment {
            id: format!("cmt_{}", Uuid::new_v4().simple()),
            work_id: work_id.to_string(),
            chapter_number: req.chapter_number,
            user_sub: user_sub.to_string(),
            author_handle: author_handle.to_string(),
            body: clean_body.chars().take(MAX_COMMENT_CHARS).collect(),
            is_spoiler: req.is_spoiler,
            created_at_ms: now_ms(),
            deleted_at_ms: None,
            hidden_at_ms: None,
            votes: HashSet::new(),
            reports: HashSet::new(),
        };
        let out = stored.to_record(Some(user_sub));
        record.comments.push(stored);
        Some(out)
    }

    pub fn toggle_comment_vote(
        &self,
        work_id: &str,
        comment_id: &str,
        user_sub: &str,
    ) -> Option<CommentVoteResponse> {
        let mut guard = self.works.write().expect("catalog lock");
        let record = guard.get_mut(work_id)?;
        let comment = record
            .comments
            .iter_mut()
            .find(|c| c.id == comment_id && c.is_visible())?;
        let liked = if comment.votes.contains(user_sub) {
            comment.votes.remove(user_sub);
            false
        } else {
            comment.votes.insert(user_sub.to_string());
            true
        };
        Some(CommentVoteResponse {
            comment_id: comment.id.clone(),
            liked,
            like_count: comment.votes.len(),
        })
    }

    pub fn delete_comment(
        &self,
        work_id: &str,
        comment_id: &str,
        user_sub: &str,
    ) -> DeleteCommentOutcome {
        let mut guard = self.works.write().expect("catalog lock");
        let Some(record) = guard.get_mut(work_id) else {
            return DeleteCommentOutcome::NotFound;
        };
        let Some(comment) = record
            .comments
            .iter_mut()
            .find(|c| c.id == comment_id && c.deleted_at_ms.is_none())
        else {
            return DeleteCommentOutcome::NotFound;
        };
        if comment.user_sub != user_sub {
            return DeleteCommentOutcome::Forbidden;
        }
        comment.deleted_at_ms = Some(now_ms());
        DeleteCommentOutcome::Deleted
    }

    pub fn report_comment(
        &self,
        work_id: &str,
        comment_id: &str,
        reporter_sub: &str,
    ) -> Option<ReportCommentResponse> {
        let mut guard = self.works.write().expect("catalog lock");
        let record = guard.get_mut(work_id)?;
        let comment = record
            .comments
            .iter_mut()
            .find(|c| c.id == comment_id && c.deleted_at_ms.is_none())?;
        comment.reports.insert(reporter_sub.to_string());
        if comment.reports.len() >= AUTO_HIDE_REPORT_THRESHOLD && comment.hidden_at_ms.is_none() {
            comment.hidden_at_ms = Some(now_ms());
        }
        Some(ReportCommentResponse {
            comment_id: comment.id.clone(),
            reported: true,
            hidden: comment.hidden_at_ms.is_some(),
        })
    }

    pub fn list_work_chapters(&self, work_id: &str) -> Option<Vec<WorkChapterMetadata>> {
        let guard = self.works.read().expect("catalog lock");
        let record = guard.get(work_id)?;

        let mut comment_counts: HashMap<i64, (f64, usize)> = HashMap::new();
        for c in record.comments.iter().filter(|c| c.is_visible()) {
            if let Some(ch_num) = c.chapter_number.and_then(sanitize_chapter_number) {
                let entry = comment_counts
                    .entry(chapter_key(ch_num))
                    .or_insert((ch_num, 0));
                entry.1 += 1;
            }
        }

        let mut merged: HashMap<i64, WorkChapterMetadata> = HashMap::new();
        for (&k, ch) in &record.chapters {
            let count = comment_counts.get(&k).map(|(_, c)| *c).unwrap_or(0);
            merged.insert(
                k,
                WorkChapterMetadata {
                    chapter_number: ch.chapter_number,
                    volume_number: ch.volume_number,
                    chapter_title: ch.chapter_title.clone(),
                    published_at_ms: ch.published_at_ms,
                    comment_count: count,
                },
            );
        }
        for (k, (ch_num, count)) in comment_counts {
            merged.entry(k).or_insert(WorkChapterMetadata {
                chapter_number: ch_num,
                volume_number: None,
                chapter_title: String::new(),
                published_at_ms: None,
                comment_count: count,
            });
        }

        let mut list: Vec<WorkChapterMetadata> = merged.into_values().collect();
        list.sort_by(|a, b| {
            b.chapter_number
                .partial_cmp(&a.chapter_number)
                .unwrap_or(std::cmp::Ordering::Equal)
        });
        Some(list)
    }

    pub fn remove_work_chapter(&self, work_id: &str, number: f64, title: &str, published: i64) {
        let mut guard = self.works.write().expect("catalog lock");
        if let Some(record) = guard.get_mut(work_id) {
            record.chapters.retain(|key, ch| {
                *key != chapter_key(number)
                    || ch.chapter_title != title
                    || ch.published_at_ms != Some(published)
            });
        }
    }

    pub fn sync_work_chapters(
        &self,
        work_id: &str,
        chapters: Vec<ChapterMetadataInput>,
    ) -> Option<SyncChaptersResponse> {
        let mut guard = self.works.write().expect("catalog lock");
        let record = guard.get_mut(work_id)?;
        let mut synced_count = 0usize;

        for item in chapters.into_iter().take(MAX_CHAPTER_SYNC_BATCH) {
            let Some(ch_num) = sanitize_chapter_number(item.chapter_number) else {
                continue;
            };
            let vol = item.volume_number.and_then(sanitize_chapter_number);
            let title = sanitize_chapter_title(item.chapter_title.as_deref());
            let published = sanitize_published_at(item.published_at_ms);
            let key = chapter_key(ch_num);

            record
                .chapters
                .entry(key)
                .and_modify(|existing| {
                    if existing.chapter_title.is_empty() {
                        existing.chapter_title = title.clone();
                    }
                    if existing.volume_number.is_none() {
                        existing.volume_number = vol;
                    }
                    if existing.published_at_ms.is_none() {
                        existing.published_at_ms = published;
                    }
                })
                .or_insert(StoredChapter {
                    chapter_number: ch_num,
                    volume_number: vol,
                    chapter_title: title,
                    published_at_ms: published,
                });
            synced_count += 1;
        }

        Some(SyncChaptersResponse {
            work_id: record.work_id.clone(),
            synced_count,
            total_chapters: record.chapters.len(),
        })
    }

    pub fn update_work_metadata(
        &self,
        work_id: &str,
        req: UpdateWorkMetadataRequest,
        viewer_sub: Option<&str>,
    ) -> Option<WorkSummary> {
        let mut guard = self.works.write().expect("catalog lock");
        let record = guard.get_mut(work_id)?;
        if let Some(author) = sanitize_author(req.author.as_deref()) {
            record.normalized_author = Some(normalize_text(&author)).filter(|s| !s.is_empty());
            record.author = Some(author);
        }
        if let Some(synopsis) = sanitize_synopsis(req.synopsis.as_deref()) {
            record.synopsis = Some(synopsis);
        }
        if let Some(status) = sanitize_status(req.status.as_deref()) {
            record.status = Some(status);
        }
        if let Some(year) = sanitize_release_year(req.release_year) {
            record.release_year = Some(year);
        }
        if let Some(tags) = req.tags {
            let clean = sanitize_tags(Some(&tags));
            if !clean.is_empty() {
                record.tags = clean;
            }
        }
        Some(summarize(record, viewer_sub))
    }

    fn move_library_and_lists(&self, from: &str, into: &str) {
        let mut library = self.reading_lists.write().expect("reading lists lock");
        let moved: Vec<(String, String)> = library
            .keys()
            .filter(|(_, work_id)| work_id == from)
            .cloned()
            .collect();
        for key in moved {
            if let Some(entry) = library.remove(&key) {
                library
                    .entry((key.0, into.to_string()))
                    .and_modify(|cur| {
                        if entry.updated_at_ms > cur.updated_at_ms {
                            cur.status = entry.status.clone();
                            cur.updated_at_ms = entry.updated_at_ms;
                        }
                        if entry.progress_chapter > cur.progress_chapter {
                            cur.progress_chapter = entry.progress_chapter;
                        }
                        cur.is_favorite |= entry.is_favorite;
                    })
                    .or_insert(entry);
            }
        }
        drop(library);
        let mut lists = self.user_lists.write().expect("user lists lock");
        for list in lists.values_mut() {
            let Some(at) = list.items.iter().position(|i| i.work_id == from) else {
                continue;
            };
            if list.items.iter().any(|i| i.work_id == into) {
                let note = list.items.remove(at).note;
                for item in list.items.iter_mut().filter(|i| i.work_id == into) {
                    if item.note.is_empty() {
                        item.note = note.clone();
                    } else if !note.is_empty() && item.note != note {
                        item.note = format!("{}\n{note}", item.note);
                    }
                }
            } else {
                list.items[at].work_id = into.to_string();
            }
        }
    }

    fn move_proposals(&self, from: &str, into: &str, into_title: &str) {
        let mut guard = self.proposals.write().expect("proposals lock");
        let (moved, mut rest): (Vec<_>, Vec<_>) = guard
            .drain(..)
            .partition(|p| p.record.work_id.as_deref() == Some(from));
        for mut p in moved {
            p.key = p.key.replace(from, into);
            if let Some(same) = rest.iter_mut().find(|o| o.key == p.key) {
                same.record.submit_count += p.record.submit_count;
            } else {
                p.record.work_id = Some(into.to_string());
                p.record.work_title = Some(into_title.to_string());
                rest.push(p);
            }
        }
        *guard = rest;
    }

    pub fn enrich_work_metadata(
        &self,
        work_id: &str,
        enrichment: AnilistEnrichment,
        viewer_sub: Option<&str>,
    ) -> Option<WorkSummary> {
        let mut guard = self.works.write().expect("catalog lock");
        let record = guard.get(work_id)?;
        let identity = AnilistIdentity::new(&enrichment);
        if !identity.describes(
            &record.normalized_title,
            record.normalized_author.as_deref(),
            &record.external_ids,
        ) {
            return Some(summarize(record, viewer_sub));
        }

        let plan = identity.plan_merge(work_id, guard.values().map(to_candidate).collect());
        let mut target_id = work_id.to_string();
        if let Some((primary_id, absorbed)) = plan {
            if absorbed.iter().any(|id| id == work_id) {
                target_id = primary_id.clone();
            }
            for dup_id in &absorbed {
                self.move_library_and_lists(dup_id, &primary_id);
                if let (Some(dup), Some(primary)) =
                    (guard.remove(dup_id), guard.get_mut(&primary_id))
                {
                    self.move_proposals(dup_id, &primary_id, &primary.canonical_title);
                    if !dup.normalized_title.is_empty()
                        && dup.normalized_title != primary.normalized_title
                        && !primary.aliases.contains(&dup.normalized_title)
                    {
                        primary.aliases.push(dup.normalized_title.clone());
                        primary.alias_records.entry(dup.normalized_title).or_insert(
                            WorkAliasRecord {
                                title: dup.canonical_title,
                                kind: "merged".to_string(),
                            },
                        );
                    }
                    for a in dup.aliases {
                        if !primary.aliases.contains(&a) {
                            primary.aliases.push(a);
                        }
                    }
                    for (k, v) in dup.alias_records {
                        primary.alias_records.entry(k).or_insert(v);
                    }
                    for (k, v) in dup.ratings {
                        primary.ratings.entry(k).or_insert(v);
                    }
                    for mut c in dup.comments {
                        c.work_id = primary_id.clone();
                        primary.comments.push(c);
                    }
                    for (k, v) in dup.chapters {
                        primary.chapters.entry(k).or_insert(v);
                    }
                    for (k, v) in dup.tracker_listings {
                        primary.tracker_listings.entry(k).or_insert(v);
                    }
                    for (k, v) in dup.official_links {
                        primary.official_links.entry(k).or_insert(v);
                    }
                    for (k, v) in dup.source_availability {
                        primary
                            .source_availability
                            .entry(k)
                            .and_modify(|cur| {
                                cur.report_count += v.report_count;
                                if let Some(ch) = v.latest_chapter {
                                    cur.latest_chapter =
                                        Some(cur.latest_chapter.map_or(ch, |c| c.max(ch)));
                                }
                            })
                            .or_insert(v);
                    }
                    merge_external_ids(&mut primary.external_ids, &dup.external_ids);
                }
            }
        }

        let record = guard.get_mut(&target_id)?;
        merge_external_ids(&mut record.external_ids, &enrichment.external_ids);
        if record.author.is_none() {
            if let Some(author) = sanitize_author(enrichment.author.as_deref()) {
                record.normalized_author = Some(normalize_text(&author)).filter(|s| !s.is_empty());
                record.author = Some(author);
            }
        }
        if record.synopsis.is_none() {
            record.synopsis = sanitize_synopsis(enrichment.synopsis.as_deref());
        }
        if record.status.is_none() {
            record.status = sanitize_status(enrichment.status.as_deref());
        }
        if record.release_year.is_none() {
            record.release_year = sanitize_release_year(enrichment.release_year);
        }
        if let Some(clean_cover) = sanitize_cover_url(enrichment.cover_url.as_deref()) {
            if should_upgrade_cover(record.cover_url.as_deref(), &clean_cover) {
                record.cover_url = Some(clean_cover);
            }
        }
        if let Some(pop) = enrichment.popularity {
            record.anilist_popularity = Some(pop);
        }
        if let Some(score) = enrichment.average_score {
            record.anilist_score = Some(score);
        }
        if !enrichment.tags.is_empty() {
            record.tags = merge_tags(&record.tags, &enrichment.tags);
        }
        for raw_alias in &enrichment.aliases {
            if let Some((norm, title, kind)) = sanitize_alias_record(raw_alias) {
                if !record.aliases.contains(&norm) {
                    record.aliases.push(norm.clone());
                }
                record
                    .alias_records
                    .entry(norm)
                    .and_modify(|e| {
                        if e.kind == "community" {
                            e.kind = kind.clone();
                        }
                    })
                    .or_insert(WorkAliasRecord { title, kind });
            }
        }
        for raw_listing in &enrichment.tracker_listings {
            if let Some(listing) = sanitize_tracker_listing(raw_listing) {
                record
                    .tracker_listings
                    .insert(listing.tracker.clone(), listing);
            }
        }
        for raw_link in &enrichment.official_links {
            if let Some(link) = sanitize_official_link(raw_link) {
                record.official_links.insert(link.url.clone(), link);
            }
        }
        Some(summarize(record, viewer_sub))
    }

    pub fn record_tracker_and_source_signals(
        &self,
        work_id: &str,
        tracker_listings: &[TrackerListingRecord],
        source_signals: &[SourceAvailabilitySignal],
    ) {
        let mut guard = self.works.write().expect("catalog lock");
        let Some(record) = guard.get_mut(work_id) else {
            return;
        };
        let now = now_ms();
        let known_titles = to_candidate(record).titles;
        for raw_listing in tracker_listings.iter().take(8) {
            if let Some(listing) = sanitize_tracker_listing(raw_listing) {
                if !listing.listed_title.is_empty() {
                    let alias_in = WorkAliasRecord {
                        title: listing.listed_title.clone(),
                        kind: listing.tracker.clone(),
                    };
                    if let Some((norm, title, kind)) = sanitize_alias_record(&alias_in)
                        .filter(|(norm, ..)| title_fits(norm, &known_titles, false))
                    {
                        if !record.aliases.contains(&norm) {
                            record.aliases.push(norm.clone());
                        }
                        record
                            .alias_records
                            .entry(norm)
                            .or_insert(WorkAliasRecord { title, kind });
                    }
                }
                record
                    .tracker_listings
                    .entry(listing.tracker.clone())
                    .and_modify(|e| {
                        if e.listed_title.is_empty() && !listing.listed_title.is_empty() {
                            e.listed_title = listing.listed_title.clone();
                        }
                        if e.url.is_none() {
                            e.url = listing.url.clone();
                        }
                    })
                    .or_insert(listing);
            }
        }
        for raw_sig in source_signals.iter().take(12) {
            if let Some((source_key, lang, latest_chapter)) = sanitize_source_signal(raw_sig) {
                record
                    .source_availability
                    .entry(source_key.clone())
                    .and_modify(|e| {
                        if lang != "unknown" {
                            e.lang = lang.clone();
                        }
                        e.latest_chapter = match (e.latest_chapter, latest_chapter) {
                            (Some(a), Some(b)) => Some(a.max(b)),
                            (a, b) => a.or(b),
                        };
                        e.report_count += 1;
                        e.updated_at_ms = now;
                    })
                    .or_insert(SourceAvailabilityRecord {
                        source_key,
                        lang,
                        latest_chapter,
                        report_count: 1,
                        updated_at_ms: now,
                    });
            }
        }
    }

    pub fn catalog_check(
        &self,
        items: &[CatalogCheckItem],
        viewer_sub: Option<&str>,
    ) -> Vec<CatalogCheckResult> {
        let guard = self.works.read().expect("catalog lock");
        let mut results = Vec::with_capacity(items.len());
        for item in items {
            let matched =
                find_in(&guard, &WorkQuery::from_check(item)).and_then(|m| guard.get(&m.work_id));

            if let Some(record) = matched {
                let summary = summarize(record, viewer_sub);
                let needs_metadata = summary.synopsis.is_none()
                    || summary.author.is_none()
                    || summary.cover_url.is_none();
                let needs_chapters = compute_needs_chapters(
                    item.local_max_chapter,
                    item.local_chapter_count,
                    summary.latest_chapter,
                    summary.chapter_count,
                );
                let aliases: Vec<String> = record
                    .alias_records
                    .values()
                    .take(16)
                    .map(|a| a.title.clone())
                    .collect();
                results.push(CatalogCheckResult {
                    key: item.key.clone(),
                    exists: true,
                    needs_metadata,
                    needs_chapters,
                    server_latest_chapter: summary.latest_chapter,
                    server_chapter_count: summary.chapter_count,
                    aliases,
                    work: Some(summary),
                });
            } else {
                let needs_chapters =
                    item.local_max_chapter.is_some() || item.local_chapter_count.unwrap_or(0) > 0;
                results.push(CatalogCheckResult {
                    key: item.key.clone(),
                    exists: false,
                    needs_metadata: true,
                    needs_chapters,
                    server_latest_chapter: None,
                    server_chapter_count: 0,
                    aliases: Vec::new(),
                    work: None,
                });
            }
        }
        results
    }

    pub fn get_work_details(&self, work_id: &str) -> Option<WorkMetadataDetailsResponse> {
        let guard = self.works.read().expect("catalog lock");
        let record = guard.get(work_id)?;
        let mut aliases: Vec<WorkAliasRecord> = record.alias_records.values().cloned().collect();
        aliases.sort_by(|a, b| a.title.cmp(&b.title));
        let mut tracker_listings: Vec<TrackerListingRecord> =
            record.tracker_listings.values().cloned().collect();
        tracker_listings.sort_by(|a, b| a.tracker.cmp(&b.tracker));
        let mut official_links: Vec<OfficialLinkRecord> =
            record.official_links.values().cloned().collect();
        official_links.sort_by(|a, b| a.site.cmp(&b.site));
        let mut source_availability: Vec<SourceAvailabilityRecord> =
            record.source_availability.values().cloned().collect();
        source_availability.sort_by_key(|a| std::cmp::Reverse(a.report_count));

        let mut score_distribution = [0usize; 5];
        for rating in record.ratings.values() {
            if (1..=5).contains(&rating.stars) {
                score_distribution[(rating.stars - 1) as usize] += 1;
            }
        }

        let target_tags: std::collections::HashSet<String> = record
            .tags
            .iter()
            .map(|t| t.trim().to_ascii_lowercase())
            .filter(|t| !t.is_empty())
            .collect();
        let mut scored_similar: Vec<(usize, WorkSummary)> = if target_tags.is_empty() {
            Vec::new()
        } else {
            guard
                .values()
                .filter(|other| other.work_id != work_id)
                .filter_map(|other| {
                    let overlap = other
                        .tags
                        .iter()
                        .filter(|t| target_tags.contains(&t.trim().to_ascii_lowercase()))
                        .count();
                    if overlap == 0 {
                        None
                    } else {
                        Some((overlap, summarize(other, None)))
                    }
                })
                .collect()
        };
        scored_similar.sort_by(|a, b| {
            b.0.cmp(&a.0)
                .then_with(|| {
                    b.1.average_rating
                        .partial_cmp(&a.1.average_rating)
                        .unwrap_or(std::cmp::Ordering::Equal)
                })
                .then_with(|| b.1.rating_count.cmp(&a.1.rating_count))
                .then_with(|| a.1.work_id.cmp(&b.1.work_id))
        });
        let similar_works = scored_similar.into_iter().take(6).map(|(_, s)| s).collect();

        Some(WorkMetadataDetailsResponse {
            work_id: work_id.to_string(),
            aliases,
            tracker_listings,
            official_links,
            source_availability,
            score_distribution,
            similar_works,
        })
    }

    pub fn list_works_needing_cover_mirror(
        &self,
        limit: usize,
    ) -> Vec<(String, String, Option<String>)> {
        let guard = self.works.read().expect("catalog lock");
        guard
            .values()
            .filter(|w| {
                w.cover_url
                    .as_deref()
                    .is_none_or(|u| !is_self_hosted_cover_url(u))
            })
            .take(limit)
            .map(|w| {
                (
                    w.work_id.clone(),
                    w.canonical_title.clone(),
                    w.cover_url.clone(),
                )
            })
            .collect()
    }

    pub fn set_mirrored_cover_url(&self, work_id: &str, cover_url: &str) -> bool {
        if !is_self_hosted_cover_url(cover_url) {
            return false;
        }
        let mut guard = self.works.write().expect("catalog lock");
        let Some(record) = guard.get_mut(work_id) else {
            return false;
        };
        record.cover_url = Some(cover_url.to_string());
        true
    }

    pub fn stats(&self) -> CatalogStatsResponse {
        let guard = self.works.read().expect("catalog lock");
        let work_count = guard.len();
        let rating_count: usize = guard.values().map(|w| w.ratings.len()).sum();
        let comment_count: usize = guard
            .values()
            .map(|w| w.comments.iter().filter(|c| c.is_visible()).count())
            .sum();
        let mirrored_cover_count = guard
            .values()
            .filter(|w| {
                w.cover_url
                    .as_deref()
                    .is_some_and(|u| u.starts_with("/v1/media/covers/"))
            })
            .count();
        let enriched_work_count = guard
            .values()
            .filter(|w| w.external_ids.anilist.is_some() || !w.tracker_listings.is_empty())
            .count();
        let alias_count: usize = guard.values().map(|w| w.alias_records.len()).sum();
        let source_signal_count: usize = guard.values().map(|w| w.source_availability.len()).sum();
        CatalogStatsResponse {
            work_count,
            rating_count,
            comment_count,
            storage_backend: "memory".to_string(),
            mirrored_cover_count,
            enriched_work_count,
            alias_count,
            source_signal_count,
        }
    }

    pub fn sitemap_index_page(&self, page: usize, page_size: usize) -> SitemapIndexResponse {
        let clamped_page = page.max(1);
        let clamped_size = page_size.clamp(1, 25_000);
        let works_guard = self.works.read().expect("catalog lock");
        let mut all_works: Vec<SitemapWorkEntry> = works_guard
            .values()
            .filter(|w| !has_private_index_tag(&w.tags))
            .map(|w| SitemapWorkEntry {
                work_id: w.work_id.clone(),
                updated_at_ms: 0,
            })
            .collect();
        all_works.sort_by(|a, b| {
            b.updated_at_ms
                .cmp(&a.updated_at_ms)
                .then_with(|| a.work_id.cmp(&b.work_id))
        });
        let total_works = all_works.len();
        let total_pages = total_works.div_ceil(clamped_size).max(1);
        let offset = clamped_page.saturating_sub(1).saturating_mul(clamped_size);
        let works = all_works
            .into_iter()
            .skip(offset)
            .take(clamped_size)
            .collect();

        let lists = if clamped_page == 1 {
            let lists_guard = self.user_lists.read().expect("user lists lock");
            let mut lists: Vec<SitemapSlugEntry> = lists_guard
                .values()
                .filter(|l| l.visibility == "public" && !l.is_nsfw)
                .map(|l| SitemapSlugEntry {
                    slug: l.slug.clone(),
                    updated_at_ms: l.updated_at_ms,
                })
                .collect();
            lists.sort_by(|a, b| {
                b.updated_at_ms
                    .cmp(&a.updated_at_ms)
                    .then_with(|| a.slug.cmp(&b.slug))
            });
            lists
        } else {
            Vec::new()
        };

        SitemapIndexResponse {
            works,
            lists,
            creator_series: Vec::new(),
            page: clamped_page,
            page_size: clamped_size,
            total_works,
            total_pages,
        }
    }

    pub fn admin_overview(
        &self,
        sort: AdminChapterSort,
        limit: usize,
        offset: usize,
    ) -> AdminOverviewResponse {
        let works = self.works.read().expect("catalog lock");
        let reading_lists = self.reading_lists.read().expect("reading list lock");
        let user_lists = self.user_lists.read().expect("user lists lock");

        let mut out = AdminOverviewResponse::default();
        let mut commenters: HashSet<&str> = HashSet::new();
        let mut accounts: HashSet<&str> = HashSet::new();
        let mut rows: HashMap<(&str, i64), AdminChapterRow> = HashMap::new();

        for work in works.values() {
            accounts.extend(work.ratings.keys().map(String::as_str));
            let mut has_comments = false;
            for c in &work.comments {
                accounts.insert(&c.user_sub);
                accounts.extend(c.votes.iter().map(String::as_str));
                if c.deleted_at_ms.is_some() {
                    out.deleted_comments += 1;
                    continue;
                }
                has_comments = true;
                commenters.insert(&c.user_sub);
                let hidden = c.hidden_at_ms.is_some();
                if hidden {
                    out.hidden_comments += 1;
                } else {
                    out.visible_comments += 1;
                }
                if !c.reports.is_empty() {
                    out.reported_comments += 1;
                }
                let Some(ch) = c.chapter_number else {
                    continue;
                };
                let row = rows
                    .entry((work.work_id.as_str(), (ch * 1000.0).round() as i64))
                    .or_insert_with(|| AdminChapterRow {
                        work_id: work.work_id.clone(),
                        title: work.canonical_title.clone(),
                        chapter_number: ch,
                        comment_count: 0,
                        hidden_count: 0,
                        last_comment_at_ms: 0,
                    });
                if hidden {
                    row.hidden_count += 1;
                } else {
                    row.comment_count += 1;
                }
                row.last_comment_at_ms = row.last_comment_at_ms.max(c.created_at_ms);
            }
            out.commented_works += usize::from(has_comments);
        }
        accounts.extend(reading_lists.keys().map(|(sub, _)| sub.as_str()));
        for list in user_lists.values() {
            accounts.insert(&list.owner_sub);
            accounts.extend(list.followers.iter().map(String::as_str));
        }
        out.commenters = commenters.len();
        out.active_accounts = accounts.len();
        out.commented_chapters = rows.len();

        let mut chapters: Vec<AdminChapterRow> = rows.into_values().collect();
        chapters.sort_by(|a, b| {
            let by_count = match sort {
                AdminChapterSort::Most => b.comment_count.cmp(&a.comment_count),
                AdminChapterSort::Recent => std::cmp::Ordering::Equal,
            };
            by_count
                .then(b.last_comment_at_ms.cmp(&a.last_comment_at_ms))
                .then(a.work_id.cmp(&b.work_id))
                .then(a.chapter_number.total_cmp(&b.chapter_number))
        });
        out.chapters = chapters.into_iter().skip(offset).take(limit).collect();
        out
    }

    pub fn list_user_library(
        &self,
        user_sub: &str,
        status_filter: Option<&str>,
    ) -> Vec<UserLibraryEntry> {
        let works = self.works.read().expect("catalog lock");
        let lists = self.reading_lists.read().expect("reading list lock");
        let norm_status = sanitize_reading_status(status_filter);
        let mut entries: Vec<UserLibraryEntry> = lists
            .iter()
            .filter_map(|((sub, work_id), entry)| {
                if sub != user_sub {
                    return None;
                }
                if let Some(st) = norm_status.as_deref() {
                    if entry.status != st {
                        return None;
                    }
                }
                let record = works.get(work_id)?;
                Some(UserLibraryEntry {
                    work: summarize(record, Some(user_sub)),
                    status: entry.status.clone(),
                    progress_chapter: entry.progress_chapter,
                    is_favorite: entry.is_favorite,
                    updated_at_ms: entry.updated_at_ms,
                })
            })
            .collect();
        entries.sort_by(|a, b| {
            b.updated_at_ms
                .cmp(&a.updated_at_ms)
                .then_with(|| a.work.canonical_title.cmp(&b.work.canonical_title))
        });
        entries
    }

    pub fn upsert_user_library(
        &self,
        user_sub: &str,
        work_id: &str,
        req: UpsertUserLibraryRequest,
    ) -> Option<UserLibraryEntry> {
        let works = self.works.read().expect("catalog lock");
        let record = works.get(work_id)?;
        let summary = summarize(record, Some(user_sub));
        drop(works);

        let now = now_ms();
        let mut lists = self.reading_lists.write().expect("reading list lock");
        let key = (user_sub.to_string(), work_id.to_string());
        let existing = lists.get(&key).cloned();

        let status = sanitize_reading_status(req.status.as_deref())
            .or_else(|| existing.as_ref().map(|e| e.status.clone()))
            .unwrap_or_else(|| "plan_to_read".to_string());
        let progress_chapter = match req.progress_chapter {
            Some(ch) => sanitize_chapter_number(ch),
            None => existing.as_ref().and_then(|e| e.progress_chapter),
        };
        let is_favorite = req
            .is_favorite
            .unwrap_or_else(|| existing.as_ref().is_some_and(|e| e.is_favorite));

        let stored = StoredLibraryEntry {
            status: status.clone(),
            progress_chapter,
            is_favorite,
            updated_at_ms: now,
        };
        lists.insert(key, stored);

        Some(UserLibraryEntry {
            work: summary,
            status,
            progress_chapter,
            is_favorite,
            updated_at_ms: now,
        })
    }

    pub fn delete_user_library(&self, user_sub: &str, work_id: &str) -> bool {
        let mut lists = self.reading_lists.write().expect("reading list lock");
        lists
            .remove(&(user_sub.to_string(), work_id.to_string()))
            .is_some()
    }

    fn summarize_user_list(
        list: &StoredUserList,
        works: &HashMap<String, WorkRecord>,
        viewer_sub: Option<&str>,
    ) -> UserListSummary {
        let mut ordered = list.items.clone();
        ordered.sort_by_key(|i| (i.position, i.added_at_ms));
        let preview_covers: Vec<String> = ordered
            .iter()
            .filter_map(|i| works.get(&i.work_id).and_then(|w| w.cover_url.clone()))
            .take(4)
            .collect();
        UserListSummary {
            list_id: list.list_id.clone(),
            slug: list.slug.clone(),
            owner_handle: list.owner_handle.clone(),
            title: list.title.clone(),
            description: list.description.clone(),
            visibility: list.visibility.clone(),
            is_nsfw: list.is_nsfw,
            source_category_key: list.source_category_key.clone(),
            item_count: list
                .items
                .iter()
                .filter(|i| works.contains_key(&i.work_id))
                .count(),
            follower_count: list.followers.len(),
            preview_covers,
            is_owner: viewer_sub.is_some_and(|s| s == list.owner_sub),
            is_following: viewer_sub.is_some_and(|s| list.followers.contains(s)),
            created_at_ms: list.created_at_ms,
            updated_at_ms: list.updated_at_ms,
        }
    }

    pub fn list_public_lists(
        &self,
        query: Option<&str>,
        sort: &str,
        include_nsfw: bool,
        limit: usize,
        offset: usize,
        viewer_sub: Option<&str>,
    ) -> PublicListsResponse {
        let works = self.works.read().expect("catalog lock");
        let lists = self.user_lists.read().expect("user lists lock");
        let q = query
            .map(|s| s.trim().to_ascii_lowercase())
            .filter(|s| !s.is_empty());

        let mut matched: Vec<UserListSummary> = lists
            .values()
            .filter(|l| l.visibility == "public")
            .filter(|l| include_nsfw || !l.is_nsfw)
            .filter(|l| {
                let Some(ref q) = q else {
                    return true;
                };
                l.title.to_ascii_lowercase().contains(q)
                    || l.description.to_ascii_lowercase().contains(q)
                    || l.owner_handle.to_ascii_lowercase().contains(q)
            })
            .map(|l| Self::summarize_user_list(l, &works, viewer_sub))
            .collect();

        match sort {
            "recent" => matched.sort_by(|a, b| {
                b.updated_at_ms
                    .cmp(&a.updated_at_ms)
                    .then_with(|| b.follower_count.cmp(&a.follower_count))
            }),
            _ => matched.sort_by(|a, b| {
                b.follower_count
                    .cmp(&a.follower_count)
                    .then_with(|| b.item_count.cmp(&a.item_count))
                    .then_with(|| b.updated_at_ms.cmp(&a.updated_at_ms))
            }),
        }

        let total = matched.len();
        let page = matched
            .into_iter()
            .skip(offset)
            .take(limit.clamp(1, 100))
            .collect();
        PublicListsResponse { lists: page, total }
    }

    pub fn get_user_list(
        &self,
        id_or_slug: &str,
        viewer_sub: Option<&str>,
    ) -> Option<UserListDetailResponse> {
        let works = self.works.read().expect("catalog lock");
        let lists = self.user_lists.read().expect("user lists lock");
        let list = lists
            .get(id_or_slug)
            .or_else(|| lists.values().find(|l| l.slug == id_or_slug))?;
        if list.visibility == "private" && viewer_sub != Some(list.owner_sub.as_str()) {
            return None;
        }
        let summary = Self::summarize_user_list(list, &works, viewer_sub);
        let mut ordered = list.items.clone();
        ordered.sort_by_key(|i| (i.position, i.added_at_ms));
        let items = ordered
            .into_iter()
            .filter_map(|item| {
                let work = works.get(&item.work_id)?;
                Some(UserListItemRecord {
                    work: summarize(work, viewer_sub),
                    position: item.position,
                    note: item.note,
                    added_at_ms: item.added_at_ms,
                })
            })
            .collect();
        Some(UserListDetailResponse {
            list: summary,
            items,
        })
    }

    pub fn list_my_lists(&self, user_sub: &str) -> MyListsResponse {
        let works = self.works.read().expect("catalog lock");
        let lists = self.user_lists.read().expect("user lists lock");
        let mut owned: Vec<UserListSummary> = lists
            .values()
            .filter(|l| l.owner_sub == user_sub)
            .map(|l| Self::summarize_user_list(l, &works, Some(user_sub)))
            .collect();
        owned.sort_by_key(|a| std::cmp::Reverse(a.updated_at_ms));

        let mut following: Vec<UserListSummary> = lists
            .values()
            .filter(|l| l.owner_sub != user_sub && l.followers.contains(user_sub))
            .filter(|l| l.visibility != "private")
            .map(|l| Self::summarize_user_list(l, &works, Some(user_sub)))
            .collect();
        following.sort_by_key(|a| std::cmp::Reverse(a.updated_at_ms));

        MyListsResponse { owned, following }
    }

    pub fn create_user_list(
        &self,
        owner_sub: &str,
        owner_handle: &str,
        req: CreateUserListRequest,
    ) -> Option<UserListSummary> {
        let title = sanitize_list_title(&req.title)?;
        let description = sanitize_list_description(req.description.as_deref());
        let visibility = sanitize_list_visibility(req.visibility.as_deref())
            .unwrap_or_else(|| "private".to_string());
        let is_nsfw = req.is_nsfw.unwrap_or(false);
        let source_category_key = sanitize_source_category_key(req.source_category_key.as_deref());
        let now = now_ms();

        let works = self.works.read().expect("catalog lock");
        let mut items = Vec::new();
        if let Some(raw_items) = req.items {
            let mut seen = HashSet::new();
            for (idx, item) in raw_items.into_iter().take(MAX_LIST_ITEMS).enumerate() {
                if !works.contains_key(&item.work_id) || !seen.insert(item.work_id.clone()) {
                    continue;
                }
                items.push(StoredUserListItem {
                    work_id: item.work_id,
                    position: idx as i32,
                    note: sanitize_list_note(item.note.as_deref()),
                    added_at_ms: now,
                });
            }
        }

        let list_id = format!("lst_{}", Uuid::new_v4().simple());
        let slug = make_list_slug(&title);
        let stored = StoredUserList {
            list_id: list_id.clone(),
            slug,
            owner_sub: owner_sub.to_string(),
            owner_handle: owner_handle.to_string(),
            title,
            description,
            visibility,
            is_nsfw,
            source_category_key,
            items,
            followers: HashSet::new(),
            created_at_ms: now,
            updated_at_ms: now,
        };
        let summary = Self::summarize_user_list(&stored, &works, Some(owner_sub));
        let mut lists = self.user_lists.write().expect("user lists lock");
        lists.insert(list_id, stored);
        Some(summary)
    }

    pub fn update_user_list(
        &self,
        owner_sub: &str,
        list_id: &str,
        req: UpdateUserListRequest,
    ) -> Option<UserListSummary> {
        let works = self.works.read().expect("catalog lock");
        let mut lists = self.user_lists.write().expect("user lists lock");
        let list = lists.get_mut(list_id)?;
        if list.owner_sub != owner_sub {
            return None;
        }
        if let Some(t) = req.title.as_deref().and_then(sanitize_list_title) {
            list.title = t;
        }
        if let Some(d) = req.description.as_deref() {
            list.description = sanitize_list_description(Some(d));
        }
        if let Some(v) = sanitize_list_visibility(req.visibility.as_deref()) {
            list.visibility = v;
        }
        if let Some(nsfw) = req.is_nsfw {
            list.is_nsfw = nsfw;
        }
        list.updated_at_ms = now_ms();
        Some(Self::summarize_user_list(list, &works, Some(owner_sub)))
    }

    pub fn delete_user_list(&self, owner_sub: &str, list_id: &str) -> bool {
        let mut lists = self.user_lists.write().expect("user lists lock");
        if lists.get(list_id).is_some_and(|l| l.owner_sub == owner_sub) {
            lists.remove(list_id);
            true
        } else {
            false
        }
    }

    pub fn replace_user_list_items(
        &self,
        owner_sub: &str,
        list_id: &str,
        raw_items: Vec<UserListItemInput>,
    ) -> Option<UserListDetailResponse> {
        let works = self.works.read().expect("catalog lock");
        let mut lists = self.user_lists.write().expect("user lists lock");
        let list = lists.get_mut(list_id)?;
        if list.owner_sub != owner_sub {
            return None;
        }
        let now = now_ms();
        let mut seen = HashSet::new();
        let mut next_items = Vec::new();
        for (idx, item) in raw_items.into_iter().take(MAX_LIST_ITEMS).enumerate() {
            if !works.contains_key(&item.work_id) || !seen.insert(item.work_id.clone()) {
                continue;
            }
            next_items.push(StoredUserListItem {
                work_id: item.work_id,
                position: idx as i32,
                note: sanitize_list_note(item.note.as_deref()),
                added_at_ms: now,
            });
        }
        list.items = next_items;
        list.updated_at_ms = now;
        let summary = Self::summarize_user_list(list, &works, Some(owner_sub));
        let items = list
            .items
            .iter()
            .filter_map(|item| {
                let work = works.get(&item.work_id)?;
                Some(UserListItemRecord {
                    work: summarize(work, Some(owner_sub)),
                    position: item.position,
                    note: item.note.clone(),
                    added_at_ms: item.added_at_ms,
                })
            })
            .collect();
        Some(UserListDetailResponse {
            list: summary,
            items,
        })
    }

    pub fn sync_category_lists(
        &self,
        owner_sub: &str,
        owner_handle: &str,
        categories: Vec<SyncCategoryListInput>,
    ) -> Vec<UserListSummary> {
        let works = self.works.read().expect("catalog lock");
        let mut lists = self.user_lists.write().expect("user lists lock");
        let now = now_ms();
        let mut out = Vec::new();

        for cat in categories.into_iter().take(MAX_SYNC_CATEGORIES_BATCH) {
            let Some(cat_key) = sanitize_source_category_key(Some(&cat.source_category_key)) else {
                continue;
            };
            let Some(title) = sanitize_list_title(&cat.title) else {
                continue;
            };
            let existing_id = lists
                .values()
                .find(|l| {
                    l.owner_sub == owner_sub
                        && l.source_category_key.as_deref() == Some(cat_key.as_str())
                })
                .map(|l| l.list_id.clone());

            let mut seen = HashSet::new();
            let mut valid_ids = Vec::new();
            for wid in cat.work_ids.into_iter().take(MAX_LIST_ITEMS) {
                if works.contains_key(&wid) && seen.insert(wid.clone()) {
                    valid_ids.push(wid);
                }
            }

            if let Some(list_id) = existing_id {
                if let Some(list) = lists.get_mut(&list_id) {
                    list.title = title;
                    list.owner_handle = owner_handle.to_string();
                    if let Some(desc) = cat.description.as_deref() {
                        list.description = sanitize_list_description(Some(desc));
                    }
                    if let Some(vis) = sanitize_list_visibility(cat.visibility.as_deref()) {
                        list.visibility = vis;
                    }
                    if let Some(nsfw) = cat.is_nsfw {
                        list.is_nsfw = nsfw;
                    }
                    let existing_notes: HashMap<String, (String, i64)> = list
                        .items
                        .iter()
                        .map(|i| (i.work_id.clone(), (i.note.clone(), i.added_at_ms)))
                        .collect();
                    list.items = valid_ids
                        .into_iter()
                        .enumerate()
                        .map(|(idx, wid)| {
                            let (note, added_at_ms) = existing_notes
                                .get(&wid)
                                .cloned()
                                .unwrap_or_else(|| (String::new(), now));
                            StoredUserListItem {
                                work_id: wid,
                                position: idx as i32,
                                note,
                                added_at_ms,
                            }
                        })
                        .collect();
                    list.updated_at_ms = now;
                    out.push(Self::summarize_user_list(list, &works, Some(owner_sub)));
                }
            } else {
                let list_id = format!("lst_{}", Uuid::new_v4().simple());
                let slug = make_list_slug(&title);
                let items = valid_ids
                    .into_iter()
                    .enumerate()
                    .map(|(idx, wid)| StoredUserListItem {
                        work_id: wid,
                        position: idx as i32,
                        note: String::new(),
                        added_at_ms: now,
                    })
                    .collect();
                let stored = StoredUserList {
                    list_id: list_id.clone(),
                    slug,
                    owner_sub: owner_sub.to_string(),
                    owner_handle: owner_handle.to_string(),
                    title,
                    description: sanitize_list_description(cat.description.as_deref()),
                    visibility: sanitize_list_visibility(cat.visibility.as_deref())
                        .unwrap_or_else(|| "private".to_string()),
                    is_nsfw: cat.is_nsfw.unwrap_or(false),
                    source_category_key: Some(cat_key),
                    items,
                    followers: HashSet::new(),
                    created_at_ms: now,
                    updated_at_ms: now,
                };
                out.push(Self::summarize_user_list(&stored, &works, Some(owner_sub)));
                lists.insert(list_id, stored);
            }
        }
        out
    }

    pub fn toggle_follow_list(
        &self,
        id_or_slug: &str,
        user_sub: &str,
    ) -> Option<FollowListResponse> {
        let mut lists = self.user_lists.write().expect("user lists lock");
        let list_id = lists
            .get(id_or_slug)
            .or_else(|| lists.values().find(|l| l.slug == id_or_slug))
            .map(|l| l.list_id.clone())?;
        let list = lists.get_mut(&list_id)?;
        if list.visibility == "private" && list.owner_sub != user_sub {
            return None;
        }
        let following = if list.followers.contains(user_sub) {
            list.followers.remove(user_sub);
            false
        } else {
            list.followers.insert(user_sub.to_string());
            true
        };
        Some(FollowListResponse {
            list_id,
            following,
            follower_count: list.followers.len(),
        })
    }

    pub fn clone_list(
        &self,
        id_or_slug: &str,
        user_sub: &str,
        user_handle: &str,
        req: CloneListRequest,
    ) -> Option<CloneListResponse> {
        let works = self.works.read().expect("catalog lock");
        let mut lists = self.user_lists.write().expect("user lists lock");
        let source = lists
            .get(id_or_slug)
            .or_else(|| lists.values().find(|l| l.slug == id_or_slug))?
            .clone();
        if source.visibility == "private" && source.owner_sub != user_sub {
            return None;
        }
        let title = req
            .title
            .as_deref()
            .and_then(sanitize_list_title)
            .unwrap_or_else(|| source.title.clone());
        let now = now_ms();
        let list_id = format!("lst_{}", Uuid::new_v4().simple());
        let slug = make_list_slug(&title);
        let cloned_items: Vec<StoredUserListItem> = source
            .items
            .iter()
            .filter(|i| works.contains_key(&i.work_id))
            .cloned()
            .collect();
        let stored = StoredUserList {
            list_id: list_id.clone(),
            slug,
            owner_sub: user_sub.to_string(),
            owner_handle: user_handle.to_string(),
            title,
            description: source.description,
            visibility: "private".to_string(),
            is_nsfw: source.is_nsfw,
            source_category_key: None,
            items: cloned_items.clone(),
            followers: HashSet::new(),
            created_at_ms: now,
            updated_at_ms: now,
        };
        let summary = Self::summarize_user_list(&stored, &works, Some(user_sub));
        lists.insert(list_id, stored);
        drop(lists);
        drop(works);

        let mut added_to_library = 0usize;
        if req.add_to_library.unwrap_or(true) {
            let mut reading = self.reading_lists.write().expect("reading list lock");
            for item in &cloned_items {
                let key = (user_sub.to_string(), item.work_id.clone());
                if let std::collections::hash_map::Entry::Vacant(e) = reading.entry(key) {
                    e.insert(StoredLibraryEntry {
                        status: "plan_to_read".to_string(),
                        progress_chapter: None,
                        is_favorite: false,
                        updated_at_ms: now,
                    });
                    added_to_library += 1;
                }
            }
        }

        Some(CloneListResponse {
            list: summary,
            added_to_library,
        })
    }

    pub fn list_genres(&self, parent: Option<&str>, limit: usize) -> Vec<GenreCount> {
        let works = self.works.read().expect("catalog lock");
        let norm_parent = parent.map(normalize_tag_key).filter(|p| !p.is_empty());
        let mut counts: HashMap<String, usize> = HashMap::new();
        for w in works.values() {
            if let Some(p) = norm_parent.as_deref() {
                if !work_has_tag(&w.tags, p) {
                    continue;
                }
            }
            let mut seen = HashSet::new();
            for t in &w.tags {
                let norm = normalize_tag_key(t);
                if norm.is_empty() || is_format_meta_tag(&norm) {
                    continue;
                }
                if norm_parent.as_deref() == Some(norm.as_str()) {
                    continue;
                }
                if seen.insert(norm.clone()) {
                    *counts.entry(norm).or_insert(0) += 1;
                }
            }
        }
        let mut list: Vec<GenreCount> = counts
            .into_iter()
            .map(|(tag, count)| GenreCount { tag, count })
            .collect();
        list.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| a.tag.cmp(&b.tag)));
        list.truncate(limit.clamp(1, 50));
        list
    }

    pub fn list_rankings(
        &self,
        genre: Option<&str>,
        subgenre: Option<&str>,
        format: Option<&str>,
        limit: usize,
        viewer_sub: Option<&str>,
    ) -> Vec<RankedWorkEntry> {
        let works = self.works.read().expect("catalog lock");
        let lists = self.reading_lists.read().expect("reading list lock");

        let norm_genre = genre.map(normalize_tag_key).filter(|g| !g.is_empty());
        let norm_subgenre = subgenre.map(normalize_tag_key).filter(|g| !g.is_empty());
        let norm_format = format
            .map(|f| f.trim().to_ascii_lowercase())
            .filter(|f| matches!(f.as_str(), "manga" | "manhwa" | "manhua"));

        let mut reader_counts: HashMap<&str, (usize, usize)> = HashMap::new();
        for ((_, wid), entry) in lists.iter() {
            let slot = reader_counts.entry(wid.as_str()).or_insert((0, 0));
            slot.0 += 1;
            if entry.is_favorite {
                slot.1 += 1;
            }
        }

        let mut scored: Vec<(i64, WorkSummary, usize, usize)> = works
            .values()
            .filter_map(|w| {
                if let Some(g) = norm_genre.as_deref() {
                    if !work_has_tag(&w.tags, g) {
                        return None;
                    }
                }
                if let Some(sg) = norm_subgenre.as_deref() {
                    if !work_has_tag(&w.tags, sg) {
                        return None;
                    }
                }
                if let Some(fmt) = norm_format.as_deref() {
                    if !matches_format_tags(&w.tags, fmt) {
                        return None;
                    }
                }
                let summary = summarize(w, viewer_sub);
                let (readers, favs) = reader_counts
                    .get(w.work_id.as_str())
                    .copied()
                    .unwrap_or((0, 0));
                let source_reports: usize = w
                    .source_availability
                    .values()
                    .map(|s| s.report_count.max(1))
                    .sum();
                let source_count = w.source_availability.len();
                let rating_pts =
                    (summary.average_rating * (summary.rating_count as f64) * 12.0).round() as i64;
                let reader_pts = (readers as i64) * 10 + (favs as i64) * 6;
                let comment_pts = (summary.comment_count as i64) * 5;
                let source_pts = (source_reports as i64) * 8;
                let chapter_pts = (summary.chapter_count.min(250)) as i64;
                let cover_pts = if w.cover_url.is_some() { 25 } else { 0 };
                let enriched_pts =
                    if w.external_ids.anilist.is_some() || w.external_ids.mal.is_some() {
                        10
                    } else {
                        0
                    };
                let anilist_pts = ((w.anilist_popularity.unwrap_or(0).max(0) as i64) / 2000)
                    .min(140)
                    + ((w.anilist_score.unwrap_or(0).max(0) as i64) / 2);
                let score = rating_pts
                    + reader_pts
                    + comment_pts
                    + source_pts
                    + chapter_pts
                    + cover_pts
                    + enriched_pts
                    + anilist_pts;
                Some((score, summary, readers, source_count))
            })
            .collect();

        scored.sort_by(|a, b| {
            b.0.cmp(&a.0)
                .then_with(|| {
                    b.1.average_rating
                        .partial_cmp(&a.1.average_rating)
                        .unwrap_or(std::cmp::Ordering::Equal)
                })
                .then_with(|| b.1.chapter_count.cmp(&a.1.chapter_count))
                .then_with(|| a.1.work_id.cmp(&b.1.work_id))
        });

        scored
            .into_iter()
            .take(limit.clamp(1, 50))
            .enumerate()
            .map(
                |(idx, (_, work, reader_count, source_count))| RankedWorkEntry {
                    rank: idx + 1,
                    work,
                    reader_count,
                    source_count,
                },
            )
            .collect()
    }

    pub fn upsert_seeded_work(&self, enrichment: AnilistEnrichment) -> Option<String> {
        let title = enrichment
            .canonical_title
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())?
            .to_string();
        let norm_title = normalize_text(&title);
        if norm_title.is_empty() {
            return None;
        }
        let summary = self.resolve_inner(
            WorkResolveRequest {
                title,
                author: enrichment.author.clone(),
                fingerprint: crate::models::CanonicalWorkFingerprint {
                    normalized_title: norm_title,
                    normalized_author: enrichment.author.as_deref().map(normalize_text),
                    external_ids: Some(enrichment.external_ids.clone()),
                    canonical_tags: Some(enrichment.tags.clone()),
                },
                synopsis: enrichment.synopsis.clone(),
                status: enrichment.status.clone(),
                release_year: enrichment.release_year,
                cover_url: enrichment.cover_url.clone(),
            },
            None,
            true,
        );
        self.enrich_work_metadata(&summary.work_id, enrichment, None)
            .map(|w| w.work_id)
    }

    pub fn get_seed_slice_state(&self, slice_key: &str) -> Option<(i32, Option<i64>)> {
        let guard = self.seed_state.read().expect("seed state lock");
        guard.get(slice_key).copied()
    }

    pub fn save_seed_slice_progress(&self, slice_key: &str, last_page: i32, completed: bool) {
        let mut guard = self.seed_state.write().expect("seed state lock");
        let completed_at = if completed { Some(now_ms()) } else { None };
        guard.insert(slice_key.to_string(), (last_page, completed_at));
    }
}

impl CatalogStore {
    pub fn find_work(&self, query: &WorkQuery) -> Option<WorkMatch> {
        find_in(&self.works.read().expect("catalog lock"), query)
    }

    pub fn known_work(
        &self,
        work_id: &str,
        viewer_sub: Option<&str>,
        ids_owned_elsewhere: bool,
    ) -> Option<KnownWork> {
        let guard = self.works.read().expect("catalog lock");
        let work = guard.get(work_id)?;
        let mut titles: HashSet<String> = to_candidate(work).titles.into_iter().collect();
        titles.insert(normalize_text(&work.canonical_title));
        Some(KnownWork {
            summary: summarize(work, viewer_sub),
            titles,
            chapters: work
                .chapters
                .iter()
                .map(|(key, c)| (*key, !c.chapter_title.is_empty()))
                .collect(),
            ids_owned_elsewhere,
        })
    }

    pub fn add_proposal(&self, work_id: Option<&str>, payload: &CatalogProposalPayload) {
        let key = dedupe_key(work_id, payload);
        let work_title = work_id
            .and_then(|id| self.get_work(id, None))
            .map(|w| w.canonical_title);
        let mut guard = self.proposals.write().expect("proposals lock");
        if let Some(existing) = guard.iter_mut().find(|p| p.key == key) {
            existing.record.submit_count += 1;
            return;
        }
        let pending = guard.iter().filter(|p| !p.rejected);
        let for_work = pending
            .clone()
            .filter(|p| work_id.is_some() && p.record.work_id.as_deref() == work_id)
            .count() as i64;
        if pending.count() as i64 >= MAX_PENDING_PROPOSALS
            || for_work >= MAX_PENDING_PROPOSALS_PER_WORK
        {
            return;
        }
        guard.push(StoredProposal {
            key,
            rejected: false,
            record: CatalogProposal {
                id: format!("prop_{}", Uuid::new_v4().simple()),
                work_id: work_id.map(str::to_string),
                work_title,
                submit_count: 1,
                created_at_ms: now_ms(),
                changes: payload.clone(),
            },
        });
    }

    pub fn list_proposals(&self, limit: usize) -> CatalogProposalsResponse {
        let guard = self.proposals.read().expect("proposals lock");
        let mut proposals: Vec<CatalogProposal> = guard
            .iter()
            .filter(|p| !p.rejected)
            .map(|p| p.record.clone())
            .collect();
        proposals.sort_by_key(|p| std::cmp::Reverse((p.submit_count, p.created_at_ms)));
        let total = proposals.len() as i64;
        proposals.truncate(limit);
        CatalogProposalsResponse { total, proposals }
    }

    pub fn get_proposal(&self, id: &str) -> Option<CatalogProposal> {
        let guard = self.proposals.read().expect("proposals lock");
        guard
            .iter()
            .find(|p| p.record.id == id && !p.rejected)
            .map(|p| p.record.clone())
    }

    pub fn reject_proposal(&self, id: &str) -> bool {
        let mut guard = self.proposals.write().expect("proposals lock");
        let Some(found) = guard.iter_mut().find(|p| p.record.id == id && !p.rejected) else {
            return false;
        };
        found.rejected = true;
        found.record.changes = CatalogProposalPayload::default();
        true
    }

    pub fn apply_proposal(&self, id: &str, work_id: &str, payload: &CatalogProposalPayload) {
        let mut guard = self.works.write().expect("catalog lock");
        let mut ids = payload.external_ids.clone().unwrap_or_default();
        if guard
            .values()
            .any(|w| w.work_id != work_id && ids_overlap(&w.external_ids, &ids))
        {
            ids = Default::default();
        }
        let Some(work) = guard.get_mut(work_id) else {
            return;
        };
        merge_external_ids(&mut work.external_ids, &ids);
        if work.author.is_none() {
            work.author = payload.author.clone();
            work.normalized_author = payload.author.as_deref().map(normalize_text);
        }
        if work.synopsis.is_none() {
            work.synopsis = payload.synopsis.clone();
        }
        if work.status.is_none() {
            work.status = payload.status.clone();
        }
        if work.release_year.is_none() {
            work.release_year = payload.release_year;
        }
        if work.cover_url.is_none() {
            work.cover_url = payload.cover_url.clone();
        }
        if work.tags.is_empty() {
            work.tags = payload.tags.clone();
        }
        for title in &payload.titles {
            let norm = normalize_text(title);
            if work.normalized_title != norm && !work.aliases.contains(&norm) {
                work.aliases.push(norm.clone());
                work.alias_records.insert(
                    norm,
                    WorkAliasRecord {
                        title: title.clone(),
                        kind: "community".to_string(),
                    },
                );
            }
        }
        for chapter in &payload.chapters {
            let title = chapter.chapter_title.clone().unwrap_or_default();
            let stored = work
                .chapters
                .entry(chapter_key(chapter.chapter_number))
                .or_insert(StoredChapter {
                    chapter_number: chapter.chapter_number,
                    volume_number: chapter.volume_number,
                    chapter_title: String::new(),
                    published_at_ms: chapter.published_at_ms,
                });
            if stored.chapter_title.is_empty() {
                stored.chapter_title = title;
            }
        }
        self.proposals
            .write()
            .expect("proposals lock")
            .retain(|p| p.record.id != id);
    }
}

pub enum WorkerLockGuard {
    Noop,
    Postgres(crate::pg_store::PgAdvisoryLock),
}

impl WorkerLockGuard {
    pub async fn release(self) {
        if let Self::Postgres(lock) = self {
            lock.release().await;
        }
    }
}

pub enum CatalogBackend {
    Memory(Box<CatalogStore>),
    Postgres(PgCatalogStore),
}

impl CatalogBackend {
    pub fn memory() -> Self {
        Self::Memory(Box::default())
    }

    pub fn postgres(pg: PgCatalogStore) -> Self {
        Self::Postgres(pg)
    }

    pub async fn try_acquire_worker_lock(
        &self,
        key: i64,
    ) -> Result<Option<WorkerLockGuard>, sqlx::Error> {
        match self {
            Self::Memory(_) => Ok(Some(WorkerLockGuard::Noop)),
            Self::Postgres(pg) => Ok(pg
                .try_acquire_advisory_lock(key)
                .await?
                .map(WorkerLockGuard::Postgres)),
        }
    }

    pub async fn resolve_or_create(
        &self,
        req: WorkResolveRequest,
        viewer_sub: Option<&str>,
    ) -> Result<WorkSummary, sqlx::Error> {
        match self {
            Self::Memory(s) => Ok(s.resolve_or_create(req, viewer_sub)),
            Self::Postgres(pg) => pg.resolve_or_create(req, viewer_sub).await,
        }
    }

    /// Like `resolve_or_create`, for a comic its own creator adds.
    pub async fn resolve_creator_original(
        &self,
        req: WorkResolveRequest,
        viewer_sub: Option<&str>,
    ) -> Result<WorkSummary, sqlx::Error> {
        match self {
            Self::Memory(s) => Ok(s.resolve_or_create(req, viewer_sub)),
            Self::Postgres(pg) => pg.resolve_creator_original(req, viewer_sub).await,
        }
    }

    pub async fn find_work(&self, query: &WorkQuery) -> Result<Option<WorkMatch>, sqlx::Error> {
        match self {
            Self::Memory(s) => Ok(s.find_work(query)),
            Self::Postgres(pg) => pg.find_work(query).await,
        }
    }

    /// Queues for admin review whatever `item` would add to `target`, or a new title without one.
    pub async fn propose(
        &self,
        target: Option<&WorkMatch>,
        item: &BatchContributeItem,
    ) -> Result<(), sqlx::Error> {
        let known = match (self, target) {
            (_, None) => None,
            (Self::Memory(s), Some(m)) => s.known_work(&m.work_id, None, m.ids_owned_elsewhere),
            (Self::Postgres(pg), Some(m)) => {
                pg.known_work(&m.work_id, None, m.ids_owned_elsewhere)
                    .await?
            }
        };
        let Some(payload) = proposal_payload(item, known.as_ref()) else {
            return Ok(());
        };
        let work_id = known.as_ref().map(|k| k.summary.work_id.as_str());
        match self {
            Self::Memory(s) => {
                s.add_proposal(work_id, &payload);
                Ok(())
            }
            Self::Postgres(pg) => pg.add_proposal(work_id, &payload).await,
        }
    }

    pub async fn list_proposals(
        &self,
        limit: usize,
    ) -> Result<CatalogProposalsResponse, sqlx::Error> {
        match self {
            Self::Memory(s) => Ok(s.list_proposals(limit)),
            Self::Postgres(pg) => pg.list_proposals(limit).await,
        }
    }

    pub async fn get_proposal(&self, id: &str) -> Result<Option<CatalogProposal>, sqlx::Error> {
        match self {
            Self::Memory(s) => Ok(s.get_proposal(id)),
            Self::Postgres(pg) => pg.get_proposal(id).await,
        }
    }

    pub async fn reject_proposal(&self, id: &str) -> Result<bool, sqlx::Error> {
        match self {
            Self::Memory(s) => Ok(s.reject_proposal(id)),
            Self::Postgres(pg) => pg.reject_proposal(id).await,
        }
    }

    pub async fn apply_proposal(
        &self,
        id: &str,
        work_id: &str,
        payload: &CatalogProposalPayload,
    ) -> Result<(), sqlx::Error> {
        match self {
            Self::Memory(s) => {
                s.apply_proposal(id, work_id, payload);
                Ok(())
            }
            Self::Postgres(pg) => pg.apply_proposal(id, work_id, payload).await,
        }
    }

    pub async fn list_works(
        &self,
        filter: &ListWorksFilter<'_>,
        viewer_sub: Option<&str>,
    ) -> Result<Vec<WorkSummary>, sqlx::Error> {
        match self {
            Self::Memory(s) => Ok(s.list_works(filter, viewer_sub)),
            Self::Postgres(pg) => pg.list_works(filter, viewer_sub).await,
        }
    }

    pub async fn get_work(
        &self,
        work_id: &str,
        viewer_sub: Option<&str>,
    ) -> Result<Option<WorkSummary>, sqlx::Error> {
        match self {
            Self::Memory(s) => Ok(s.get_work(work_id, viewer_sub)),
            Self::Postgres(pg) => pg.get_work(work_id, viewer_sub).await,
        }
    }

    /// Whether `work_id` is an unpublished creator's comic that `viewer_sub` did not make. Works in
    /// memory have no link to creator series, so none is hidden there.
    pub async fn is_hidden_from(
        &self,
        work_id: &str,
        viewer_sub: Option<&str>,
    ) -> Result<bool, sqlx::Error> {
        match self {
            Self::Memory(_) => Ok(false),
            Self::Postgres(pg) => pg.is_hidden_from(work_id, viewer_sub).await,
        }
    }

    /// Whether search engines should skip this work's page: adult works, and creator originals
    /// that are not publicly published.
    pub async fn is_kept_from_search(&self, work: &WorkSummary) -> Result<bool, sqlx::Error> {
        match self {
            Self::Memory(_) => Ok(has_private_index_tag(&work.tags)),
            Self::Postgres(pg) => pg.is_kept_from_search(&work.work_id).await,
        }
    }

    pub async fn get_work_details(
        &self,
        work_id: &str,
    ) -> Result<Option<WorkMetadataDetailsResponse>, sqlx::Error> {
        match self {
            Self::Memory(s) => Ok(s.get_work_details(work_id)),
            Self::Postgres(pg) => pg.get_work_details(work_id).await,
        }
    }

    pub async fn catalog_check(
        &self,
        items: &[CatalogCheckItem],
        viewer_sub: Option<&str>,
    ) -> Result<Vec<CatalogCheckResult>, sqlx::Error> {
        match self {
            Self::Memory(s) => Ok(s.catalog_check(items, viewer_sub)),
            Self::Postgres(pg) => pg.catalog_check(items, viewer_sub).await,
        }
    }

    pub async fn record_tracker_and_source_signals(
        &self,
        work_id: &str,
        tracker_listings: &[TrackerListingRecord],
        source_signals: &[SourceAvailabilitySignal],
    ) -> Result<(), sqlx::Error> {
        match self {
            Self::Memory(s) => {
                s.record_tracker_and_source_signals(work_id, tracker_listings, source_signals);
                Ok(())
            }
            Self::Postgres(pg) => {
                pg.record_tracker_and_source_signals(work_id, tracker_listings, source_signals)
                    .await
            }
        }
    }

    pub async fn update_work_metadata(
        &self,
        work_id: &str,
        req: UpdateWorkMetadataRequest,
        viewer_sub: Option<&str>,
    ) -> Result<Option<WorkSummary>, sqlx::Error> {
        match self {
            Self::Memory(s) => Ok(s.update_work_metadata(work_id, req, viewer_sub)),
            Self::Postgres(pg) => pg.update_work_metadata(work_id, req, viewer_sub).await,
        }
    }

    pub async fn enrich_work_metadata(
        &self,
        work_id: &str,
        enrichment: AnilistEnrichment,
        viewer_sub: Option<&str>,
    ) -> Result<Option<WorkSummary>, sqlx::Error> {
        match self {
            Self::Memory(s) => Ok(s.enrich_work_metadata(work_id, enrichment, viewer_sub)),
            Self::Postgres(pg) => {
                pg.enrich_work_metadata(work_id, enrichment, viewer_sub)
                    .await
            }
        }
    }

    pub async fn redirected_work_id(&self, work_id: &str) -> Result<Option<String>, sqlx::Error> {
        match self {
            // The memory backend is for local runs, where nothing outlives a merge.
            Self::Memory(_) => Ok(None),
            Self::Postgres(pg) => pg.redirected_work_id(work_id).await,
        }
    }

    pub async fn list_works_needing_cover_mirror(
        &self,
        limit: usize,
    ) -> Result<Vec<(String, String, Option<String>)>, sqlx::Error> {
        match self {
            Self::Memory(s) => Ok(s.list_works_needing_cover_mirror(limit)),
            Self::Postgres(pg) => pg.list_works_needing_cover_mirror(limit).await,
        }
    }

    pub async fn set_mirrored_cover_url(
        &self,
        work_id: &str,
        cover_url: &str,
    ) -> Result<bool, sqlx::Error> {
        match self {
            Self::Memory(s) => Ok(s.set_mirrored_cover_url(work_id, cover_url)),
            Self::Postgres(pg) => pg.set_mirrored_cover_url(work_id, cover_url).await,
        }
    }

    pub async fn list_work_chapters(
        &self,
        work_id: &str,
    ) -> Result<Option<Vec<WorkChapterMetadata>>, sqlx::Error> {
        match self {
            Self::Memory(s) => Ok(s.list_work_chapters(work_id)),
            Self::Postgres(pg) => pg.list_work_chapters(work_id).await,
        }
    }

    pub async fn sync_work_chapters(
        &self,
        work_id: &str,
        chapters: Vec<ChapterMetadataInput>,
    ) -> Result<Option<SyncChaptersResponse>, sqlx::Error> {
        match self {
            Self::Memory(s) => Ok(s.sync_work_chapters(work_id, chapters)),
            Self::Postgres(pg) => pg.sync_work_chapters(work_id, chapters).await,
        }
    }

    pub async fn rate_work(
        &self,
        work_id: &str,
        user_sub: &str,
        author_handle: &str,
        req: RateRequest,
    ) -> Result<Option<WorkSummary>, sqlx::Error> {
        match self {
            Self::Memory(s) => Ok(s.rate_work(work_id, user_sub, author_handle, req)),
            Self::Postgres(pg) => pg.rate_work(work_id, user_sub, author_handle, req).await,
        }
    }

    pub async fn list_reviews(
        &self,
        work_id: &str,
    ) -> Result<Option<Vec<ReviewRecord>>, sqlx::Error> {
        match self {
            Self::Memory(s) => Ok(s.list_reviews(work_id)),
            Self::Postgres(pg) => pg.list_reviews(work_id).await,
        }
    }

    pub async fn list_comments(
        &self,
        work_id: &str,
        chapter: Option<f64>,
        sort: CommentSort,
        viewer_sub: Option<&str>,
    ) -> Result<Option<Vec<CommentRecord>>, sqlx::Error> {
        match self {
            Self::Memory(s) => Ok(s.list_comments(work_id, chapter, sort, viewer_sub)),
            Self::Postgres(pg) => pg.list_comments(work_id, chapter, sort, viewer_sub).await,
        }
    }

    pub async fn list_chapter_counts(
        &self,
        work_id: &str,
    ) -> Result<Option<Vec<ChapterCommentCount>>, sqlx::Error> {
        match self {
            Self::Memory(s) => Ok(s.list_chapter_counts(work_id)),
            Self::Postgres(pg) => pg.list_chapter_counts(work_id).await,
        }
    }

    pub async fn add_comment(
        &self,
        work_id: &str,
        user_sub: &str,
        author_handle: &str,
        req: PostCommentRequest,
    ) -> Result<Option<CommentRecord>, sqlx::Error> {
        match self {
            Self::Memory(s) => Ok(s.add_comment(work_id, user_sub, author_handle, req)),
            Self::Postgres(pg) => pg.add_comment(work_id, user_sub, author_handle, req).await,
        }
    }

    pub async fn toggle_comment_vote(
        &self,
        work_id: &str,
        comment_id: &str,
        user_sub: &str,
    ) -> Result<Option<CommentVoteResponse>, sqlx::Error> {
        match self {
            Self::Memory(s) => Ok(s.toggle_comment_vote(work_id, comment_id, user_sub)),
            Self::Postgres(pg) => pg.toggle_comment_vote(work_id, comment_id, user_sub).await,
        }
    }

    pub async fn delete_comment(
        &self,
        work_id: &str,
        comment_id: &str,
        user_sub: &str,
    ) -> Result<DeleteCommentOutcome, sqlx::Error> {
        match self {
            Self::Memory(s) => Ok(s.delete_comment(work_id, comment_id, user_sub)),
            Self::Postgres(pg) => pg.delete_comment(work_id, comment_id, user_sub).await,
        }
    }

    pub async fn report_comment(
        &self,
        work_id: &str,
        comment_id: &str,
        reporter_sub: &str,
        reason: &str,
    ) -> Result<Option<ReportCommentResponse>, sqlx::Error> {
        match self {
            Self::Memory(s) => Ok(s.report_comment(work_id, comment_id, reporter_sub)),
            Self::Postgres(pg) => {
                pg.report_comment(work_id, comment_id, reporter_sub, reason)
                    .await
            }
        }
    }

    pub async fn stats(&self) -> Result<CatalogStatsResponse, sqlx::Error> {
        match self {
            Self::Memory(s) => Ok(s.stats()),
            Self::Postgres(pg) => pg.stats().await,
        }
    }

    pub fn pool_stats(&self) -> Option<(u32, usize)> {
        match self {
            Self::Memory(_) => None,
            Self::Postgres(pg) => Some(pg.pool_stats()),
        }
    }

    pub async fn sitemap_index_page(
        &self,
        page: usize,
        page_size: usize,
    ) -> Result<SitemapIndexResponse, sqlx::Error> {
        match self {
            Self::Memory(s) => Ok(s.sitemap_index_page(page, page_size)),
            Self::Postgres(pg) => pg.sitemap_index_page(page, page_size).await,
        }
    }

    pub async fn admin_overview(
        &self,
        sort: AdminChapterSort,
        limit: usize,
        offset: usize,
    ) -> Result<AdminOverviewResponse, sqlx::Error> {
        match self {
            Self::Memory(s) => Ok(s.admin_overview(sort, limit, offset)),
            Self::Postgres(pg) => pg.admin_overview(sort, limit, offset).await,
        }
    }

    pub async fn list_user_library(
        &self,
        user_sub: &str,
        status_filter: Option<&str>,
    ) -> Result<Vec<UserLibraryEntry>, sqlx::Error> {
        match self {
            Self::Memory(s) => Ok(s.list_user_library(user_sub, status_filter)),
            Self::Postgres(pg) => pg.list_user_library(user_sub, status_filter).await,
        }
    }

    pub async fn upsert_user_library(
        &self,
        user_sub: &str,
        work_id: &str,
        req: UpsertUserLibraryRequest,
    ) -> Result<Option<UserLibraryEntry>, sqlx::Error> {
        match self {
            Self::Memory(s) => Ok(s.upsert_user_library(user_sub, work_id, req)),
            Self::Postgres(pg) => pg.upsert_user_library(user_sub, work_id, req).await,
        }
    }

    pub async fn delete_user_library(
        &self,
        user_sub: &str,
        work_id: &str,
    ) -> Result<bool, sqlx::Error> {
        match self {
            Self::Memory(s) => Ok(s.delete_user_library(user_sub, work_id)),
            Self::Postgres(pg) => pg.delete_user_library(user_sub, work_id).await,
        }
    }

    pub async fn list_genres(
        &self,
        parent: Option<&str>,
        limit: usize,
    ) -> Result<Vec<GenreCount>, sqlx::Error> {
        match self {
            Self::Memory(s) => Ok(s.list_genres(parent, limit)),
            Self::Postgres(pg) => pg.list_genres(parent, limit).await,
        }
    }

    pub async fn list_rankings(
        &self,
        genre: Option<&str>,
        subgenre: Option<&str>,
        format: Option<&str>,
        limit: usize,
        viewer_sub: Option<&str>,
    ) -> Result<Vec<RankedWorkEntry>, sqlx::Error> {
        match self {
            Self::Memory(s) => Ok(s.list_rankings(genre, subgenre, format, limit, viewer_sub)),
            Self::Postgres(pg) => {
                pg.list_rankings(genre, subgenre, format, limit, viewer_sub)
                    .await
            }
        }
    }

    pub async fn upsert_seeded_work(
        &self,
        enrichment: AnilistEnrichment,
    ) -> Result<Option<String>, sqlx::Error> {
        match self {
            Self::Memory(s) => Ok(s.upsert_seeded_work(enrichment)),
            Self::Postgres(pg) => pg.upsert_seeded_work(enrichment).await,
        }
    }

    pub async fn get_seed_slice_state(
        &self,
        slice_key: &str,
    ) -> Result<Option<(i32, Option<i64>)>, sqlx::Error> {
        match self {
            Self::Memory(s) => Ok(s.get_seed_slice_state(slice_key)),
            Self::Postgres(pg) => pg.get_seed_slice_state(slice_key).await,
        }
    }

    pub async fn save_seed_slice_progress(
        &self,
        slice_key: &str,
        last_page: i32,
        seeded_delta: i32,
        completed: bool,
    ) -> Result<(), sqlx::Error> {
        match self {
            Self::Memory(s) => {
                s.save_seed_slice_progress(slice_key, last_page, completed);
                Ok(())
            }
            Self::Postgres(pg) => {
                pg.save_seed_slice_progress(slice_key, last_page, seeded_delta, completed)
                    .await
            }
        }
    }

    pub async fn list_public_lists(
        &self,
        query: Option<&str>,
        sort: &str,
        include_nsfw: bool,
        limit: usize,
        offset: usize,
        viewer_sub: Option<&str>,
    ) -> Result<PublicListsResponse, sqlx::Error> {
        match self {
            Self::Memory(s) => {
                Ok(s.list_public_lists(query, sort, include_nsfw, limit, offset, viewer_sub))
            }
            Self::Postgres(pg) => {
                pg.list_public_lists(query, sort, include_nsfw, limit, offset, viewer_sub)
                    .await
            }
        }
    }

    pub async fn get_user_list(
        &self,
        id_or_slug: &str,
        viewer_sub: Option<&str>,
    ) -> Result<Option<UserListDetailResponse>, sqlx::Error> {
        match self {
            Self::Memory(s) => Ok(s.get_user_list(id_or_slug, viewer_sub)),
            Self::Postgres(pg) => pg.get_user_list(id_or_slug, viewer_sub).await,
        }
    }

    pub async fn list_my_lists(&self, user_sub: &str) -> Result<MyListsResponse, sqlx::Error> {
        match self {
            Self::Memory(s) => Ok(s.list_my_lists(user_sub)),
            Self::Postgres(pg) => pg.list_my_lists(user_sub).await,
        }
    }

    pub async fn create_user_list(
        &self,
        owner_sub: &str,
        owner_handle: &str,
        req: CreateUserListRequest,
    ) -> Result<Option<UserListSummary>, sqlx::Error> {
        match self {
            Self::Memory(s) => Ok(s.create_user_list(owner_sub, owner_handle, req)),
            Self::Postgres(pg) => pg.create_user_list(owner_sub, owner_handle, req).await,
        }
    }

    pub async fn update_user_list(
        &self,
        owner_sub: &str,
        list_id: &str,
        req: UpdateUserListRequest,
    ) -> Result<Option<UserListSummary>, sqlx::Error> {
        match self {
            Self::Memory(s) => Ok(s.update_user_list(owner_sub, list_id, req)),
            Self::Postgres(pg) => pg.update_user_list(owner_sub, list_id, req).await,
        }
    }

    pub async fn delete_user_list(
        &self,
        owner_sub: &str,
        list_id: &str,
    ) -> Result<bool, sqlx::Error> {
        match self {
            Self::Memory(s) => Ok(s.delete_user_list(owner_sub, list_id)),
            Self::Postgres(pg) => pg.delete_user_list(owner_sub, list_id).await,
        }
    }

    pub async fn replace_user_list_items(
        &self,
        owner_sub: &str,
        list_id: &str,
        items: Vec<UserListItemInput>,
    ) -> Result<Option<UserListDetailResponse>, sqlx::Error> {
        match self {
            Self::Memory(s) => Ok(s.replace_user_list_items(owner_sub, list_id, items)),
            Self::Postgres(pg) => pg.replace_user_list_items(owner_sub, list_id, items).await,
        }
    }

    pub async fn sync_category_lists(
        &self,
        owner_sub: &str,
        owner_handle: &str,
        categories: Vec<SyncCategoryListInput>,
    ) -> Result<Vec<UserListSummary>, sqlx::Error> {
        match self {
            Self::Memory(s) => Ok(s.sync_category_lists(owner_sub, owner_handle, categories)),
            Self::Postgres(pg) => {
                pg.sync_category_lists(owner_sub, owner_handle, categories)
                    .await
            }
        }
    }

    pub async fn toggle_follow_list(
        &self,
        id_or_slug: &str,
        user_sub: &str,
    ) -> Result<Option<FollowListResponse>, sqlx::Error> {
        match self {
            Self::Memory(s) => Ok(s.toggle_follow_list(id_or_slug, user_sub)),
            Self::Postgres(pg) => pg.toggle_follow_list(id_or_slug, user_sub).await,
        }
    }

    pub async fn clone_list(
        &self,
        id_or_slug: &str,
        user_sub: &str,
        user_handle: &str,
        req: CloneListRequest,
    ) -> Result<Option<CloneListResponse>, sqlx::Error> {
        match self {
            Self::Memory(s) => Ok(s.clone_list(id_or_slug, user_sub, user_handle, req)),
            Self::Postgres(pg) => pg.clone_list(id_or_slug, user_sub, user_handle, req).await,
        }
    }
}

fn to_candidate(work: &WorkRecord) -> WorkCandidate {
    let mut titles = vec![work.normalized_title.clone()];
    titles.extend(work.aliases.iter().cloned());
    WorkCandidate {
        work_id: work.work_id.clone(),
        normalized_author: work.normalized_author.clone(),
        titles,
        ids: work.external_ids.clone(),
        creator_original: false,
    }
}

fn find_in(works: &HashMap<String, WorkRecord>, query: &WorkQuery) -> Option<WorkMatch> {
    let mut exact: Vec<WorkCandidate> = works
        .values()
        .filter(|w| {
            ids_overlap(&w.external_ids, &query.ids)
                || (!query.title.is_empty()
                    && (w.normalized_title == query.title || w.aliases.contains(&query.title)))
        })
        .map(to_candidate)
        .collect();
    exact.sort_by_key(|c| c.titles[0] != query.title);
    pick_match(query, &exact).or_else(|| {
        works
            .values()
            .filter_map(|w| {
                let same_author = query.author.is_some() && w.normalized_author == query.author;
                let threshold = if same_author {
                    TITLE_SIMILARITY_SAME_AUTHOR
                } else {
                    TITLE_SIMILARITY
                };
                let score = trigram_similarity(&w.normalized_title, &query.title);
                (score >= threshold).then_some((w, score))
            })
            .max_by(|a, b| a.1.total_cmp(&b.1))
            .and_then(|(w, _)| similar_match(query, &to_candidate(w)))
    })
}

pub(crate) fn merge_external_ids(target: &mut WireExternalIds, incoming: &WireExternalIds) {
    if target.mal.is_none() {
        target.mal = incoming.mal;
    }
    if target.anilist.is_none() {
        target.anilist = incoming.anilist;
    }
    if target.kitsu.is_none() {
        target.kitsu = incoming.kitsu;
    }
    if target.mangadex.is_none() {
        target.mangadex = incoming.mangadex.clone();
    }
    if target.mangaupdates.is_none() {
        target.mangaupdates = incoming.mangaupdates.clone();
    }
}

fn summarize(record: &WorkRecord, viewer_sub: Option<&str>) -> WorkSummary {
    let rating_count = record.ratings.len();
    let average_rating = if rating_count == 0 {
        0.0
    } else {
        let sum: u64 = record.ratings.values().map(|r| r.stars as u64).sum();
        ((sum as f64 / rating_count as f64) * 10.0).round() / 10.0
    };
    let user_rating = viewer_sub.and_then(|sub| record.ratings.get(sub).map(|r| r.stars));
    let comment_count = record.comments.iter().filter(|c| c.is_visible()).count();
    let chapter_count = record.chapters.len();
    let latest_chapter = record
        .chapters
        .values()
        .map(|c| c.chapter_number)
        .fold(None, |acc: Option<f64>, n| {
            Some(acc.map_or(n, |cur| cur.max(n)))
        });
    let external_ids = if record.external_ids.is_empty() {
        None
    } else {
        Some(record.external_ids.clone())
    };
    WorkSummary {
        work_id: record.work_id.clone(),
        canonical_title: record.canonical_title.clone(),
        average_rating,
        rating_count,
        comment_count,
        user_rating,
        author: record.author.clone(),
        synopsis: record.synopsis.clone(),
        status: record.status.clone(),
        release_year: record.release_year,
        cover_url: record.cover_url.clone(),
        tags: record.tags.clone(),
        external_ids,
        chapter_count,
        latest_chapter,
    }
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}
