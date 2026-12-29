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

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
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

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ChapterMetadataInput {
    pub chapter_number: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub volume_number: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub chapter_title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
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

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WorkAliasRecord {
    pub title: String,
    pub kind: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TrackerListingRecord {
    pub tracker: String,
    pub remote_id: String,
    #[serde(default)]
    pub listed_title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OfficialLinkRecord {
    pub site: String,
    pub url: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lang: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceAvailabilitySignal {
    pub source_key: String,
    #[serde(default)]
    pub lang: Option<String>,
    #[serde(default)]
    pub latest_chapter: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceAvailabilityRecord {
    pub source_key: String,
    pub lang: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub latest_chapter: Option<f64>,
    pub report_count: usize,
    pub updated_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkMetadataDetailsResponse {
    pub work_id: String,
    #[serde(default)]
    pub aliases: Vec<WorkAliasRecord>,
    #[serde(default)]
    pub tracker_listings: Vec<TrackerListingRecord>,
    #[serde(default)]
    pub official_links: Vec<OfficialLinkRecord>,
    #[serde(default)]
    pub source_availability: Vec<SourceAvailabilityRecord>,
    #[serde(default)]
    pub score_distribution: [usize; 5],
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub similar_works: Vec<WorkSummary>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogCheckItem {
    pub key: String,
    pub normalized_title: String,
    #[serde(default)]
    pub normalized_author: Option<String>,
    #[serde(default)]
    pub external_ids: Option<WireExternalIds>,
    #[serde(default)]
    pub local_max_chapter: Option<f64>,
    #[serde(default)]
    pub local_chapter_count: Option<usize>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogCheckRequest {
    pub items: Vec<CatalogCheckItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogCheckResult {
    pub key: String,
    pub exists: bool,
    pub needs_metadata: bool,
    #[serde(default)]
    pub needs_chapters: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub server_latest_chapter: Option<f64>,
    #[serde(default)]
    pub server_chapter_count: usize,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub aliases: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub work: Option<WorkSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogCheckResponse {
    pub results: Vec<CatalogCheckResult>,
}

#[derive(Debug, Clone, Default, Deserialize)]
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
    #[serde(default)]
    pub tracker_listings: Vec<TrackerListingRecord>,
    #[serde(default)]
    pub source_signals: Vec<SourceAvailabilitySignal>,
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

/// The part of a submission that would change the catalog.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct CatalogProposalPayload {
    /// For a new work the first entry is its title; the rest are aliases.
    pub titles: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub author: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub synopsis: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub release_year: Option<i16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cover_url: Option<String>,
    pub tags: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub external_ids: Option<WireExternalIds>,
    pub chapters: Vec<ChapterMetadataInput>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogProposal {
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub work_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub work_title: Option<String>,
    pub submit_count: i64,
    pub created_at_ms: i64,
    pub changes: CatalogProposalPayload,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogProposalsResponse {
    pub total: i64,
    pub proposals: Vec<CatalogProposal>,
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
    #[serde(default)]
    pub mirrored_cover_count: usize,
    #[serde(default)]
    pub enriched_work_count: usize,
    #[serde(default)]
    pub alias_count: usize,
    #[serde(default)]
    pub source_signal_count: usize,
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

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserLibraryEntry {
    pub work: WorkSummary,
    pub status: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub progress_chapter: Option<f64>,
    #[serde(default)]
    pub is_favorite: bool,
    pub updated_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserLibraryResponse {
    pub entries: Vec<UserLibraryEntry>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertUserLibraryRequest {
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub progress_chapter: Option<f64>,
    #[serde(default)]
    pub is_favorite: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GenreCount {
    pub tag: String,
    pub count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GenreListResponse {
    pub genres: Vec<GenreCount>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RankedWorkEntry {
    pub rank: usize,
    pub work: WorkSummary,
    #[serde(default)]
    pub reader_count: usize,
    #[serde(default)]
    pub source_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RankingsResponse {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub genre: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subgenre: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub format: Option<String>,
    pub rankings: Vec<RankedWorkEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserListSummary {
    pub list_id: String,
    pub slug: String,
    pub owner_handle: String,
    pub title: String,
    #[serde(default)]
    pub description: String,
    pub visibility: String,
    #[serde(default)]
    pub is_nsfw: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_category_key: Option<String>,
    #[serde(default)]
    pub item_count: usize,
    #[serde(default)]
    pub follower_count: usize,
    #[serde(default)]
    pub preview_covers: Vec<String>,
    #[serde(default)]
    pub is_owner: bool,
    #[serde(default)]
    pub is_following: bool,
    pub created_at_ms: i64,
    pub updated_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserListItemRecord {
    pub work: WorkSummary,
    pub position: i32,
    #[serde(default)]
    pub note: String,
    pub added_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserListDetailResponse {
    pub list: UserListSummary,
    pub items: Vec<UserListItemRecord>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PublicListsResponse {
    pub lists: Vec<UserListSummary>,
    pub total: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MyListsResponse {
    pub owned: Vec<UserListSummary>,
    pub following: Vec<UserListSummary>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserListItemInput {
    pub work_id: String,
    #[serde(default)]
    pub note: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateUserListRequest {
    pub title: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub visibility: Option<String>,
    #[serde(default)]
    pub is_nsfw: Option<bool>,
    #[serde(default)]
    pub source_category_key: Option<String>,
    #[serde(default)]
    pub items: Option<Vec<UserListItemInput>>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateUserListRequest {
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub visibility: Option<String>,
    #[serde(default)]
    pub is_nsfw: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReplaceUserListItemsRequest {
    pub items: Vec<UserListItemInput>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncCategoryListInput {
    pub source_category_key: String,
    pub title: String,
    #[serde(default)]
    pub work_ids: Vec<String>,
    #[serde(default)]
    pub is_nsfw: Option<bool>,
    #[serde(default)]
    pub visibility: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncCategoriesRequest {
    pub categories: Vec<SyncCategoryListInput>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncCategoriesResponse {
    pub lists: Vec<UserListSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FollowListResponse {
    pub list_id: String,
    pub following: bool,
    pub follower_count: usize,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CloneListRequest {
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub add_to_library: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CloneListResponse {
    pub list: UserListSummary,
    pub added_to_library: usize,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AdminChapterSort {
    #[default]
    Recent,
    Most,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdminChapterRow {
    pub work_id: String,
    pub title: String,
    pub chapter_number: f64,
    pub comment_count: usize,
    pub hidden_count: usize,
    pub last_comment_at_ms: i64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdminOverviewResponse {
    pub visible_comments: usize,
    pub hidden_comments: usize,
    pub deleted_comments: usize,
    pub reported_comments: usize,
    pub commenters: usize,
    /// Distinct GLC IDs that commented, voted, rated, or saved a title or list.
    pub active_accounts: usize,
    pub commented_works: usize,
    /// Total chapters behind the paged `chapters` rows.
    pub commented_chapters: usize,
    pub chapters: Vec<AdminChapterRow>,
}

/// 403 body: lets a signed-in owner see which account ID to put in `ADMIN_SUBS`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdminDeniedResponse {
    pub account_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TelemetryEventCount {
    pub name: String,
    pub count: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdminTelemetrySite {
    pub label: String,
    /// False when Umami could not be read; the counts are then meaningless, not zero.
    pub available: bool,
    pub visitors: u64,
    pub visits: u64,
    pub pageviews: u64,
    pub events: Vec<TelemetryEventCount>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdminTelemetryResponse {
    pub configured: bool,
    pub days: u16,
    pub sites: Vec<AdminTelemetrySite>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SitemapWorkEntry {
    pub work_id: String,
    pub updated_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SitemapSlugEntry {
    pub slug: String,
    pub updated_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SitemapIndexResponse {
    pub works: Vec<SitemapWorkEntry>,
    pub lists: Vec<SitemapSlugEntry>,
    pub creator_series: Vec<SitemapSlugEntry>,
    pub page: usize,
    pub page_size: usize,
    pub total_works: usize,
    pub total_pages: usize,
}
