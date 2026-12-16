use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WireExternalIds {
    pub mal: Option<i64>,
    pub anilist: Option<i64>,
    pub mangaupdates: Option<String>,
    pub mangadex: Option<String>,
    pub kitsu: Option<i64>,
}

impl WireExternalIds {
    pub fn is_empty(&self) -> bool {
        self.mal.is_none()
            && self.anilist.is_none()
            && self.mangaupdates.is_none()
            && self.mangadex.is_none()
            && self.kitsu.is_none()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CanonicalWorkFingerprint {
    pub normalized_title: String,
    pub normalized_author: Option<String>,
    pub external_ids: Option<WireExternalIds>,
    pub canonical_tags: Option<Vec<String>>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkResolveRequest {
    pub title: String,
    pub author: Option<String>,
    pub fingerprint: CanonicalWorkFingerprint,
    #[serde(default)]
    pub synopsis: Option<String>,
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub release_year: Option<i16>,
    #[serde(default)]
    pub cover_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkSummary {
    pub work_id: String,
    pub canonical_title: String,
    pub average_rating: f64,
    pub rating_count: usize,
    pub comment_count: usize,
    pub user_rating: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub author: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub synopsis: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub status: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub release_year: Option<i16>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cover_url: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tags: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub external_ids: Option<WireExternalIds>,
    #[serde(default)]
    pub chapter_count: usize,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub latest_chapter: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkListResponse {
    pub works: Vec<WorkSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkChapterMetadata {
    pub chapter_number: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub volume_number: Option<f64>,
    pub chapter_title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub published_at_ms: Option<i64>,
    #[serde(default)]
    pub comment_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkChaptersResponse {
    pub chapters: Vec<WorkChapterMetadata>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChapterMetadataInput {
    pub chapter_number: f64,
    #[serde(default)]
    pub volume_number: Option<f64>,
    #[serde(default)]
    pub chapter_title: Option<String>,
    #[serde(default)]
    pub published_at_ms: Option<i64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncChaptersRequest {
    pub chapters: Vec<ChapterMetadataInput>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncChaptersResponse {
    pub work_id: String,
    pub synced_count: usize,
    pub total_chapters: usize,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchContributeItem {
    pub title: String,
    pub author: Option<String>,
    pub fingerprint: CanonicalWorkFingerprint,
    #[serde(default)]
    pub synopsis: Option<String>,
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub release_year: Option<i16>,
    #[serde(default)]
    pub cover_url: Option<String>,
    #[serde(default)]
    pub chapters: Vec<ChapterMetadataInput>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchContributeRequest {
    pub items: Vec<BatchContributeItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchContributeResponse {
    pub processed: usize,
    pub skipped: usize,
    pub chapters_synced: usize,
    pub work_ids: Vec<String>,
    #[serde(default)]
    pub works: Vec<WorkSummary>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateWorkMetadataRequest {
    #[serde(default)]
    pub author: Option<String>,
    #[serde(default)]
    pub synopsis: Option<String>,
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub release_year: Option<i16>,
    #[serde(default)]
    pub tags: Option<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EnrichWorkResponse {
    pub work: WorkSummary,
    pub enriched: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReviewRecord {
    pub work_id: String,
    pub author_handle: String,
    pub stars: u8,
    pub review: String,
    pub updated_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReviewsResponse {
    pub reviews: Vec<ReviewRecord>,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CommentSort {
    #[default]
    New,
    Top,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommentRecord {
    pub id: String,
    pub work_id: String,
    pub chapter_number: Option<f64>,
    pub author_handle: String,
    pub body: String,
    pub is_spoiler: bool,
    pub created_at_ms: i64,
    #[serde(default)]
    pub like_count: usize,
    #[serde(default)]
    pub viewer_liked: bool,
    #[serde(default)]
    pub is_own: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommentsResponse {
    pub comments: Vec<CommentRecord>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommentVoteResponse {
    pub comment_id: String,
    pub liked: bool,
    pub like_count: usize,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReportCommentRequest {
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReportCommentResponse {
    pub comment_id: String,
    pub reported: bool,
    pub hidden: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChapterCommentCount {
    pub chapter_number: f64,
    pub count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChapterCountsResponse {
    pub counts: Vec<ChapterCommentCount>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogStatsResponse {
    pub work_count: usize,
    pub rating_count: usize,
    pub comment_count: usize,
    pub storage_backend: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RateRequest {
    pub stars: u8,
    pub review: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PostCommentRequest {
    pub body: String,
    pub chapter_number: Option<f64>,
    #[serde(default)]
    pub is_spoiler: bool,
}
