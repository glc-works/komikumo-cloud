use std::collections::{HashMap, HashSet};
use std::sync::RwLock;
use std::time::{SystemTime, UNIX_EPOCH};

use uuid::Uuid;

use crate::anilist::AnilistEnrichment;
use crate::models::{
    CatalogStatsResponse, ChapterCommentCount, ChapterMetadataInput, CommentRecord, CommentSort,
    CommentVoteResponse, PostCommentRequest, RateRequest, ReportCommentResponse, ReviewRecord,
    SyncChaptersResponse, UpdateWorkMetadataRequest, WireExternalIds, WorkChapterMetadata,
    WorkResolveRequest, WorkSummary,
};
use crate::normalize::{normalize_text, trigram_similarity};
use crate::pg_store::PgCatalogStore;

pub const AUTO_HIDE_REPORT_THRESHOLD: usize = 3;
pub const MAX_COMMENT_CHARS: usize = 1000;
pub const MAX_CHAPTER_SYNC_BATCH: usize = 1000;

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
            let key = clean.to_ascii_lowercase();
            if seen.insert(key) {
                out.push(clean);
            }
            if out.len() >= 16 {
                break;
            }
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
    external_ids: WireExternalIds,
    aliases: Vec<String>,
    chapters: HashMap<i64, StoredChapter>,
    ratings: HashMap<String, RatingEntry>,
    comments: Vec<StoredComment>,
}

pub struct CatalogStore {
    works: RwLock<HashMap<String, WorkRecord>>,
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
        }
    }

    pub fn resolve_or_create(
        &self,
        req: WorkResolveRequest,
        viewer_sub: Option<&str>,
    ) -> WorkSummary {
        let norm_title = if req.fingerprint.normalized_title.trim().is_empty() {
            normalize_text(&req.title)
        } else {
            normalize_text(&req.fingerprint.normalized_title)
        };
        let norm_author = req
            .fingerprint
            .normalized_author
            .as_deref()
            .or(req.author.as_deref())
            .map(normalize_text)
            .filter(|s| !s.is_empty());
        let incoming_ids = req.fingerprint.external_ids.clone().unwrap_or_default();
        let clean_author = sanitize_author(req.author.as_deref());
        let clean_synopsis = sanitize_synopsis(req.synopsis.as_deref());
        let clean_status = sanitize_status(req.status.as_deref());
        let clean_year = sanitize_release_year(req.release_year);
        let clean_cover = sanitize_cover_url(req.cover_url.as_deref());
        let clean_tags = sanitize_tags(req.fingerprint.canonical_tags.as_deref());

        let mut guard = self.works.write().expect("catalog lock");

        let matched_id = guard
            .values()
            .find(|w| external_ids_match(&w.external_ids, &incoming_ids))
            .map(|w| w.work_id.clone())
            .or_else(|| {
                guard
                    .values()
                    .find(|w| {
                        w.normalized_title == norm_title
                            || w.aliases.iter().any(|a| a == &norm_title)
                    })
                    .map(|w| w.work_id.clone())
            })
            .or_else(|| {
                let mut best: Option<(String, f64)> = None;
                for w in guard.values() {
                    let sim = trigram_similarity(&w.normalized_title, &norm_title);
                    let same_author = norm_author.is_some() && w.normalized_author == norm_author;
                    let threshold = if same_author { 0.72 } else { 0.84 };
                    if sim >= threshold && best.as_ref().is_none_or(|b| sim > b.1) {
                        best = Some((w.work_id.clone(), sim));
                    }
                }
                best.map(|b| b.0)
            });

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
            if !norm_title.is_empty()
                && record.normalized_title != norm_title
                && !record.aliases.contains(&norm_title)
            {
                record.aliases.push(norm_title);
            }
            return summarize(record, viewer_sub);
        }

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
            external_ids: incoming_ids,
            aliases: Vec::new(),
            chapters: HashMap::new(),
            ratings: HashMap::new(),
            comments: Vec::new(),
        };
        let summary = summarize(&record, viewer_sub);
        guard.insert(work_id, record);
        summary
    }

    pub fn list_works(
        &self,
        query: Option<&str>,
        viewer_sub: Option<&str>,
        limit: usize,
        offset: usize,
    ) -> Vec<WorkSummary> {
        let guard = self.works.read().expect("catalog lock");
        let norm_q = query.map(normalize_text).filter(|q| !q.is_empty());
        let mut results: Vec<(f64, WorkSummary)> = guard
            .values()
            .filter_map(|w| {
                let score = match &norm_q {
                    None => 1.0,
                    Some(q) => {
                        if w.normalized_title.contains(q) || w.aliases.iter().any(|a| a.contains(q))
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
                Some((score, summarize(w, viewer_sub)))
            })
            .collect();
        results.sort_by(|a, b| {
            b.0.partial_cmp(&a.0)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then_with(|| b.1.rating_count.cmp(&a.1.rating_count))
                .then_with(|| a.1.work_id.cmp(&b.1.work_id))
        });
        results
            .into_iter()
            .skip(offset)
            .take(limit.clamp(1, 200))
            .map(|(_, s)| s)
            .collect()
    }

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
                    if !title.is_empty()
                        && (existing.chapter_title.is_empty()
                            || title.len() > existing.chapter_title.len())
                    {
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

    pub fn enrich_work_metadata(
        &self,
        work_id: &str,
        enrichment: AnilistEnrichment,
        viewer_sub: Option<&str>,
    ) -> Option<WorkSummary> {
        let mut guard = self.works.write().expect("catalog lock");
        let record = guard.get_mut(work_id)?;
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
        if record.tags.is_empty() {
            let clean = sanitize_tags(Some(&enrichment.tags));
            if !clean.is_empty() {
                record.tags = clean;
            }
        }
        Some(summarize(record, viewer_sub))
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
        CatalogStatsResponse {
            work_count,
            rating_count,
            comment_count,
            storage_backend: "memory".to_string(),
        }
    }
}

pub enum CatalogBackend {
    Memory(CatalogStore),
    Postgres(PgCatalogStore),
}

impl CatalogBackend {
    pub fn memory() -> Self {
        Self::Memory(CatalogStore::new())
    }

    pub fn postgres(pg: PgCatalogStore) -> Self {
        Self::Postgres(pg)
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

    pub async fn list_works(
        &self,
        query: Option<&str>,
        viewer_sub: Option<&str>,
        limit: usize,
        offset: usize,
    ) -> Result<Vec<WorkSummary>, sqlx::Error> {
        match self {
            Self::Memory(s) => Ok(s.list_works(query, viewer_sub, limit, offset)),
            Self::Postgres(pg) => pg.list_works(query, viewer_sub, limit, offset).await,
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
}

fn external_ids_match(a: &WireExternalIds, b: &WireExternalIds) -> bool {
    (a.mal.is_some() && a.mal == b.mal)
        || (a.anilist.is_some() && a.anilist == b.anilist)
        || (a.kitsu.is_some() && a.kitsu == b.kitsu)
        || (a.mangadex.is_some() && a.mangadex == b.mangadex)
        || (a.mangaupdates.is_some() && a.mangaupdates == b.mangaupdates)
}

fn merge_external_ids(target: &mut WireExternalIds, incoming: &WireExternalIds) {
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
