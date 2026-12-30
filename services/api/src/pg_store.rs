use std::collections::{HashMap, HashSet};
use std::time::Duration;

use sqlx::postgres::PgPoolOptions;
use sqlx::{PgConnection, PgPool, Row};
use uuid::Uuid;

use crate::anilist::AnilistEnrichment;
use crate::dedup::{merge_works, redirects, AnilistIdentity};
use crate::models::{
    AdminChapterRow, AdminChapterSort, AdminOverviewResponse, CanonicalWorkFingerprint,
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
use crate::normalize::normalize_text;
use crate::proposals::{
    dedupe_key, ids_overlap, new_title_key, pick_match, similar_match, title_fits, KnownWork,
    WorkCandidate, WorkMatch, WorkQuery, MAX_PENDING_PROPOSALS, MAX_PENDING_PROPOSALS_PER_WORK,
};
use crate::store::{
    chapter_key, is_format_meta_tag, is_self_hosted_cover_url, make_list_slug, merge_tags,
    normalize_tag_key, sanitize_alias_record, sanitize_author, sanitize_chapter_number,
    sanitize_chapter_title, sanitize_cover_url, sanitize_list_description, sanitize_list_note,
    sanitize_list_title, sanitize_list_visibility, sanitize_official_link, sanitize_published_at,
    sanitize_reading_status, sanitize_release_year, sanitize_source_category_key,
    sanitize_source_signal, sanitize_status, sanitize_synopsis, sanitize_tags,
    sanitize_tracker_listing, should_upgrade_cover, DeleteCommentOutcome,
    AUTO_HIDE_REPORT_THRESHOLD, MAX_CHAPTER_SYNC_BATCH, MAX_COMMENT_CHARS, MAX_LIST_ITEMS,
    MAX_SYNC_CATEGORIES_BATCH, PRIVATE_INDEX_TAGS,
};

/// True for works `w` that search engines should skip; `$1` is `PRIVATE_INDEX_TAGS`. These are adult
/// works, and creators' own comics without a public series.
macro_rules! kept_from_search_sql {
    () => {
        r#"(
            EXISTS (SELECT 1 FROM unnest(w.canonical_tags) AS t WHERE LOWER(BTRIM(t)) = ANY($1))
            OR (
                w.creator_original
                AND NOT EXISTS (
                    SELECT 1 FROM creator_series cs
                    WHERE cs.work_id = w.work_id
                      AND cs.visibility = 'published' AND cs.is_nsfw = FALSE
                )
            )
        )"#
    };
}

/// True for creators' own comics `w` without a published series: drafts, and series that were deleted
/// or taken down. Only their creator may see them. `NOT IN` runs once per query. `NOT EXISTS` is
/// costed per work, which makes PostgreSQL compile every catalog query first.
macro_rules! unpublished_original_sql {
    () => {
        r#"(
            w.creator_original
            AND w.work_id NOT IN (
                SELECT cs.work_id FROM creator_series cs WHERE cs.visibility = 'published'
            )
        )"#
    };
}

/// True when user `$2` is the creator of work `w`.
const OWN_SERIES_SQL: &str = "EXISTS (SELECT 1 FROM creator_series own WHERE own.work_id = w.work_id AND own.owner_sub = $2)";

const MIGRATION_0001: &str = include_str!("../migrations/0001_initial_catalog_social.sql");
const MIGRATION_0002: &str = include_str!("../migrations/0002_social_votes_moderation.sql");
const MIGRATION_0003: &str = include_str!("../migrations/0003_creators_publishing.sql");
const MIGRATION_0004: &str = include_str!("../migrations/0004_work_metadata_chapters.sql");
const MIGRATION_0005: &str = include_str!("../migrations/0005_creator_follows_support.sql");
const MIGRATION_0006: &str = include_str!("../migrations/0006_work_aliases_trackers_sources.sql");
const MIGRATION_0007: &str = include_str!("../migrations/0007_user_reading_list.sql");
const MIGRATION_0008: &str = include_str!("../migrations/0008_catalog_seeder_signals.sql");
const MIGRATION_0009: &str = include_str!("../migrations/0009_user_lists.sql");
const MIGRATION_0010: &str = include_str!("../migrations/0010_catalog_and_library_indexes.sql");
const MIGRATION_0011: &str = include_str!("../migrations/0011_catalog_proposals.sql");
const MIGRATION_0012: &str = include_str!("../migrations/0012_perf_rollups_and_tag_keys.sql");
const MIGRATION_0013: &str = include_str!("../migrations/0013_work_redirects.sql");
const MIGRATION_0014: &str = include_str!("../migrations/0014_creator_original.sql");
const MIGRATION_0015: &str = include_str!("../migrations/0015_relist_creator_chapters.sql");

/// Holds a PostgreSQL session advisory lock on a dedicated pooled connection until released or dropped.
pub struct PgAdvisoryLock {
    conn: sqlx::pool::PoolConnection<sqlx::Postgres>,
    key: i64,
}

impl PgAdvisoryLock {
    pub async fn release(mut self) {
        let _ = sqlx::query("SELECT pg_advisory_unlock($1)")
            .bind(self.key)
            .execute(&mut *self.conn)
            .await;
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Submitter {
    Reader,
    /// Someone adding a comic of their own.
    Creator,
    /// AniList data, whose IDs can be trusted.
    Seeder,
}

#[derive(Clone)]
pub struct PgCatalogStore {
    pool: PgPool,
    merges_duplicates: bool,
}

impl PgCatalogStore {
    pub async fn connect(database_url: &str) -> Result<Self, sqlx::Error> {
        let pool = PgPoolOptions::new()
            .max_connections(20)
            .acquire_timeout(Duration::from_secs(5))
            .idle_timeout(Duration::from_secs(300))
            .connect(database_url)
            .await?;
        sqlx::raw_sql(MIGRATION_0001).execute(&pool).await?;
        sqlx::raw_sql(MIGRATION_0002).execute(&pool).await?;
        sqlx::raw_sql(MIGRATION_0003).execute(&pool).await?;
        sqlx::raw_sql(MIGRATION_0004).execute(&pool).await?;
        sqlx::raw_sql(MIGRATION_0005).execute(&pool).await?;
        sqlx::raw_sql(MIGRATION_0006).execute(&pool).await?;
        sqlx::raw_sql(MIGRATION_0007).execute(&pool).await?;
        sqlx::raw_sql(MIGRATION_0008).execute(&pool).await?;
        sqlx::raw_sql(MIGRATION_0009).execute(&pool).await?;
        sqlx::raw_sql(MIGRATION_0010).execute(&pool).await?;
        sqlx::raw_sql(MIGRATION_0011).execute(&pool).await?;
        sqlx::raw_sql(MIGRATION_0012).execute(&pool).await?;
        sqlx::raw_sql(MIGRATION_0013).execute(&pool).await?;
        sqlx::raw_sql(MIGRATION_0014).execute(&pool).await?;
        sqlx::raw_sql(MIGRATION_0015).execute(&pool).await?;
        let merges_duplicates =
            std::env::var("MSYNC_MERGE_DUPLICATE_WORKS").ok().as_deref() == Some("1");
        Ok(Self {
            pool,
            merges_duplicates,
        })
    }

    #[cfg(test)]
    pub fn with_duplicate_merging(mut self, enabled: bool) -> Self {
        self.merges_duplicates = enabled;
        self
    }

    pub fn pool(&self) -> PgPool {
        self.pool.clone()
    }

    pub async fn try_acquire_advisory_lock(
        &self,
        key: i64,
    ) -> Result<Option<PgAdvisoryLock>, sqlx::Error> {
        let mut conn = self.pool.acquire().await?;
        let acquired: bool = sqlx::query_scalar("SELECT pg_try_advisory_lock($1)")
            .bind(key)
            .fetch_one(&mut *conn)
            .await?;
        if acquired {
            Ok(Some(PgAdvisoryLock { conn, key }))
        } else {
            Ok(None)
        }
    }

    pub async fn health_check(&self) -> Result<(), sqlx::Error> {
        let _one: i32 = sqlx::query_scalar("SELECT 1").fetch_one(&self.pool).await?;
        Ok(())
    }

    pub async fn resolve_or_create(
        &self,
        req: WorkResolveRequest,
        viewer_sub: Option<&str>,
    ) -> Result<WorkSummary, sqlx::Error> {
        self.resolve_from(Submitter::Reader, req, viewer_sub).await
    }

    pub async fn resolve_creator_original(
        &self,
        req: WorkResolveRequest,
        viewer_sub: Option<&str>,
    ) -> Result<WorkSummary, sqlx::Error> {
        self.resolve_from(Submitter::Creator, req, viewer_sub).await
    }

    async fn resolve_from(
        &self,
        from: Submitter,
        req: WorkResolveRequest,
        viewer_sub: Option<&str>,
    ) -> Result<WorkSummary, sqlx::Error> {
        let mut last_err = None;
        for attempt in 0..2 {
            match self.resolve_or_create_tx(&req, from).await {
                Ok(work_id) => {
                    return self
                        .get_work(&work_id, viewer_sub)
                        .await?
                        .ok_or(sqlx::Error::RowNotFound);
                }
                Err(err) if attempt == 0 && is_unique_violation(&err) => {
                    last_err = Some(err);
                }
                Err(err) => return Err(err),
            }
        }
        Err(last_err.unwrap_or(sqlx::Error::RowNotFound))
    }

    /// Only `Submitter::Seeder` may merge into the work holding its ID under any title, though never
    /// into one whose IDs differ. Everyone else merges only when title and IDs agree.
    async fn resolve_or_create_tx(
        &self,
        req: &WorkResolveRequest,
        from: Submitter,
    ) -> Result<String, sqlx::Error> {
        let query = WorkQuery::from_request(req);
        let clean_author = sanitize_author(req.author.as_deref());
        let clean_synopsis = sanitize_synopsis(req.synopsis.as_deref());
        let clean_status = sanitize_status(req.status.as_deref());
        let clean_year = sanitize_release_year(req.release_year);
        let clean_cover = sanitize_cover_url(req.cover_url.as_deref());
        let clean_tags = sanitize_tags(req.fingerprint.canonical_tags.as_deref());

        let with_unpublished = from == Submitter::Creator;
        let mut tx = self.pool.begin().await?;
        let candidates = exact_candidates(&mut tx, &query, with_unpublished).await?;
        let verified_owner = candidates
            .iter()
            .find(|c| from == Submitter::Seeder && ids_overlap(&c.ids, &query.ids))
            .map(|c| c.work_id.clone());
        let matched_id = if verified_owner.is_some() {
            verified_owner
        } else {
            match match_candidates(&mut tx, &query, &candidates, with_unpublished).await? {
                Some(found) if !found.agrees && from != Submitter::Seeder => {
                    return Ok(found.work_id)
                }
                Some(found) if !found.agrees => None,
                found => found.map(|m| m.work_id),
            }
        };
        if let (Submitter::Creator, Some(id)) = (from, &matched_id) {
            // The catalog has no drafts, so a draft must not fill in a title that was already there.
            let own: bool = sqlx::query_scalar(
                "SELECT creator_original FROM canonical_works WHERE work_id = $1",
            )
            .bind(id)
            .fetch_one(&mut *tx)
            .await?;
            if !own {
                return Ok(id.clone());
            }
        }
        let WorkQuery {
            title: norm_title,
            author: norm_author,
            ids: mut incoming,
        } = query;
        drop_ids_of_unpublished(&mut tx, &mut incoming).await?;

        let now = now_ms();
        let work_id = if let Some(existing_id) = matched_id {
            sqlx::query(
                r#"
                UPDATE canonical_works
                SET mal_id = COALESCE(mal_id, $2),
                    anilist_id = COALESCE(anilist_id, $3),
                    kitsu_id = COALESCE(kitsu_id, $4),
                    mangadex_id = COALESCE(mangadex_id, $5),
                    mangaupdates_id = COALESCE(mangaupdates_id, $6),
                    author = COALESCE(author, $7),
                    synopsis = COALESCE(synopsis, $8),
                    status = COALESCE(status, $9),
                    release_year = COALESCE(release_year, $10),
                    cover_url = COALESCE(cover_url, $11),
                    canonical_tags = CASE
                        WHEN cardinality(canonical_tags) = 0 AND cardinality($12::TEXT[]) > 0 THEN $12
                        ELSE canonical_tags
                    END,
                    updated_at_ms = $13
                WHERE work_id = $1
                "#,
            )
            .bind(&existing_id)
            .bind(incoming.mal)
            .bind(incoming.anilist)
            .bind(incoming.kitsu)
            .bind(incoming.mangadex.as_deref())
            .bind(incoming.mangaupdates.as_deref())
            .bind(clean_author.as_deref())
            .bind(clean_synopsis.as_deref())
            .bind(clean_status.as_deref())
            .bind(clean_year)
            .bind(clean_cover.as_deref())
            .bind(&clean_tags)
            .bind(now)
            .execute(&mut *tx)
            .await?;

            if !norm_title.is_empty() {
                sqlx::query(
                    r#"
                    INSERT INTO work_aliases (work_id, normalized_alias, raw_title)
                    VALUES ($1, $2, $3)
                    ON CONFLICT (work_id, normalized_alias) DO NOTHING
                    "#,
                )
                .bind(&existing_id)
                .bind(&norm_title)
                .bind(req.title.trim())
                .execute(&mut *tx)
                .await?;
            }
            existing_id
        } else {
            let new_id = format!("wrk_{}", Uuid::new_v4().simple());
            sqlx::query(
                r#"
                INSERT INTO canonical_works (
                    work_id, canonical_title, normalized_title, normalized_author,
                    author, synopsis, status, release_year, cover_url,
                    mal_id, anilist_id, kitsu_id, mangadex_id, mangaupdates_id,
                    canonical_tags, created_at_ms, updated_at_ms, creator_original
                )
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $16, $17)
                "#,
            )
            .bind(&new_id)
            .bind(req.title.trim())
            .bind(&norm_title)
            .bind(norm_author.as_deref())
            .bind(clean_author.as_deref())
            .bind(clean_synopsis.as_deref())
            .bind(clean_status.as_deref())
            .bind(clean_year)
            .bind(clean_cover.as_deref())
            .bind(incoming.mal)
            .bind(incoming.anilist)
            .bind(incoming.kitsu)
            .bind(incoming.mangadex.as_deref())
            .bind(incoming.mangaupdates.as_deref())
            .bind(&clean_tags)
            .bind(now)
            .bind(from == Submitter::Creator)
            .execute(&mut *tx)
            .await?;
            sqlx::query("DELETE FROM catalog_proposals WHERE dedupe_key = $1")
                .bind(new_title_key(&norm_title))
                .execute(&mut *tx)
                .await?;
            new_id
        };

        tx.commit().await?;
        Ok(work_id)
    }

    /// Finds the work a submission or lookup refers to without changing anything.
    pub async fn find_work(&self, query: &WorkQuery) -> Result<Option<WorkMatch>, sqlx::Error> {
        let mut conn = self.pool.acquire().await?;
        let candidates = exact_candidates(&mut conn, query, false).await?;
        match_candidates(&mut conn, query, &candidates, false).await
    }

    pub async fn known_work(
        &self,
        work_id: &str,
        viewer_sub: Option<&str>,
        ids_owned_elsewhere: bool,
    ) -> Result<Option<KnownWork>, sqlx::Error> {
        let Some(summary) = self.get_work(work_id, viewer_sub).await? else {
            return Ok(None);
        };
        let mut titles: HashSet<String> = known_titles(&self.pool, work_id)
            .await?
            .into_iter()
            .collect();
        titles.insert(normalize_text(&summary.canonical_title));
        let chapters: HashMap<i64, bool> = sqlx::query_as::<_, (f64, bool)>(
            "SELECT chapter_number, chapter_title <> '' FROM work_chapters WHERE work_id = $1",
        )
        .bind(work_id)
        .fetch_all(&self.pool)
        .await?
        .into_iter()
        .map(|(number, has_title)| (chapter_key(number), has_title))
        .collect();
        Ok(Some(KnownWork {
            summary,
            titles,
            chapters,
            ids_owned_elsewhere,
        }))
    }

    pub async fn add_proposal(
        &self,
        work_id: Option<&str>,
        payload: &CatalogProposalPayload,
    ) -> Result<(), sqlx::Error> {
        sqlx::query(
            r#"
            INSERT INTO catalog_proposals (id, work_id, dedupe_key, payload, created_at_ms, updated_at_ms)
            SELECT $1, $2, $3, $4::TEXT::JSONB, $5, $5
            WHERE EXISTS (SELECT 1 FROM catalog_proposals WHERE dedupe_key = $3)
               OR (
                   (SELECT COUNT(*) FROM catalog_proposals WHERE status = 'pending') < $6
                   AND (
                       SELECT COUNT(*) FROM catalog_proposals
                       WHERE work_id = $2 AND status = 'pending'
                   ) < $7
               )
            ON CONFLICT (dedupe_key) DO UPDATE SET
                submit_count = catalog_proposals.submit_count + 1,
                updated_at_ms = EXCLUDED.updated_at_ms
            "#,
        )
        .bind(format!("prop_{}", Uuid::new_v4().simple()))
        .bind(work_id)
        .bind(dedupe_key(work_id, payload))
        .bind(encode_payload(payload)?)
        .bind(now_ms())
        .bind(MAX_PENDING_PROPOSALS)
        .bind(MAX_PENDING_PROPOSALS_PER_WORK)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn list_proposals(
        &self,
        limit: usize,
    ) -> Result<CatalogProposalsResponse, sqlx::Error> {
        let total =
            sqlx::query_scalar("SELECT COUNT(*) FROM catalog_proposals WHERE status = 'pending'")
                .fetch_one(&self.pool)
                .await?;
        let rows = sqlx::query(&format!(
            "{PROPOSAL_SELECT} ORDER BY p.submit_count DESC, p.created_at_ms DESC, p.id LIMIT $1"
        ))
        .bind(limit as i64)
        .fetch_all(&self.pool)
        .await?;
        Ok(CatalogProposalsResponse {
            total,
            proposals: rows
                .into_iter()
                .map(row_to_proposal)
                .collect::<Result<_, _>>()?,
        })
    }

    pub async fn get_proposal(&self, id: &str) -> Result<Option<CatalogProposal>, sqlx::Error> {
        sqlx::query(&format!("{PROPOSAL_SELECT} AND p.id = $1"))
            .bind(id)
            .fetch_optional(&self.pool)
            .await?
            .map(row_to_proposal)
            .transpose()
    }

    /// Keeps the key so the same submission is not proposed again, and drops its content.
    pub async fn reject_proposal(&self, id: &str) -> Result<bool, sqlx::Error> {
        let done = sqlx::query(
            "UPDATE catalog_proposals SET status = 'rejected', payload = '{}', updated_at_ms = $2 WHERE id = $1 AND status = 'pending'",
        )
        .bind(id)
        .bind(now_ms())
        .execute(&self.pool)
        .await?;
        Ok(done.rows_affected() > 0)
    }

    /// Adds an approved proposal to `work_id`, filling only what the work still lacks.
    pub async fn apply_proposal(
        &self,
        id: &str,
        work_id: &str,
        payload: &CatalogProposalPayload,
    ) -> Result<(), sqlx::Error> {
        let ids = payload.external_ids.clone().unwrap_or_default();
        let norm_author = payload
            .author
            .as_deref()
            .map(normalize_text)
            .filter(|s| !s.is_empty());
        let mut tx = self.pool.begin().await?;
        sqlx::query(
            r#"
            UPDATE canonical_works w
            SET mal_id = COALESCE(mal_id, CASE WHEN NOT EXISTS (SELECT 1 FROM canonical_works o WHERE o.mal_id = $2) THEN $2 END),
                anilist_id = COALESCE(anilist_id, CASE WHEN NOT EXISTS (SELECT 1 FROM canonical_works o WHERE o.anilist_id = $3) THEN $3 END),
                kitsu_id = COALESCE(kitsu_id, CASE WHEN NOT EXISTS (SELECT 1 FROM canonical_works o WHERE o.kitsu_id = $4) THEN $4 END),
                mangadex_id = COALESCE(mangadex_id, CASE WHEN NOT EXISTS (SELECT 1 FROM canonical_works o WHERE o.mangadex_id = $5) THEN $5 END),
                mangaupdates_id = COALESCE(mangaupdates_id, CASE WHEN NOT EXISTS (SELECT 1 FROM canonical_works o WHERE o.mangaupdates_id = $6) THEN $6 END),
                normalized_author = COALESCE(normalized_author, $7),
                author = COALESCE(author, $8),
                synopsis = COALESCE(synopsis, $9),
                status = COALESCE(status, $10),
                release_year = COALESCE(release_year, $11),
                cover_url = COALESCE(cover_url, $12),
                canonical_tags = CASE WHEN cardinality(canonical_tags) = 0 THEN $13 ELSE canonical_tags END,
                updated_at_ms = $14
            WHERE w.work_id = $1
            "#,
        )
        .bind(work_id)
        .bind(ids.mal)
        .bind(ids.anilist)
        .bind(ids.kitsu)
        .bind(ids.mangadex.as_deref())
        .bind(ids.mangaupdates.as_deref())
        .bind(norm_author.as_deref())
        .bind(payload.author.as_deref())
        .bind(payload.synopsis.as_deref())
        .bind(payload.status.as_deref())
        .bind(payload.release_year)
        .bind(payload.cover_url.as_deref())
        .bind(&payload.tags)
        .bind(now_ms())
        .execute(&mut *tx)
        .await?;
        for title in &payload.titles {
            sqlx::query(
                r#"
                INSERT INTO work_aliases (work_id, normalized_alias, raw_title)
                VALUES ($1, $2, $3)
                ON CONFLICT (work_id, normalized_alias) DO NOTHING
                "#,
            )
            .bind(work_id)
            .bind(normalize_text(title))
            .bind(title)
            .execute(&mut *tx)
            .await?;
        }
        for chapter in &payload.chapters {
            sqlx::query(
                r#"
                INSERT INTO work_chapters (
                    work_id, chapter_number, volume_number, chapter_title, published_at_ms, updated_at_ms
                )
                VALUES ($1, $2, $3, $4, $5, $6)
                ON CONFLICT (work_id, chapter_number)
                DO UPDATE SET
                    volume_number = COALESCE(work_chapters.volume_number, EXCLUDED.volume_number),
                    chapter_title = CASE
                        WHEN work_chapters.chapter_title = '' THEN EXCLUDED.chapter_title
                        ELSE work_chapters.chapter_title
                    END,
                    published_at_ms = COALESCE(work_chapters.published_at_ms, EXCLUDED.published_at_ms),
                    updated_at_ms = EXCLUDED.updated_at_ms
                "#,
            )
            .bind(work_id)
            .bind(chapter.chapter_number)
            .bind(chapter.volume_number)
            .bind(chapter.chapter_title.as_deref().unwrap_or_default())
            .bind(chapter.published_at_ms)
            .bind(now_ms())
            .execute(&mut *tx)
            .await?;
        }
        sqlx::query("DELETE FROM catalog_proposals WHERE id = $1")
            .bind(id)
            .execute(&mut *tx)
            .await?;
        tx.commit().await
    }

    pub async fn list_works(
        &self,
        filter: &crate::store::ListWorksFilter<'_>,
        viewer_sub: Option<&str>,
    ) -> Result<Vec<WorkSummary>, sqlx::Error> {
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
        let limit_i64 = (filter.limit.clamp(1, 200)) as i64;
        let offset_i64 = filter.offset as i64;

        let order_clause = match sort_mode.as_str() {
            "comments" => "comment_count DESC, rating_count DESC, w.work_id ASC",
            "trending" => {
                "trending_score DESC, w.updated_at_ms DESC, average_rating DESC, w.work_id ASC"
            }
            "updated" => {
                "has_chapters DESC, w.updated_at_ms DESC, latest_chapter DESC NULLS LAST, w.work_id ASC"
            }
            _ => {
                "average_rating DESC, rating_count DESC, COALESCE(w.anilist_score, 0) DESC, COALESCE(w.anilist_popularity, 0) DESC, w.updated_at_ms DESC, w.work_id ASC"
            }
        };

        let format_clause = match norm_format.as_deref() {
            Some("manhwa") => {
                "AND w.canonical_tag_keys && ARRAY['manhwa', 'webtoon', 'webtoons', 'korean', 'long strip']::TEXT[]"
            }
            Some("manhua") => "AND w.canonical_tag_keys && ARRAY['manhua', 'chinese']::TEXT[]",
            Some("manga") => {
                "AND NOT (w.canonical_tag_keys && ARRAY['manhwa', 'webtoon', 'webtoons', 'korean', 'long strip', 'manhua', 'chinese']::TEXT[])"
            }
            _ => "",
        };

        let sql = if norm_q.is_some() {
            format!(
                r#"
                SELECT
                    w.work_id,
                    w.canonical_title,
                    w.author,
                    w.synopsis,
                    w.status,
                    w.release_year,
                    w.cover_url,
                    w.canonical_tags,
                    w.mal_id,
                    w.anilist_id,
                    w.kitsu_id,
                    w.mangadex_id,
                    w.mangaupdates_id,
                    CASE
                        WHEN COALESCE(s.rating_count, 0) > 0
                            THEN ROUND((s.rating_sum::numeric / s.rating_count::numeric), 1)::float8
                        ELSE 0.0
                    END AS average_rating,
                    COALESCE(s.rating_count, 0)::bigint AS rating_count,
                    COALESCE(s.comment_count, 0)::bigint AS comment_count,
                    ur.stars AS user_rating,
                    COALESCE(s.chapter_count, 0)::bigint AS chapter_count,
                    s.latest_chapter AS latest_chapter,
                    (CASE WHEN COALESCE(s.chapter_count, 0) > 0 THEN 1 ELSE 0 END) AS has_chapters,
                    (
                        COALESCE(s.comment_count, 0) * 5
                        + COALESCE(s.rating_count, 0) * 6
                        + COALESCE(s.reader_count, 0) * 8
                        + COALESCE(s.source_report_sum, 0) * 6
                        + LEAST(COALESCE(s.chapter_count, 0), 200)
                        + CASE WHEN w.cover_url IS NOT NULL THEN 20 ELSE 0 END
                        + LEAST(GREATEST(COALESCE(w.anilist_popularity, 0), 0)::bigint / 2500, 120)
                        + GREATEST(COALESCE(w.anilist_score, 0), 0)::bigint / 2
                    ) AS trending_score
                FROM canonical_works w
                LEFT JOIN work_stats s ON s.work_id = w.work_id
                LEFT JOIN work_ratings ur ON ur.work_id = w.work_id AND ur.user_sub = $2
                WHERE (
                    w.normalized_title LIKE '%' || $1 || '%'
                    OR (w.normalized_author IS NOT NULL AND w.normalized_author LIKE '%' || $1 || '%')
                    OR (w.normalized_title % $1 AND similarity(w.normalized_title, $1) >= 0.35)
                    OR EXISTS (
                        SELECT 1 FROM work_aliases a
                        WHERE a.work_id = w.work_id AND a.normalized_alias LIKE '%' || $1 || '%'
                    )
                )
                  AND ($3::TEXT IS NULL OR w.status = $3)
                  AND ($4::TEXT IS NULL OR w.canonical_tag_keys @> ARRAY[$4]::TEXT[])
                  AND ($5::TEXT IS NULL OR w.canonical_tag_keys @> ARRAY[$5]::TEXT[])
                  AND ($6::SMALLINT IS NULL OR w.release_year >= $6)
                  AND ($7::SMALLINT IS NULL OR w.release_year <= $7)
                  {format_clause}
                  AND NOT {unpublished}
                ORDER BY similarity(w.normalized_title, $1) DESC, {order_clause}
                LIMIT $8 OFFSET $9
                "#,
                unpublished = unpublished_original_sql!(),
            )
        } else {
            format!(
                r#"
                SELECT
                    w.work_id,
                    w.canonical_title,
                    w.author,
                    w.synopsis,
                    w.status,
                    w.release_year,
                    w.cover_url,
                    w.canonical_tags,
                    w.mal_id,
                    w.anilist_id,
                    w.kitsu_id,
                    w.mangadex_id,
                    w.mangaupdates_id,
                    CASE
                        WHEN COALESCE(s.rating_count, 0) > 0
                            THEN ROUND((s.rating_sum::numeric / s.rating_count::numeric), 1)::float8
                        ELSE 0.0
                    END AS average_rating,
                    COALESCE(s.rating_count, 0)::bigint AS rating_count,
                    COALESCE(s.comment_count, 0)::bigint AS comment_count,
                    ur.stars AS user_rating,
                    COALESCE(s.chapter_count, 0)::bigint AS chapter_count,
                    s.latest_chapter AS latest_chapter,
                    (CASE WHEN COALESCE(s.chapter_count, 0) > 0 THEN 1 ELSE 0 END) AS has_chapters,
                    (
                        COALESCE(s.comment_count, 0) * 5
                        + COALESCE(s.rating_count, 0) * 6
                        + COALESCE(s.reader_count, 0) * 8
                        + COALESCE(s.source_report_sum, 0) * 6
                        + LEAST(COALESCE(s.chapter_count, 0), 200)
                        + CASE WHEN w.cover_url IS NOT NULL THEN 20 ELSE 0 END
                        + LEAST(GREATEST(COALESCE(w.anilist_popularity, 0), 0)::bigint / 2500, 120)
                        + GREATEST(COALESCE(w.anilist_score, 0), 0)::bigint / 2
                    ) AS trending_score
                FROM canonical_works w
                LEFT JOIN work_stats s ON s.work_id = w.work_id
                LEFT JOIN work_ratings ur ON ur.work_id = w.work_id AND ur.user_sub = $1
                WHERE ($2::TEXT IS NULL OR w.status = $2)
                  AND ($3::TEXT IS NULL OR w.canonical_tag_keys @> ARRAY[$3]::TEXT[])
                  AND ($4::TEXT IS NULL OR w.canonical_tag_keys @> ARRAY[$4]::TEXT[])
                  AND ($5::SMALLINT IS NULL OR w.release_year >= $5)
                  AND ($6::SMALLINT IS NULL OR w.release_year <= $6)
                  {format_clause}
                  AND NOT {unpublished}
                ORDER BY {order_clause}
                LIMIT $7 OFFSET $8
                "#,
                unpublished = unpublished_original_sql!(),
            )
        };

        let rows = if let Some(q) = norm_q {
            sqlx::query(&sql)
                .bind(&q)
                .bind(viewer_sub)
                .bind(norm_status.as_deref())
                .bind(norm_tag.as_deref())
                .bind(norm_subtag.as_deref())
                .bind(eff_year_min)
                .bind(eff_year_max)
                .bind(limit_i64)
                .bind(offset_i64)
                .fetch_all(&self.pool)
                .await?
        } else {
            sqlx::query(&sql)
                .bind(viewer_sub)
                .bind(norm_status.as_deref())
                .bind(norm_tag.as_deref())
                .bind(norm_subtag.as_deref())
                .bind(eff_year_min)
                .bind(eff_year_max)
                .bind(limit_i64)
                .bind(offset_i64)
                .fetch_all(&self.pool)
                .await?
        };

        Ok(rows.into_iter().map(row_to_summary).collect())
    }

    pub async fn get_work(
        &self,
        work_id: &str,
        viewer_sub: Option<&str>,
    ) -> Result<Option<WorkSummary>, sqlx::Error> {
        let row = sqlx::query(
            r#"
            SELECT
                w.work_id,
                w.canonical_title,
                w.author,
                w.synopsis,
                w.status,
                w.release_year,
                w.cover_url,
                w.canonical_tags,
                w.mal_id,
                w.anilist_id,
                w.kitsu_id,
                w.mangadex_id,
                w.mangaupdates_id,
                CASE
                    WHEN COALESCE(s.rating_count, 0) > 0
                        THEN ROUND((s.rating_sum::numeric / s.rating_count::numeric), 1)::float8
                    ELSE 0.0
                END AS average_rating,
                COALESCE(s.rating_count, 0)::bigint AS rating_count,
                COALESCE(s.comment_count, 0)::bigint AS comment_count,
                ur.stars AS user_rating,
                COALESCE(s.chapter_count, 0)::bigint AS chapter_count,
                s.latest_chapter AS latest_chapter
            FROM canonical_works w
            LEFT JOIN work_stats s ON s.work_id = w.work_id
            LEFT JOIN work_ratings ur ON ur.work_id = w.work_id AND ur.user_sub = $2
            WHERE w.work_id = $1
            "#,
        )
        .bind(work_id)
        .bind(viewer_sub)
        .fetch_optional(&self.pool)
        .await?;

        Ok(row.map(row_to_summary))
    }

    pub async fn rate_work(
        &self,
        work_id: &str,
        user_sub: &str,
        author_handle: &str,
        req: RateRequest,
    ) -> Result<Option<WorkSummary>, sqlx::Error> {
        let exists: bool =
            sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM canonical_works WHERE work_id = $1)")
                .bind(work_id)
                .fetch_one(&self.pool)
                .await?;
        if !exists {
            return Ok(None);
        }

        let stars = req.stars.clamp(1, 5) as i16;
        let review = req
            .review
            .map(|r| r.trim().chars().take(2000).collect::<String>())
            .filter(|r| !r.is_empty());

        sqlx::query(
            r#"
            INSERT INTO work_ratings (work_id, user_sub, author_handle, stars, review, updated_at_ms)
            VALUES ($1, $2, $3, $4, $5, $6)
            ON CONFLICT (work_id, user_sub)
            DO UPDATE SET author_handle = EXCLUDED.author_handle, stars = EXCLUDED.stars, review = EXCLUDED.review, updated_at_ms = EXCLUDED.updated_at_ms
            "#,
        )
        .bind(work_id)
        .bind(user_sub)
        .bind(author_handle)
        .bind(stars)
        .bind(review.as_deref())
        .bind(now_ms())
        .execute(&self.pool)
        .await?;

        self.get_work(work_id, Some(user_sub)).await
    }

    pub async fn list_reviews(
        &self,
        work_id: &str,
    ) -> Result<Option<Vec<ReviewRecord>>, sqlx::Error> {
        let exists: bool =
            sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM canonical_works WHERE work_id = $1)")
                .bind(work_id)
                .fetch_one(&self.pool)
                .await?;
        if !exists {
            return Ok(None);
        }
        let rows = sqlx::query(
            r#"
            SELECT work_id, user_sub, author_handle, stars, review, updated_at_ms
            FROM work_ratings
            WHERE work_id = $1 AND review IS NOT NULL AND review <> ''
            ORDER BY updated_at_ms DESC
            LIMIT 50
            "#,
        )
        .bind(work_id)
        .fetch_all(&self.pool)
        .await?;

        let list = rows
            .into_iter()
            .map(|r| {
                let sub: String = r.get("user_sub");
                let stored_handle: String = r.get("author_handle");
                let handle = if stored_handle.trim().is_empty() {
                    let prefix: String = sub.chars().take(8).collect();
                    format!("reader_{prefix}")
                } else {
                    stored_handle
                };
                let stars: i16 = r.get("stars");
                ReviewRecord {
                    work_id: r.get("work_id"),
                    author_handle: handle,
                    stars: stars.clamp(1, 5) as u8,
                    review: r.get("review"),
                    updated_at_ms: r.get("updated_at_ms"),
                }
            })
            .collect();
        Ok(Some(list))
    }

    pub async fn list_comments(
        &self,
        work_id: &str,
        chapter: Option<f64>,
        sort: CommentSort,
        viewer_sub: Option<&str>,
    ) -> Result<Option<Vec<CommentRecord>>, sqlx::Error> {
        let exists: bool =
            sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM canonical_works WHERE work_id = $1)")
                .bind(work_id)
                .fetch_one(&self.pool)
                .await?;
        if !exists {
            return Ok(None);
        }

        let order_clause = match sort {
            CommentSort::New => "c.created_at_ms DESC",
            CommentSort::Top => "like_count DESC, c.created_at_ms DESC",
        };

        let rows = if let Some(ch) = chapter {
            let sql = format!(
                r#"
                SELECT
                    c.id,
                    c.work_id,
                    c.chapter_number,
                    c.author_handle,
                    c.body,
                    c.is_spoiler,
                    c.created_at_ms,
                    (SELECT COUNT(*)::bigint FROM comment_votes v WHERE v.comment_id = c.id) AS like_count,
                    CASE WHEN $3::text IS NOT NULL AND EXISTS(
                        SELECT 1 FROM comment_votes v2 WHERE v2.comment_id = c.id AND v2.user_sub = $3
                    ) THEN TRUE ELSE FALSE END AS viewer_liked,
                    CASE WHEN $3::text IS NOT NULL AND c.user_sub = $3 THEN TRUE ELSE FALSE END AS is_own
                FROM work_comments c
                WHERE c.work_id = $1
                  AND c.deleted_at_ms IS NULL
                  AND c.hidden_at_ms IS NULL
                  AND c.chapter_number BETWEEN ($2 - 0.001) AND ($2 + 0.001)
                ORDER BY {order_clause}
                LIMIT 100
                "#
            );
            sqlx::query(&sql)
                .bind(work_id)
                .bind(ch)
                .bind(viewer_sub)
                .fetch_all(&self.pool)
                .await?
        } else {
            let sql = format!(
                r#"
                SELECT
                    c.id,
                    c.work_id,
                    c.chapter_number,
                    c.author_handle,
                    c.body,
                    c.is_spoiler,
                    c.created_at_ms,
                    (SELECT COUNT(*)::bigint FROM comment_votes v WHERE v.comment_id = c.id) AS like_count,
                    CASE WHEN $2::text IS NOT NULL AND EXISTS(
                        SELECT 1 FROM comment_votes v2 WHERE v2.comment_id = c.id AND v2.user_sub = $2
                    ) THEN TRUE ELSE FALSE END AS viewer_liked,
                    CASE WHEN $2::text IS NOT NULL AND c.user_sub = $2 THEN TRUE ELSE FALSE END AS is_own
                FROM work_comments c
                WHERE c.work_id = $1
                  AND c.deleted_at_ms IS NULL
                  AND c.hidden_at_ms IS NULL
                ORDER BY {order_clause}
                LIMIT 100
                "#
            );
            sqlx::query(&sql)
                .bind(work_id)
                .bind(viewer_sub)
                .fetch_all(&self.pool)
                .await?
        };

        let list = rows
            .into_iter()
            .map(|r| {
                let like_count: i64 = r.get("like_count");
                CommentRecord {
                    id: r.get("id"),
                    work_id: r.get("work_id"),
                    chapter_number: r.get("chapter_number"),
                    author_handle: r.get("author_handle"),
                    body: r.get("body"),
                    is_spoiler: r.get("is_spoiler"),
                    created_at_ms: r.get("created_at_ms"),
                    like_count: like_count.max(0) as usize,
                    viewer_liked: r.get("viewer_liked"),
                    is_own: r.get("is_own"),
                }
            })
            .collect();
        Ok(Some(list))
    }

    pub async fn list_chapter_counts(
        &self,
        work_id: &str,
    ) -> Result<Option<Vec<ChapterCommentCount>>, sqlx::Error> {
        let exists: bool =
            sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM canonical_works WHERE work_id = $1)")
                .bind(work_id)
                .fetch_one(&self.pool)
                .await?;
        if !exists {
            return Ok(None);
        }

        let rows = sqlx::query(
            r#"
            SELECT
                ROUND(chapter_number::numeric, 3)::float8 AS chapter_number,
                COUNT(*)::bigint AS comment_count
            FROM work_comments
            WHERE work_id = $1
              AND chapter_number IS NOT NULL
              AND deleted_at_ms IS NULL
              AND hidden_at_ms IS NULL
            GROUP BY ROUND(chapter_number::numeric, 3)
            ORDER BY chapter_number ASC
            LIMIT 500
            "#,
        )
        .bind(work_id)
        .fetch_all(&self.pool)
        .await?;

        let counts = rows
            .into_iter()
            .map(|r| {
                let count: i64 = r.get("comment_count");
                ChapterCommentCount {
                    chapter_number: r.get("chapter_number"),
                    count: count.max(0) as usize,
                }
            })
            .collect();
        Ok(Some(counts))
    }

    pub async fn add_comment(
        &self,
        work_id: &str,
        user_sub: &str,
        author_handle: &str,
        req: PostCommentRequest,
    ) -> Result<Option<CommentRecord>, sqlx::Error> {
        let clean_body = req.body.trim();
        if clean_body.is_empty() {
            return Ok(None);
        }
        let exists: bool =
            sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM canonical_works WHERE work_id = $1)")
                .bind(work_id)
                .fetch_one(&self.pool)
                .await?;
        if !exists {
            return Ok(None);
        }

        let id = format!("cmt_{}", Uuid::new_v4().simple());
        let body: String = clean_body.chars().take(MAX_COMMENT_CHARS).collect();
        let created = now_ms();
        sqlx::query(
            r#"
            INSERT INTO work_comments (
                id, work_id, chapter_number, user_sub, author_handle, body, is_spoiler, created_at_ms
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
            "#,
        )
        .bind(&id)
        .bind(work_id)
        .bind(req.chapter_number)
        .bind(user_sub)
        .bind(author_handle)
        .bind(&body)
        .bind(req.is_spoiler)
        .bind(created)
        .execute(&self.pool)
        .await?;

        Ok(Some(CommentRecord {
            id,
            work_id: work_id.to_string(),
            chapter_number: req.chapter_number,
            author_handle: author_handle.to_string(),
            body,
            is_spoiler: req.is_spoiler,
            created_at_ms: created,
            like_count: 0,
            viewer_liked: false,
            is_own: true,
        }))
    }

    pub async fn toggle_comment_vote(
        &self,
        work_id: &str,
        comment_id: &str,
        user_sub: &str,
    ) -> Result<Option<CommentVoteResponse>, sqlx::Error> {
        let mut tx = self.pool.begin().await?;
        let exists: bool = sqlx::query_scalar(
            r#"
            SELECT EXISTS(
                SELECT 1 FROM work_comments
                WHERE id = $1 AND work_id = $2
                  AND deleted_at_ms IS NULL AND hidden_at_ms IS NULL
            )
            "#,
        )
        .bind(comment_id)
        .bind(work_id)
        .fetch_one(&mut *tx)
        .await?;
        if !exists {
            return Ok(None);
        }

        let removed =
            sqlx::query("DELETE FROM comment_votes WHERE comment_id = $1 AND user_sub = $2")
                .bind(comment_id)
                .bind(user_sub)
                .execute(&mut *tx)
                .await?
                .rows_affected();

        let liked = if removed > 0 {
            false
        } else {
            sqlx::query(
                r#"
                INSERT INTO comment_votes (comment_id, user_sub, created_at_ms)
                VALUES ($1, $2, $3)
                ON CONFLICT DO NOTHING
                "#,
            )
            .bind(comment_id)
            .bind(user_sub)
            .bind(now_ms())
            .execute(&mut *tx)
            .await?;
            true
        };

        let count: i64 =
            sqlx::query_scalar("SELECT COUNT(*)::bigint FROM comment_votes WHERE comment_id = $1")
                .bind(comment_id)
                .fetch_one(&mut *tx)
                .await?;
        tx.commit().await?;

        Ok(Some(CommentVoteResponse {
            comment_id: comment_id.to_string(),
            liked,
            like_count: count.max(0) as usize,
        }))
    }

    pub async fn delete_comment(
        &self,
        work_id: &str,
        comment_id: &str,
        user_sub: &str,
    ) -> Result<DeleteCommentOutcome, sqlx::Error> {
        let owner: Option<String> = sqlx::query_scalar(
            r#"
            SELECT user_sub FROM work_comments
            WHERE id = $1 AND work_id = $2 AND deleted_at_ms IS NULL
            "#,
        )
        .bind(comment_id)
        .bind(work_id)
        .fetch_optional(&self.pool)
        .await?;
        let Some(owner_sub) = owner else {
            return Ok(DeleteCommentOutcome::NotFound);
        };
        if owner_sub != user_sub {
            return Ok(DeleteCommentOutcome::Forbidden);
        }
        sqlx::query("UPDATE work_comments SET deleted_at_ms = $1 WHERE id = $2")
            .bind(now_ms())
            .bind(comment_id)
            .execute(&self.pool)
            .await?;
        Ok(DeleteCommentOutcome::Deleted)
    }

    pub async fn report_comment(
        &self,
        work_id: &str,
        comment_id: &str,
        reporter_sub: &str,
        reason: &str,
    ) -> Result<Option<ReportCommentResponse>, sqlx::Error> {
        let mut tx = self.pool.begin().await?;
        let exists: bool = sqlx::query_scalar(
            r#"
            SELECT EXISTS(
                SELECT 1 FROM work_comments
                WHERE id = $1 AND work_id = $2 AND deleted_at_ms IS NULL
            )
            "#,
        )
        .bind(comment_id)
        .bind(work_id)
        .fetch_one(&mut *tx)
        .await?;
        if !exists {
            return Ok(None);
        }

        let now = now_ms();
        sqlx::query(
            r#"
            INSERT INTO comment_reports (comment_id, reporter_sub, reason, created_at_ms)
            VALUES ($1, $2, $3, $4)
            ON CONFLICT (comment_id, reporter_sub) DO NOTHING
            "#,
        )
        .bind(comment_id)
        .bind(reporter_sub)
        .bind(reason)
        .bind(now)
        .execute(&mut *tx)
        .await?;

        let report_count: i64 = sqlx::query_scalar(
            "SELECT COUNT(*)::bigint FROM comment_reports WHERE comment_id = $1",
        )
        .bind(comment_id)
        .fetch_one(&mut *tx)
        .await?;

        let hidden = if (report_count.max(0) as usize) >= AUTO_HIDE_REPORT_THRESHOLD {
            sqlx::query(
                "UPDATE work_comments SET hidden_at_ms = COALESCE(hidden_at_ms, $1) WHERE id = $2",
            )
            .bind(now)
            .bind(comment_id)
            .execute(&mut *tx)
            .await?;
            true
        } else {
            false
        };
        tx.commit().await?;

        Ok(Some(ReportCommentResponse {
            comment_id: comment_id.to_string(),
            reported: true,
            hidden,
        }))
    }

    pub async fn list_work_chapters(
        &self,
        work_id: &str,
    ) -> Result<Option<Vec<WorkChapterMetadata>>, sqlx::Error> {
        let exists: bool =
            sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM canonical_works WHERE work_id = $1)")
                .bind(work_id)
                .fetch_one(&self.pool)
                .await?;
        if !exists {
            return Ok(None);
        }

        let rows = sqlx::query(
            r#"
            WITH indexed_chapters AS (
                SELECT
                    ROUND(chapter_number::numeric, 3) AS ch_key,
                    chapter_number,
                    volume_number,
                    chapter_title,
                    published_at_ms
                FROM work_chapters
                WHERE work_id = $1
            ),
            comment_counts AS (
                SELECT
                    ROUND(chapter_number::numeric, 3) AS ch_key,
                    ROUND(chapter_number::numeric, 3)::float8 AS chapter_number,
                    COUNT(*)::bigint AS comment_count
                FROM work_comments
                WHERE work_id = $1
                  AND chapter_number IS NOT NULL
                  AND deleted_at_ms IS NULL
                  AND hidden_at_ms IS NULL
                GROUP BY ROUND(chapter_number::numeric, 3)
            )
            SELECT
                COALESCE(wc.chapter_number, cc.chapter_number) AS chapter_number,
                wc.volume_number,
                COALESCE(wc.chapter_title, '') AS chapter_title,
                wc.published_at_ms,
                COALESCE(cc.comment_count, 0)::bigint AS comment_count
            FROM indexed_chapters wc
            FULL OUTER JOIN comment_counts cc
                ON wc.ch_key = cc.ch_key
            ORDER BY COALESCE(wc.chapter_number, cc.chapter_number) DESC
            LIMIT 2000
            "#,
        )
        .bind(work_id)
        .fetch_all(&self.pool)
        .await?;

        let chapters = rows
            .into_iter()
            .map(|r| {
                let count: i64 = r.get("comment_count");
                WorkChapterMetadata {
                    chapter_number: r.get("chapter_number"),
                    volume_number: r.get("volume_number"),
                    chapter_title: r.get("chapter_title"),
                    published_at_ms: r.get("published_at_ms"),
                    comment_count: count.max(0) as usize,
                }
            })
            .collect();
        Ok(Some(chapters))
    }

    pub async fn sync_work_chapters(
        &self,
        work_id: &str,
        chapters: Vec<ChapterMetadataInput>,
    ) -> Result<Option<SyncChaptersResponse>, sqlx::Error> {
        let exists: bool =
            sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM canonical_works WHERE work_id = $1)")
                .bind(work_id)
                .fetch_one(&self.pool)
                .await?;
        if !exists {
            return Ok(None);
        }

        let now = now_ms();
        let mut tx = self.pool.begin().await?;
        let chapters = chapters.into_iter().take(MAX_CHAPTER_SYNC_BATCH).collect();
        let synced_count = upsert_work_chapters(&mut tx, work_id, chapters, now).await?;

        let total_chapters: i64 =
            sqlx::query_scalar("SELECT COUNT(*)::bigint FROM work_chapters WHERE work_id = $1")
                .bind(work_id)
                .fetch_one(&mut *tx)
                .await?;

        tx.commit().await?;
        Ok(Some(SyncChaptersResponse {
            work_id: work_id.to_string(),
            synced_count,
            total_chapters: total_chapters.max(0) as usize,
        }))
    }

    pub async fn update_work_metadata(
        &self,
        work_id: &str,
        req: UpdateWorkMetadataRequest,
        viewer_sub: Option<&str>,
    ) -> Result<Option<WorkSummary>, sqlx::Error> {
        let exists: bool =
            sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM canonical_works WHERE work_id = $1)")
                .bind(work_id)
                .fetch_one(&self.pool)
                .await?;
        if !exists {
            return Ok(None);
        }

        let author = sanitize_author(req.author.as_deref());
        let norm_author = author
            .as_deref()
            .map(normalize_text)
            .filter(|s| !s.is_empty());
        let synopsis = sanitize_synopsis(req.synopsis.as_deref());
        let status = sanitize_status(req.status.as_deref());
        let year = sanitize_release_year(req.release_year);
        let tags: Option<Vec<String>> = req
            .tags
            .as_deref()
            .map(|t| sanitize_tags(Some(t)))
            .filter(|v| !v.is_empty());
        let now = now_ms();

        sqlx::query(
            r#"
            UPDATE canonical_works
            SET author = COALESCE($2, author),
                normalized_author = COALESCE($3, normalized_author),
                synopsis = COALESCE($4, synopsis),
                status = COALESCE($5, status),
                release_year = COALESCE($6, release_year),
                canonical_tags = COALESCE($7, canonical_tags),
                updated_at_ms = $8
            WHERE work_id = $1
            "#,
        )
        .bind(work_id)
        .bind(author.as_deref())
        .bind(norm_author.as_deref())
        .bind(synopsis.as_deref())
        .bind(status.as_deref())
        .bind(year)
        .bind(tags.as_deref())
        .bind(now)
        .execute(&self.pool)
        .await?;

        self.get_work(work_id, viewer_sub).await
    }

    pub async fn enrich_work_metadata(
        &self,
        work_id: &str,
        enrichment: AnilistEnrichment,
        viewer_sub: Option<&str>,
    ) -> Result<Option<WorkSummary>, sqlx::Error> {
        self.enrich_work_metadata_inner(work_id, enrichment, viewer_sub, true)
            .await
    }

    async fn enrich_work_metadata_inner(
        &self,
        work_id: &str,
        enrichment: AnilistEnrichment,
        viewer_sub: Option<&str>,
        touch_updated_at: bool,
    ) -> Result<Option<WorkSummary>, sqlx::Error> {
        let identity = AnilistIdentity::new(&enrichment);
        let Some(work) = sqlx::query(&format!(
            "SELECT {CANDIDATE_COLUMNS} FROM canonical_works w WHERE w.work_id = $1"
        ))
        .bind(work_id)
        .fetch_optional(&self.pool)
        .await?
        .map(row_to_candidate)
        .transpose()?
        else {
            return Ok(None);
        };
        let author = work.normalized_author.as_deref();
        if !identity.describes(&work.titles[0], author, &work.ids)
            // A creator's own comic may share its title with a published one.
            || (work.creator_original && !identity.wrote(author))
        {
            return self.get_work(work_id, viewer_sub).await;
        }

        let work_id = self.merge_duplicates(work_id, &identity).await?;
        let work_id = work_id.as_str();
        let (existing_cover, existing_tags): (Option<String>, Vec<String>) = sqlx::query_as(
            "SELECT cover_url, canonical_tags FROM canonical_works WHERE work_id = $1",
        )
        .bind(work_id)
        .fetch_one(&self.pool)
        .await?;

        let author = sanitize_author(enrichment.author.as_deref());
        let norm_author = author
            .as_deref()
            .map(normalize_text)
            .filter(|s| !s.is_empty());
        let synopsis = sanitize_synopsis(enrichment.synopsis.as_deref());
        let status = sanitize_status(enrichment.status.as_deref());
        let year = sanitize_release_year(enrichment.release_year);
        let upgrade_cover = sanitize_cover_url(enrichment.cover_url.as_deref())
            .filter(|candidate| should_upgrade_cover(existing_cover.as_deref(), candidate));
        let merged_tags = if enrichment.tags.is_empty() {
            existing_tags
        } else {
            merge_tags(&existing_tags, &enrichment.tags)
        };
        let now = now_ms();
        let next_updated_at = touch_updated_at.then_some(now);

        sqlx::query(
            r#"
            UPDATE canonical_works
            SET author = COALESCE(author, $2),
                normalized_author = COALESCE(normalized_author, $3),
                synopsis = COALESCE(synopsis, $4),
                status = COALESCE(status, $5),
                release_year = COALESCE(release_year, $6),
                cover_url = COALESCE($7, cover_url),
                mal_id = COALESCE(
                    mal_id,
                    CASE
                        WHEN $8::BIGINT IS NOT NULL
                         AND NOT EXISTS (
                             SELECT 1 FROM canonical_works cw2
                             WHERE cw2.mal_id = $8 AND cw2.work_id <> $1
                         )
                        THEN $8
                        ELSE NULL
                    END
                ),
                anilist_id = COALESCE(
                    anilist_id,
                    CASE
                        WHEN $9::BIGINT IS NOT NULL
                         AND NOT EXISTS (
                             SELECT 1 FROM canonical_works cw2
                             WHERE cw2.anilist_id = $9 AND cw2.work_id <> $1
                         )
                        THEN $9
                        ELSE NULL
                    END
                ),
                canonical_tags = CASE
                    WHEN cardinality($10::TEXT[]) > 0 THEN $10
                    ELSE canonical_tags
                END,
                anilist_popularity = COALESCE($11, anilist_popularity),
                anilist_score = COALESCE($12, anilist_score),
                updated_at_ms = COALESCE($13, updated_at_ms)
            WHERE work_id = $1
            "#,
        )
        .bind(work_id)
        .bind(author.as_deref())
        .bind(norm_author.as_deref())
        .bind(synopsis.as_deref())
        .bind(status.as_deref())
        .bind(year)
        .bind(upgrade_cover.as_deref())
        .bind(enrichment.external_ids.mal)
        .bind(enrichment.external_ids.anilist)
        .bind(&merged_tags)
        .bind(enrichment.popularity)
        .bind(enrichment.average_score)
        .bind(next_updated_at)
        .execute(&self.pool)
        .await?;

        for raw_alias in &enrichment.aliases {
            if let Some((norm, title, kind)) = sanitize_alias_record(raw_alias) {
                let _ = sqlx::query(
                    r#"
                    INSERT INTO work_aliases (work_id, normalized_alias, raw_title, source_kind)
                    VALUES ($1, $2, $3, $4)
                    ON CONFLICT (work_id, normalized_alias)
                    DO UPDATE SET
                        source_kind = CASE
                            WHEN work_aliases.source_kind = 'community' THEN EXCLUDED.source_kind
                            ELSE work_aliases.source_kind
                        END
                    "#,
                )
                .bind(work_id)
                .bind(&norm)
                .bind(&title)
                .bind(&kind)
                .execute(&self.pool)
                .await;
            }
        }

        // Removes titles that were attached to this work by mistake: AniList does not list them here,
        // and a work with another AniList ID carries them as its own title.
        if let Some(anilist) = identity.ids.anilist.filter(|_| self.merges_duplicates) {
            sqlx::query(
                r#"
                DELETE FROM work_aliases a
                USING canonical_works w
                WHERE w.work_id = $1
                  AND w.anilist_id = $2
                  AND a.work_id = w.work_id
                  AND a.normalized_alias <> w.normalized_title
                  AND a.normalized_alias <> ALL($3)
                  AND EXISTS (
                      SELECT 1 FROM canonical_works o
                      WHERE o.normalized_title = a.normalized_alias AND o.anilist_id <> $2
                  )
                "#,
            )
            .bind(work_id)
            .bind(anilist)
            .bind(&identity.titles)
            .execute(&self.pool)
            .await?;
        }

        for raw_listing in &enrichment.tracker_listings {
            if let Some(listing) = sanitize_tracker_listing(raw_listing) {
                let _ = sqlx::query(
                    r#"
                    INSERT INTO work_tracker_listings (work_id, tracker, remote_id, listed_title, url, updated_at_ms)
                    VALUES ($1, $2, $3, $4, $5, $6)
                    ON CONFLICT (work_id, tracker)
                    DO UPDATE SET
                        remote_id = EXCLUDED.remote_id,
                        listed_title = CASE
                            WHEN EXCLUDED.listed_title <> '' THEN EXCLUDED.listed_title
                            ELSE work_tracker_listings.listed_title
                        END,
                        url = COALESCE(EXCLUDED.url, work_tracker_listings.url),
                        updated_at_ms = EXCLUDED.updated_at_ms
                    "#,
                )
                .bind(work_id)
                .bind(&listing.tracker)
                .bind(&listing.remote_id)
                .bind(&listing.listed_title)
                .bind(listing.url.as_deref())
                .bind(now)
                .execute(&self.pool)
                .await;
            }
        }

        for raw_link in &enrichment.official_links {
            if let Some(link) = sanitize_official_link(raw_link) {
                let _ = sqlx::query(
                    r#"
                    INSERT INTO work_official_links (work_id, site, url, lang, updated_at_ms)
                    VALUES ($1, $2, $3, $4, $5)
                    ON CONFLICT (work_id, url)
                    DO UPDATE SET
                        site = EXCLUDED.site,
                        lang = COALESCE(EXCLUDED.lang, work_official_links.lang),
                        updated_at_ms = EXCLUDED.updated_at_ms
                    "#,
                )
                .bind(work_id)
                .bind(&link.site)
                .bind(&link.url)
                .bind(link.lang.as_deref())
                .bind(now)
                .execute(&self.pool)
                .await;
            }
        }

        self.get_work(work_id, viewer_sub).await
    }

    /// Merges the works that `identity` proves to be the same comic as `work_id`, and returns the
    /// ID that is left. A merge cannot be undone, so unless merging is turned on this only logs it.
    async fn merge_duplicates(
        &self,
        work_id: &str,
        identity: &AnilistIdentity,
    ) -> Result<String, sqlx::Error> {
        let mut tx = self.pool.begin().await?;
        let rows = sqlx::query(&format!(
            r#"
            SELECT {CANDIDATE_COLUMNS}, w.created_at_ms
            FROM canonical_works w
            WHERE w.work_id = $1 OR w.anilist_id = $2 OR w.mal_id = $3 OR w.normalized_title = ANY($4)
            ORDER BY w.work_id
            FOR UPDATE OF w
            "#
        ))
        .bind(work_id)
        .bind(identity.ids.anilist)
        .bind(identity.ids.mal)
        .bind(&identity.titles)
        .fetch_all(&mut *tx)
        .await?;
        if rows.len() < 2 {
            return Ok(work_id.to_string());
        }
        let mut works: Vec<(i64, WorkCandidate)> = rows
            .into_iter()
            .map(|row| Ok((row.try_get("created_at_ms")?, row_to_candidate(row)?)))
            .collect::<Result<_, sqlx::Error>>()?;
        works.sort_by_key(|(created_at_ms, _)| *created_at_ms);

        // A creator's own comic may share its title with a published one.
        let found: Vec<&str> = works.iter().map(|(_, w)| w.work_id.as_str()).collect();
        let originals: HashSet<String> =
            sqlx::query_scalar("SELECT work_id FROM creator_series WHERE work_id = ANY($1)")
                .bind(&found)
                .fetch_all(&mut *tx)
                .await?
                .into_iter()
                .collect();
        let works: Vec<WorkCandidate> = works
            .into_iter()
            .map(|(_, w)| w)
            .filter(|w| !originals.contains(&w.work_id))
            .collect();
        let titles: HashMap<String, String> = works
            .iter()
            .map(|w| (w.work_id.clone(), w.titles[0].clone()))
            .collect();

        let Some((kept, absorbed)) = identity.plan_merge(work_id, works) else {
            return Ok(work_id.to_string());
        };
        if !self.merges_duplicates {
            tracing::info!(
                kept = ?titles.get(&kept),
                absorbed = ?absorbed.iter().map(|id| titles.get(id)).collect::<Vec<_>>(),
                kept_id = %kept,
                absorbed_ids = ?absorbed,
                "Would merge duplicate works"
            );
            return Ok(work_id.to_string());
        }
        for from in &absorbed {
            merge_works(&mut tx, &kept, from, now_ms()).await?;
        }
        tx.commit().await?;
        tracing::info!(kept = %kept, absorbed = ?absorbed, "Merged duplicate works");
        Ok(if absorbed.iter().any(|id| id == work_id) {
            kept
        } else {
            work_id.to_string()
        })
    }

    pub async fn redirected_work_id(&self, work_id: &str) -> Result<Option<String>, sqlx::Error> {
        sqlx::query_scalar("SELECT work_id FROM work_redirects WHERE old_work_id = $1")
            .bind(work_id)
            .fetch_optional(&self.pool)
            .await
    }

    pub async fn record_tracker_and_source_signals(
        &self,
        work_id: &str,
        tracker_listings: &[TrackerListingRecord],
        source_signals: &[SourceAvailabilitySignal],
    ) -> Result<(), sqlx::Error> {
        let now = now_ms();
        let known_titles: Vec<String> = known_titles(&self.pool, work_id).await?;
        for raw_listing in tracker_listings.iter().take(8) {
            if let Some(listing) = sanitize_tracker_listing(raw_listing) {
                let _ = sqlx::query(
                    r#"
                    INSERT INTO work_tracker_listings (work_id, tracker, remote_id, listed_title, url, updated_at_ms)
                    VALUES ($1, $2, $3, $4, $5, $6)
                    ON CONFLICT (work_id, tracker)
                    DO UPDATE SET
                        listed_title = CASE
                            WHEN work_tracker_listings.listed_title = '' AND EXCLUDED.listed_title <> '' THEN EXCLUDED.listed_title
                            ELSE work_tracker_listings.listed_title
                        END,
                        url = COALESCE(work_tracker_listings.url, EXCLUDED.url),
                        updated_at_ms = EXCLUDED.updated_at_ms
                    "#,
                )
                .bind(work_id)
                .bind(&listing.tracker)
                .bind(&listing.remote_id)
                .bind(&listing.listed_title)
                .bind(listing.url.as_deref())
                .bind(now)
                .execute(&self.pool)
                .await;

                if !listing.listed_title.is_empty() {
                    let alias_in = WorkAliasRecord {
                        title: listing.listed_title.clone(),
                        kind: listing.tracker.clone(),
                    };
                    if let Some((norm, title, kind)) = sanitize_alias_record(&alias_in)
                        .filter(|(norm, ..)| title_fits(norm, &known_titles, false))
                    {
                        let _ = sqlx::query(
                            r#"
                            INSERT INTO work_aliases (work_id, normalized_alias, raw_title, source_kind)
                            VALUES ($1, $2, $3, $4)
                            ON CONFLICT (work_id, normalized_alias) DO NOTHING
                            "#,
                        )
                        .bind(work_id)
                        .bind(&norm)
                        .bind(&title)
                        .bind(&kind)
                        .execute(&self.pool)
                        .await;
                    }
                }
            }
        }

        for raw_sig in source_signals.iter().take(12) {
            if let Some((source_key, lang, latest_chapter)) = sanitize_source_signal(raw_sig) {
                let _ = sqlx::query(
                    r#"
                    INSERT INTO work_source_availability (work_id, source_key, lang, latest_chapter, report_count, updated_at_ms)
                    VALUES ($1, $2, $3, $4, 1, $5)
                    ON CONFLICT (work_id, source_key)
                    DO UPDATE SET
                        lang = CASE
                            WHEN EXCLUDED.lang <> 'unknown' THEN EXCLUDED.lang
                            ELSE work_source_availability.lang
                        END,
                        latest_chapter = CASE
                            WHEN work_source_availability.latest_chapter IS NULL THEN EXCLUDED.latest_chapter
                            WHEN EXCLUDED.latest_chapter IS NULL THEN work_source_availability.latest_chapter
                            ELSE GREATEST(work_source_availability.latest_chapter, EXCLUDED.latest_chapter)
                        END,
                        report_count = work_source_availability.report_count + 1,
                        updated_at_ms = EXCLUDED.updated_at_ms
                    "#,
                )
                .bind(work_id)
                .bind(&source_key)
                .bind(&lang)
                .bind(latest_chapter)
                .bind(now)
                .execute(&self.pool)
                .await;
            }
        }
        Ok(())
    }

    pub async fn catalog_check(
        &self,
        items: &[CatalogCheckItem],
        viewer_sub: Option<&str>,
    ) -> Result<Vec<CatalogCheckResult>, sqlx::Error> {
        if items.is_empty() {
            return Ok(Vec::new());
        }

        let queries: Vec<WorkQuery> = items.iter().map(WorkQuery::from_check).collect();

        let mut titles_set = HashSet::<String>::new();
        let mut mal_set = HashSet::<i64>::new();
        let mut anilist_set = HashSet::<i64>::new();
        let mut kitsu_set = HashSet::<i64>::new();
        let mut mangadex_set = HashSet::<String>::new();
        let mut mangaupdates_set = HashSet::<String>::new();

        for q in &queries {
            if !q.title.is_empty() {
                titles_set.insert(q.title.clone());
            }
            if let Some(v) = q.ids.mal {
                mal_set.insert(v);
            }
            if let Some(v) = q.ids.anilist {
                anilist_set.insert(v);
            }
            if let Some(v) = q.ids.kitsu {
                kitsu_set.insert(v);
            }
            if let Some(ref v) = q.ids.mangadex {
                mangadex_set.insert(v.clone());
            }
            if let Some(ref v) = q.ids.mangaupdates {
                mangaupdates_set.insert(v.clone());
            }
        }

        let titles_vec: Vec<String> = titles_set.into_iter().collect();
        let mal_vec: Vec<i64> = mal_set.into_iter().collect();
        let anilist_vec: Vec<i64> = anilist_set.into_iter().collect();
        let kitsu_vec: Vec<i64> = kitsu_set.into_iter().collect();
        let mangadex_vec: Vec<String> = mangadex_set.into_iter().collect();
        let mangaupdates_vec: Vec<String> = mangaupdates_set.into_iter().collect();

        struct IndexedCandidate {
            canonical_norm_title: String,
            created_at_ms: i64,
            candidate: WorkCandidate,
        }

        let candidate_rows = sqlx::query(&format!(
            r#"
            SELECT {CANDIDATE_COLUMNS}, w.created_at_ms
            FROM canonical_works w
            WHERE w.work_id IN (
                SELECT work_id FROM canonical_works WHERE normalized_title = ANY($1)
                UNION SELECT work_id FROM work_aliases WHERE normalized_alias = ANY($1)
                UNION SELECT work_id FROM canonical_works WHERE mal_id = ANY($2)
                UNION SELECT work_id FROM canonical_works WHERE anilist_id = ANY($3)
                UNION SELECT work_id FROM canonical_works WHERE kitsu_id = ANY($4)
                UNION SELECT work_id FROM canonical_works WHERE mangadex_id = ANY($5)
                UNION SELECT work_id FROM canonical_works WHERE mangaupdates_id = ANY($6)
            )
              AND NOT {unpublished}
            "#,
            unpublished = unpublished_original_sql!()
        ))
        .bind(&titles_vec)
        .bind(&mal_vec)
        .bind(&anilist_vec)
        .bind(&kitsu_vec)
        .bind(&mangadex_vec)
        .bind(&mangaupdates_vec)
        .fetch_all(&self.pool)
        .await?;

        let mut all_candidates = Vec::with_capacity(candidate_rows.len());
        let mut by_title = HashMap::<String, Vec<usize>>::new();
        let mut by_mal = HashMap::<i64, Vec<usize>>::new();
        let mut by_anilist = HashMap::<i64, Vec<usize>>::new();
        let mut by_kitsu = HashMap::<i64, Vec<usize>>::new();
        let mut by_mangadex = HashMap::<String, Vec<usize>>::new();
        let mut by_mangaupdates = HashMap::<String, Vec<usize>>::new();

        for row in candidate_rows {
            let canonical_norm_title: String = row.try_get("normalized_title")?;
            let created_at_ms: i64 = row.try_get("created_at_ms")?;
            let candidate = row_to_candidate(row)?;
            let idx = all_candidates.len();
            for t in &candidate.titles {
                by_title.entry(t.clone()).or_default().push(idx);
            }
            if let Some(v) = candidate.ids.mal {
                by_mal.entry(v).or_default().push(idx);
            }
            if let Some(v) = candidate.ids.anilist {
                by_anilist.entry(v).or_default().push(idx);
            }
            if let Some(v) = candidate.ids.kitsu {
                by_kitsu.entry(v).or_default().push(idx);
            }
            if let Some(ref v) = candidate.ids.mangadex {
                by_mangadex.entry(v.clone()).or_default().push(idx);
            }
            if let Some(ref v) = candidate.ids.mangaupdates {
                by_mangaupdates.entry(v.clone()).or_default().push(idx);
            }
            all_candidates.push(IndexedCandidate {
                canonical_norm_title,
                created_at_ms,
                candidate,
            });
        }

        let mut matched_work_ids: Vec<Option<String>> = Vec::with_capacity(items.len());
        let mut trgm_conn: Option<sqlx::pool::PoolConnection<sqlx::Postgres>> = None;

        for query in &queries {
            let mut seen = HashSet::<usize>::new();
            let mut idxs = Vec::<usize>::new();
            let mut collect = |slice: Option<&Vec<usize>>| {
                if let Some(list) = slice {
                    for &idx in list {
                        if seen.insert(idx) {
                            idxs.push(idx);
                        }
                    }
                }
            };
            if !query.title.is_empty() {
                collect(by_title.get(&query.title));
            }
            if let Some(v) = query.ids.mal {
                collect(by_mal.get(&v));
            }
            if let Some(v) = query.ids.anilist {
                collect(by_anilist.get(&v));
            }
            if let Some(v) = query.ids.kitsu {
                collect(by_kitsu.get(&v));
            }
            if let Some(ref v) = query.ids.mangadex {
                collect(by_mangadex.get(v));
            }
            if let Some(ref v) = query.ids.mangaupdates {
                collect(by_mangaupdates.get(v));
            }

            idxs.sort_by(|&a, &b| {
                let ca = &all_candidates[a];
                let cb = &all_candidates[b];
                let a_exact = ca.canonical_norm_title == query.title;
                let b_exact = cb.canonical_norm_title == query.title;
                b_exact
                    .cmp(&a_exact)
                    .then_with(|| ca.created_at_ms.cmp(&cb.created_at_ms))
                    .then_with(|| ca.candidate.work_id.cmp(&cb.candidate.work_id))
            });

            let item_candidates: Vec<WorkCandidate> = idxs
                .into_iter()
                .map(|i| all_candidates[i].candidate.clone())
                .collect();

            let found = if let Some(exact) = pick_match(query, &item_candidates) {
                Some(exact)
            } else if !query.title.is_empty() {
                let conn = match trgm_conn.as_mut() {
                    Some(c) => c,
                    None => trgm_conn.insert(self.pool.acquire().await?),
                };
                match_candidates(&mut *conn, query, &[], false).await?
            } else {
                None
            };
            matched_work_ids.push(found.map(|m| m.work_id));
        }

        drop(trgm_conn);

        let unique_work_ids: Vec<String> = matched_work_ids
            .iter()
            .flatten()
            .cloned()
            .collect::<HashSet<_>>()
            .into_iter()
            .collect();

        let mut summaries_by_id = HashMap::<String, WorkSummary>::new();
        let mut aliases_by_id = HashMap::<String, Vec<String>>::new();

        if !unique_work_ids.is_empty() {
            let summary_rows = sqlx::query(
                r#"
                SELECT
                    w.work_id,
                    w.canonical_title,
                    w.author,
                    w.synopsis,
                    w.status,
                    w.release_year,
                    w.cover_url,
                    w.canonical_tags,
                    w.mal_id,
                    w.anilist_id,
                    w.kitsu_id,
                    w.mangadex_id,
                    w.mangaupdates_id,
                    CASE
                        WHEN COALESCE(s.rating_count, 0) > 0
                            THEN ROUND((s.rating_sum::numeric / s.rating_count::numeric), 1)::float8
                        ELSE 0.0
                    END AS average_rating,
                    COALESCE(s.rating_count, 0)::bigint AS rating_count,
                    COALESCE(s.comment_count, 0)::bigint AS comment_count,
                    ur.stars AS user_rating,
                    COALESCE(s.chapter_count, 0)::bigint AS chapter_count,
                    s.latest_chapter AS latest_chapter
                FROM canonical_works w
                LEFT JOIN work_stats s ON s.work_id = w.work_id
                LEFT JOIN work_ratings ur ON ur.work_id = w.work_id AND ur.user_sub = $2
                WHERE w.work_id = ANY($1)
                "#,
            )
            .bind(&unique_work_ids)
            .bind(viewer_sub)
            .fetch_all(&self.pool)
            .await?;

            for row in summary_rows {
                let summary = row_to_summary(row);
                summaries_by_id.insert(summary.work_id.clone(), summary);
            }

            let alias_rows: Vec<(String, String)> = sqlx::query_as(
                r#"
                SELECT work_id, raw_title
                FROM (
                    SELECT work_id, raw_title, ROW_NUMBER() OVER (PARTITION BY work_id ORDER BY id ASC) AS rn
                    FROM work_aliases
                    WHERE work_id = ANY($1)
                ) ranked
                WHERE rn <= 16
                ORDER BY work_id, rn
                "#,
            )
            .bind(&unique_work_ids)
            .fetch_all(&self.pool)
            .await
            .unwrap_or_default();

            for (work_id, raw_title) in alias_rows {
                aliases_by_id.entry(work_id).or_default().push(raw_title);
            }
        }

        let mut results = Vec::with_capacity(items.len());
        for (item, maybe_work_id) in items.iter().zip(matched_work_ids) {
            if let Some(work_id) = maybe_work_id {
                if let Some(summary) = summaries_by_id.get(&work_id).cloned() {
                    let aliases = aliases_by_id.get(&work_id).cloned().unwrap_or_default();
                    let needs_metadata = summary.synopsis.is_none()
                        || summary.author.is_none()
                        || summary.cover_url.is_none();
                    let needs_chapters = crate::store::compute_needs_chapters(
                        item.local_max_chapter,
                        item.local_chapter_count,
                        summary.latest_chapter,
                        summary.chapter_count,
                    );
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
                    continue;
                }
            }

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
        Ok(results)
    }

    pub async fn get_work_details(
        &self,
        work_id: &str,
    ) -> Result<Option<WorkMetadataDetailsResponse>, sqlx::Error> {
        let exists: bool =
            sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM canonical_works WHERE work_id = $1)")
                .bind(work_id)
                .fetch_one(&self.pool)
                .await?;
        if !exists {
            return Ok(None);
        }

        let alias_rows: Vec<(String, String)> = sqlx::query_as(
            "SELECT raw_title, source_kind FROM work_aliases WHERE work_id = $1 ORDER BY id ASC LIMIT 32",
        )
        .bind(work_id)
        .fetch_all(&self.pool)
        .await?;
        let aliases = alias_rows
            .into_iter()
            .map(|(title, kind)| WorkAliasRecord { title, kind })
            .collect();

        let tracker_rows: Vec<(String, String, String, Option<String>)> = sqlx::query_as(
            "SELECT tracker, remote_id, listed_title, url FROM work_tracker_listings WHERE work_id = $1 ORDER BY tracker ASC",
        )
        .bind(work_id)
        .fetch_all(&self.pool)
        .await?;
        let tracker_listings = tracker_rows
            .into_iter()
            .map(
                |(tracker, remote_id, listed_title, url)| TrackerListingRecord {
                    tracker,
                    remote_id,
                    listed_title,
                    url,
                },
            )
            .collect();

        let link_rows: Vec<(String, String, Option<String>)> = sqlx::query_as(
            "SELECT site, url, lang FROM work_official_links WHERE work_id = $1 ORDER BY site ASC LIMIT 24",
        )
        .bind(work_id)
        .fetch_all(&self.pool)
        .await?;
        let official_links = link_rows
            .into_iter()
            .map(|(site, url, lang)| OfficialLinkRecord { site, url, lang })
            .collect();

        let source_rows: Vec<(String, String, Option<f64>, i64, i64)> = sqlx::query_as(
            r#"
            SELECT source_key, lang, latest_chapter, report_count, updated_at_ms
            FROM work_source_availability
            WHERE work_id = $1
            ORDER BY report_count DESC, latest_chapter DESC NULLS LAST
            LIMIT 32
            "#,
        )
        .bind(work_id)
        .fetch_all(&self.pool)
        .await?;
        let source_availability = source_rows
            .into_iter()
            .map(
                |(source_key, lang, latest_chapter, report_count, updated_at_ms)| {
                    SourceAvailabilityRecord {
                        source_key,
                        lang,
                        latest_chapter,
                        report_count: report_count.max(0) as usize,
                        updated_at_ms,
                    }
                },
            )
            .collect();

        let score_rows: Vec<(i16, i64)> = sqlx::query_as(
            "SELECT stars, COUNT(*)::bigint FROM work_ratings WHERE work_id = $1 GROUP BY stars",
        )
        .bind(work_id)
        .fetch_all(&self.pool)
        .await?;
        let mut score_distribution = [0usize; 5];
        for (stars, cnt) in score_rows {
            if (1..=5).contains(&stars) {
                score_distribution[(stars - 1) as usize] = cnt.max(0) as usize;
            }
        }

        let similar_rows = sqlx::query(
            &format!(
                r#"
            WITH target_tags AS (
                SELECT DISTINCT replace(replace(lower(trim(t)), '-', ' '), '_', ' ') AS tag
                FROM canonical_works cw, unnest(cw.canonical_tags) AS t
                WHERE cw.work_id = $1 AND trim(t) <> ''
            )
            SELECT
                w.work_id,
                w.canonical_title,
                w.author,
                w.synopsis,
                w.status,
                w.release_year,
                w.cover_url,
                w.canonical_tags,
                w.mal_id,
                w.anilist_id,
                w.kitsu_id,
                w.mangadex_id,
                w.mangaupdates_id,
                COALESCE(ROUND(AVG(r.stars)::numeric, 1)::float8, 0.0) AS average_rating,
                COUNT(DISTINCT r.user_sub)::bigint AS rating_count,
                (SELECT COUNT(*)::bigint FROM work_comments c WHERE c.work_id = w.work_id AND c.deleted_at_ms IS NULL AND c.hidden_at_ms IS NULL) AS comment_count,
                NULL::SMALLINT AS user_rating,
                (SELECT COUNT(*)::bigint FROM work_chapters wc WHERE wc.work_id = w.work_id) AS chapter_count,
                (SELECT MAX(wc.chapter_number) FROM work_chapters wc WHERE wc.work_id = w.work_id) AS latest_chapter,
                (
                    SELECT COUNT(*)::bigint
                    FROM unnest(w.canonical_tags) AS wt
                    WHERE replace(replace(lower(trim(wt)), '-', ' '), '_', ' ') IN (SELECT tag FROM target_tags)
                ) AS tag_overlap
            FROM canonical_works w
            LEFT JOIN work_ratings r ON r.work_id = w.work_id
            WHERE w.work_id <> $1
              AND NOT {unpublished}
              AND EXISTS (
                  SELECT 1
                  FROM unnest(w.canonical_tags) AS wt
                  WHERE replace(replace(lower(trim(wt)), '-', ' '), '_', ' ') IN (SELECT tag FROM target_tags)
              )
            GROUP BY w.work_id, w.canonical_title, w.author, w.synopsis, w.status, w.release_year, w.cover_url, w.canonical_tags, w.mal_id, w.anilist_id, w.kitsu_id, w.mangadex_id, w.mangaupdates_id
            ORDER BY tag_overlap DESC, average_rating DESC, rating_count DESC, w.work_id ASC
            LIMIT 6
                "#,
                unpublished = unpublished_original_sql!()
            ),
        )
        .bind(work_id)
        .fetch_all(&self.pool)
        .await?;
        let similar_works: Vec<WorkSummary> =
            similar_rows.into_iter().map(row_to_summary).collect();

        Ok(Some(WorkMetadataDetailsResponse {
            work_id: work_id.to_string(),
            aliases,
            tracker_listings,
            official_links,
            source_availability,
            score_distribution,
            similar_works,
        }))
    }

    pub async fn list_works_needing_cover_mirror(
        &self,
        limit: usize,
    ) -> Result<Vec<(String, String, Option<String>)>, sqlx::Error> {
        let rows: Vec<(String, String, Option<String>)> = sqlx::query_as(&format!(
            r#"
            SELECT w.work_id, w.canonical_title, w.cover_url
            FROM canonical_works w
            WHERE NOT {unpublished} AND (
               w.cover_url IS NULL
               OR (
                   w.cover_url NOT LIKE '/v1/media/covers/%'
                   AND w.cover_url NOT LIKE '/v1/creators/media/%'
                   AND w.cover_url NOT LIKE '/assets/%'
               )
               OR NOT EXISTS (
                   SELECT 1 FROM work_tracker_listings tl WHERE tl.work_id = w.work_id
               )
            )
            ORDER BY COALESCE(w.anilist_popularity, 0) DESC, w.updated_at_ms DESC, w.work_id ASC
            LIMIT $1
            "#,
            unpublished = unpublished_original_sql!()
        ))
        .bind(limit.clamp(1, 200) as i64)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows)
    }

    pub async fn set_mirrored_cover_url(
        &self,
        work_id: &str,
        cover_url: &str,
    ) -> Result<bool, sqlx::Error> {
        if !is_self_hosted_cover_url(cover_url) {
            return Ok(false);
        }
        let res = sqlx::query(
            "UPDATE canonical_works SET cover_url = $2, updated_at_ms = $3 WHERE work_id = $1",
        )
        .bind(work_id)
        .bind(cover_url)
        .bind(now_ms())
        .execute(&self.pool)
        .await?;
        Ok(res.rows_affected() > 0)
    }

    pub async fn admin_overview(
        &self,
        sort: AdminChapterSort,
        limit: usize,
        offset: usize,
    ) -> Result<AdminOverviewResponse, sqlx::Error> {
        let count = |n: i64| n.max(0) as usize;

        let totals = sqlx::query(
            r#"
            SELECT
                COUNT(*) FILTER (WHERE deleted_at_ms IS NULL AND hidden_at_ms IS NULL) AS visible,
                COUNT(*) FILTER (WHERE deleted_at_ms IS NULL AND hidden_at_ms IS NOT NULL) AS hidden,
                COUNT(*) FILTER (WHERE deleted_at_ms IS NOT NULL) AS deleted,
                COUNT(DISTINCT user_sub) FILTER (WHERE deleted_at_ms IS NULL) AS commenters,
                COUNT(DISTINCT work_id) FILTER (WHERE deleted_at_ms IS NULL) AS works,
                COUNT(DISTINCT (work_id, ROUND(chapter_number::numeric, 3)))
                    FILTER (WHERE deleted_at_ms IS NULL AND chapter_number IS NOT NULL) AS chapters
            FROM work_comments
            "#,
        )
        .fetch_one(&self.pool)
        .await?;

        let reported: i64 = sqlx::query_scalar(
            r#"
            SELECT COUNT(DISTINCT r.comment_id)
            FROM comment_reports r
            JOIN work_comments c ON c.id = r.comment_id
            WHERE c.deleted_at_ms IS NULL
            "#,
        )
        .fetch_one(&self.pool)
        .await?;

        let active_accounts: i64 = sqlx::query_scalar(
            r#"
            SELECT COUNT(*) FROM (
                SELECT user_sub FROM work_comments
                UNION SELECT user_sub FROM comment_votes
                UNION SELECT user_sub FROM work_ratings
                UNION SELECT user_sub FROM user_reading_list
                UNION SELECT owner_sub FROM user_lists
                UNION SELECT user_sub FROM user_list_follows
            ) accounts
            "#,
        )
        .fetch_one(&self.pool)
        .await?;

        let rows = sqlx::query(
            r#"
            SELECT
                c.work_id,
                w.canonical_title,
                ROUND(c.chapter_number::numeric, 3)::float8 AS chapter,
                COUNT(*) FILTER (WHERE c.hidden_at_ms IS NULL) AS visible,
                COUNT(*) FILTER (WHERE c.hidden_at_ms IS NOT NULL) AS hidden,
                MAX(c.created_at_ms) AS last_comment_at_ms
            FROM work_comments c
            JOIN canonical_works w ON w.work_id = c.work_id
            WHERE c.chapter_number IS NOT NULL AND c.deleted_at_ms IS NULL
            GROUP BY c.work_id, w.canonical_title, ROUND(c.chapter_number::numeric, 3)
            ORDER BY
                CASE WHEN $1::bool THEN COUNT(*) FILTER (WHERE c.hidden_at_ms IS NULL) END DESC,
                last_comment_at_ms DESC,
                c.work_id,
                chapter
            LIMIT $2 OFFSET $3
            "#,
        )
        .bind(sort == AdminChapterSort::Most)
        .bind(limit as i64)
        .bind(offset as i64)
        .fetch_all(&self.pool)
        .await?;

        Ok(AdminOverviewResponse {
            visible_comments: count(totals.get("visible")),
            hidden_comments: count(totals.get("hidden")),
            deleted_comments: count(totals.get("deleted")),
            reported_comments: count(reported),
            commenters: count(totals.get("commenters")),
            active_accounts: count(active_accounts),
            commented_works: count(totals.get("works")),
            commented_chapters: count(totals.get("chapters")),
            chapters: rows
                .into_iter()
                .map(|r| AdminChapterRow {
                    work_id: r.get("work_id"),
                    title: r.get("canonical_title"),
                    chapter_number: r.get("chapter"),
                    comment_count: count(r.get("visible")),
                    hidden_count: count(r.get("hidden")),
                    last_comment_at_ms: r.get("last_comment_at_ms"),
                })
                .collect(),
        })
    }

    pub async fn stats(&self) -> Result<CatalogStatsResponse, sqlx::Error> {
        let work_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM canonical_works")
            .fetch_one(&self.pool)
            .await?;
        let rating_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM work_ratings")
            .fetch_one(&self.pool)
            .await?;
        let comment_count: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM work_comments WHERE deleted_at_ms IS NULL AND hidden_at_ms IS NULL",
        )
        .fetch_one(&self.pool)
        .await?;
        let mirrored_cover_count: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM canonical_works WHERE cover_url LIKE '/v1/media/covers/%'",
        )
        .fetch_one(&self.pool)
        .await
        .unwrap_or(0);
        let enriched_work_count: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM canonical_works WHERE anilist_id IS NOT NULL OR mal_id IS NOT NULL",
        )
        .fetch_one(&self.pool)
        .await
        .unwrap_or(0);
        let alias_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM work_aliases")
            .fetch_one(&self.pool)
            .await
            .unwrap_or(0);
        let source_signal_count: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM work_source_availability")
                .fetch_one(&self.pool)
                .await
                .unwrap_or(0);
        Ok(CatalogStatsResponse {
            work_count: work_count.max(0) as usize,
            rating_count: rating_count.max(0) as usize,
            comment_count: comment_count.max(0) as usize,
            storage_backend: "postgres".to_string(),
            mirrored_cover_count: mirrored_cover_count.max(0) as usize,
            enriched_work_count: enriched_work_count.max(0) as usize,
            alias_count: alias_count.max(0) as usize,
            source_signal_count: source_signal_count.max(0) as usize,
        })
    }

    pub fn pool_stats(&self) -> (u32, usize) {
        (self.pool.size(), self.pool.num_idle())
    }

    /// Whether `work_id` is an unpublished creator's comic that `viewer_sub` did not make.
    pub async fn is_hidden_from(
        &self,
        work_id: &str,
        viewer_sub: Option<&str>,
    ) -> Result<bool, sqlx::Error> {
        let hidden: Option<bool> = sqlx::query_scalar(&format!(
            "SELECT {} AND NOT {OWN_SERIES_SQL} FROM canonical_works w WHERE w.work_id = $1",
            unpublished_original_sql!()
        ))
        .bind(work_id)
        .bind(viewer_sub)
        .fetch_optional(&self.pool)
        .await?;
        Ok(hidden.unwrap_or(false))
    }

    pub async fn is_kept_from_search(&self, work_id: &str) -> Result<bool, sqlx::Error> {
        let kept: Option<bool> = sqlx::query_scalar(concat!(
            "SELECT ",
            kept_from_search_sql!(),
            " FROM canonical_works w WHERE w.work_id = $2"
        ))
        .bind(PRIVATE_INDEX_TAGS)
        .bind(work_id)
        .fetch_optional(&self.pool)
        .await?;
        Ok(kept.unwrap_or(false))
    }

    pub async fn sitemap_index_page(
        &self,
        page: usize,
        page_size: usize,
    ) -> Result<SitemapIndexResponse, sqlx::Error> {
        let clamped_page = page.max(1);
        let clamped_size = page_size.clamp(1, 25_000);
        let offset = clamped_page.saturating_sub(1).saturating_mul(clamped_size) as i64;

        let total_works_i64: i64 = sqlx::query_scalar(concat!(
            "SELECT COUNT(*) FROM canonical_works w WHERE NOT ",
            kept_from_search_sql!()
        ))
        .bind(PRIVATE_INDEX_TAGS)
        .fetch_one(&self.pool)
        .await?;
        let total_works = total_works_i64.max(0) as usize;
        let total_pages = total_works.div_ceil(clamped_size).max(1);

        let work_rows = sqlx::query(concat!(
            "SELECT w.work_id, w.updated_at_ms FROM canonical_works w WHERE NOT ",
            kept_from_search_sql!(),
            " ORDER BY w.updated_at_ms DESC, w.work_id ASC LIMIT $2 OFFSET $3"
        ))
        .bind(PRIVATE_INDEX_TAGS)
        .bind(clamped_size as i64)
        .bind(offset)
        .fetch_all(&self.pool)
        .await?;
        let works = work_rows
            .into_iter()
            .map(|r| SitemapWorkEntry {
                work_id: r.get("work_id"),
                updated_at_ms: r.get("updated_at_ms"),
            })
            .collect();

        // Lists and creator series are only attached to page 1 so partitioned sitemaps don't duplicate them.
        let (lists, creator_series) = if clamped_page == 1 {
            let list_rows = sqlx::query(
                r#"
                SELECT slug, updated_at_ms
                FROM user_lists
                WHERE visibility = 'public' AND is_nsfw = FALSE
                ORDER BY updated_at_ms DESC, slug ASC
                LIMIT 10000
                "#,
            )
            .fetch_all(&self.pool)
            .await?;
            let lists = list_rows
                .into_iter()
                .map(|r| SitemapSlugEntry {
                    slug: r.get("slug"),
                    updated_at_ms: r.get("updated_at_ms"),
                })
                .collect();

            let series_rows = sqlx::query(
                r#"
                SELECT slug, updated_at_ms
                FROM creator_series
                WHERE visibility = 'published' AND is_nsfw = FALSE
                ORDER BY updated_at_ms DESC, slug ASC
                LIMIT 10000
                "#,
            )
            .fetch_all(&self.pool)
            .await?;
            let creator_series = series_rows
                .into_iter()
                .map(|r| SitemapSlugEntry {
                    slug: r.get("slug"),
                    updated_at_ms: r.get("updated_at_ms"),
                })
                .collect();

            (lists, creator_series)
        } else {
            (Vec::new(), Vec::new())
        };

        Ok(SitemapIndexResponse {
            works,
            lists,
            creator_series,
            page: clamped_page,
            page_size: clamped_size,
            total_works,
            total_pages,
        })
    }

    pub async fn list_user_library(
        &self,
        user_sub: &str,
        status_filter: Option<&str>,
    ) -> Result<Vec<UserLibraryEntry>, sqlx::Error> {
        let norm_status = sanitize_reading_status(status_filter);
        let rows = sqlx::query(
            r#"
            SELECT
                w.work_id,
                w.canonical_title,
                w.author,
                w.synopsis,
                w.status,
                w.release_year,
                w.cover_url,
                w.canonical_tags,
                w.mal_id,
                w.anilist_id,
                w.kitsu_id,
                w.mangadex_id,
                w.mangaupdates_id,
                COALESCE(ROUND(AVG(r.stars)::numeric, 1)::float8, 0.0) AS average_rating,
                COUNT(DISTINCT r.user_sub)::bigint AS rating_count,
                (SELECT COUNT(*)::bigint FROM work_comments c WHERE c.work_id = w.work_id AND c.deleted_at_ms IS NULL AND c.hidden_at_ms IS NULL) AS comment_count,
                MAX(CASE WHEN r.user_sub = $1 THEN r.stars ELSE NULL END)::SMALLINT AS user_rating,
                (SELECT COUNT(*)::bigint FROM work_chapters wc WHERE wc.work_id = w.work_id) AS chapter_count,
                (SELECT MAX(wc.chapter_number) FROM work_chapters wc WHERE wc.work_id = w.work_id) AS latest_chapter,
                rl.status AS list_status,
                rl.progress_chapter AS list_progress_chapter,
                rl.is_favorite AS list_is_favorite,
                rl.updated_at_ms AS list_updated_at_ms
            FROM user_reading_list rl
            INNER JOIN canonical_works w ON w.work_id = rl.work_id
            LEFT JOIN work_ratings r ON r.work_id = w.work_id
            WHERE rl.user_sub = $1
              AND ($2::TEXT IS NULL OR rl.status = $2)
            GROUP BY
                w.work_id, w.canonical_title, w.author, w.synopsis, w.status, w.release_year,
                w.cover_url, w.canonical_tags, w.mal_id, w.anilist_id, w.kitsu_id, w.mangadex_id,
                w.mangaupdates_id, rl.status, rl.progress_chapter, rl.is_favorite, rl.updated_at_ms
            ORDER BY list_updated_at_ms DESC, w.canonical_title ASC
            LIMIT 500
            "#,
        )
        .bind(user_sub)
        .bind(norm_status.as_deref())
        .fetch_all(&self.pool)
        .await?;

        Ok(rows
            .into_iter()
            .map(|row| {
                let status: String = row.get("list_status");
                let progress_chapter: Option<f64> = row.get("list_progress_chapter");
                let is_favorite: bool = row.get("list_is_favorite");
                let updated_at_ms: i64 = row.get("list_updated_at_ms");
                let work = row_to_summary(row);
                UserLibraryEntry {
                    work,
                    status,
                    progress_chapter,
                    is_favorite,
                    updated_at_ms,
                }
            })
            .collect())
    }

    pub async fn upsert_user_library(
        &self,
        user_sub: &str,
        work_id: &str,
        req: UpsertUserLibraryRequest,
    ) -> Result<Option<UserLibraryEntry>, sqlx::Error> {
        let Some(work) = self.get_work(work_id, Some(user_sub)).await? else {
            return Ok(None);
        };

        let existing: Option<(String, Option<f64>, bool)> = sqlx::query_as(
            "SELECT status, progress_chapter, is_favorite FROM user_reading_list WHERE user_sub = $1 AND work_id = $2",
        )
        .bind(user_sub)
        .bind(work_id)
        .fetch_optional(&self.pool)
        .await?;

        // Readers keep a comic they saved before it was unpublished.
        if existing.is_none() && self.is_hidden_from(work_id, Some(user_sub)).await? {
            return Ok(None);
        }

        let status = sanitize_reading_status(req.status.as_deref())
            .or_else(|| existing.as_ref().map(|e| e.0.clone()))
            .unwrap_or_else(|| "plan_to_read".to_string());
        let progress_chapter = match req.progress_chapter {
            Some(ch) => sanitize_chapter_number(ch),
            None => existing.as_ref().and_then(|e| e.1),
        };
        let is_favorite = req
            .is_favorite
            .unwrap_or_else(|| existing.as_ref().is_some_and(|e| e.2));
        let now = now_ms();

        sqlx::query(
            r#"
            INSERT INTO user_reading_list (user_sub, work_id, status, progress_chapter, is_favorite, updated_at_ms)
            VALUES ($1, $2, $3, $4, $5, $6)
            ON CONFLICT (user_sub, work_id) DO UPDATE SET
                status = EXCLUDED.status,
                progress_chapter = EXCLUDED.progress_chapter,
                is_favorite = EXCLUDED.is_favorite,
                updated_at_ms = EXCLUDED.updated_at_ms
            "#,
        )
        .bind(user_sub)
        .bind(work_id)
        .bind(&status)
        .bind(progress_chapter)
        .bind(is_favorite)
        .bind(now)
        .execute(&self.pool)
        .await?;

        Ok(Some(UserLibraryEntry {
            work,
            status,
            progress_chapter,
            is_favorite,
            updated_at_ms: now,
        }))
    }

    pub async fn delete_user_library(
        &self,
        user_sub: &str,
        work_id: &str,
    ) -> Result<bool, sqlx::Error> {
        let res = sqlx::query("DELETE FROM user_reading_list WHERE user_sub = $1 AND work_id = $2")
            .bind(user_sub)
            .bind(work_id)
            .execute(&self.pool)
            .await?;
        Ok(res.rows_affected() > 0)
    }

    async fn fetch_list_summary_by_id(
        &self,
        list_id: &str,
        viewer_sub: Option<&str>,
    ) -> Result<Option<UserListSummary>, sqlx::Error> {
        let row = sqlx::query(
            &format!(
                r#"
            SELECT
                l.list_id,
                l.slug,
                l.owner_sub,
                l.owner_handle,
                l.title,
                l.description,
                l.visibility,
                l.is_nsfw,
                l.source_category_key,
                l.created_at_ms,
                l.updated_at_ms,
                (SELECT COUNT(*)::bigint FROM user_list_items li WHERE li.list_id = l.list_id) AS item_count,
                (SELECT COUNT(*)::bigint FROM user_list_follows lf WHERE lf.list_id = l.list_id) AS follower_count,
                COALESCE(
                    ARRAY(
                        SELECT w.cover_url
                        FROM user_list_items li
                        INNER JOIN canonical_works w ON w.work_id = li.work_id
                        WHERE li.list_id = l.list_id
                          AND w.cover_url IS NOT NULL
                          AND trim(w.cover_url) <> ''
                          AND NOT {unpublished}
                        ORDER BY li.position ASC, li.added_at_ms ASC
                        LIMIT 4
                    ),
                    ARRAY[]::TEXT[]
                ) AS preview_covers,
                CASE WHEN $2::TEXT IS NOT NULL AND EXISTS (
                    SELECT 1 FROM user_list_follows lf WHERE lf.list_id = l.list_id AND lf.user_sub = $2
                ) THEN TRUE ELSE FALSE END AS is_following
            FROM user_lists l
            WHERE l.list_id = $1
                "#,
                unpublished = unpublished_original_sql!()
            ),
        )
        .bind(list_id)
        .bind(viewer_sub)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.map(|r| row_to_list_summary(r, viewer_sub)))
    }

    async fn fetch_list_items(
        &self,
        list_id: &str,
        viewer_sub: Option<&str>,
    ) -> Result<Vec<UserListItemRecord>, sqlx::Error> {
        let rows = sqlx::query(
            &format!(
                r#"
            SELECT
                w.work_id,
                w.canonical_title,
                w.author,
                w.synopsis,
                w.status,
                w.release_year,
                w.cover_url,
                w.canonical_tags,
                w.mal_id,
                w.anilist_id,
                w.kitsu_id,
                w.mangadex_id,
                w.mangaupdates_id,
                COALESCE(ROUND(AVG(r.stars)::numeric, 1)::float8, 0.0) AS average_rating,
                COUNT(DISTINCT r.user_sub)::bigint AS rating_count,
                (SELECT COUNT(*)::bigint FROM work_comments c WHERE c.work_id = w.work_id AND c.deleted_at_ms IS NULL AND c.hidden_at_ms IS NULL) AS comment_count,
                MAX(CASE WHEN $2::TEXT IS NOT NULL AND r.user_sub = $2 THEN r.stars ELSE NULL END)::SMALLINT AS user_rating,
                (SELECT COUNT(*)::bigint FROM work_chapters wc WHERE wc.work_id = w.work_id) AS chapter_count,
                (SELECT MAX(wc.chapter_number) FROM work_chapters wc WHERE wc.work_id = w.work_id) AS latest_chapter,
                li.position AS item_position,
                li.note AS item_note,
                li.added_at_ms AS item_added_at_ms
            FROM user_list_items li
            INNER JOIN canonical_works w ON w.work_id = li.work_id
            LEFT JOIN work_ratings r ON r.work_id = w.work_id
            WHERE li.list_id = $1
              AND (NOT {unpublished} OR {OWN_SERIES_SQL})
            GROUP BY
                w.work_id, w.canonical_title, w.author, w.synopsis, w.status, w.release_year,
                w.cover_url, w.canonical_tags, w.mal_id, w.anilist_id, w.kitsu_id, w.mangadex_id,
                w.mangaupdates_id, li.position, li.note, li.added_at_ms
            ORDER BY li.position ASC, li.added_at_ms ASC
            LIMIT 500
                "#,
                unpublished = unpublished_original_sql!()
            ),
        )
        .bind(list_id)
        .bind(viewer_sub)
        .fetch_all(&self.pool)
        .await?;

        Ok(rows
            .into_iter()
            .map(|row| {
                let position: i32 = row.get("item_position");
                let note: String = row.get("item_note");
                let added_at_ms: i64 = row.get("item_added_at_ms");
                let work = row_to_summary(row);
                UserListItemRecord {
                    work,
                    position,
                    note,
                    added_at_ms,
                }
            })
            .collect())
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
        let q_pattern = query
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
            .map(|s| format!("%{}%", s.to_ascii_lowercase()));

        let total: i64 = sqlx::query_scalar(
            r#"
            SELECT COUNT(*)::bigint
            FROM user_lists l
            WHERE l.visibility = 'public'
              AND ($1::BOOL = TRUE OR l.is_nsfw = FALSE)
              AND (
                  $2::TEXT IS NULL
                  OR lower(l.title) LIKE $2
                  OR lower(l.description) LIKE $2
                  OR lower(l.owner_handle) LIKE $2
              )
            "#,
        )
        .bind(include_nsfw)
        .bind(q_pattern.as_deref())
        .fetch_one(&self.pool)
        .await?;

        let order_clause = match sort {
            "recent" => "l.updated_at_ms DESC, follower_count DESC",
            _ => "follower_count DESC, item_count DESC, l.updated_at_ms DESC",
        };
        let sql = format!(
            r#"
            SELECT
                l.list_id,
                l.slug,
                l.owner_sub,
                l.owner_handle,
                l.title,
                l.description,
                l.visibility,
                l.is_nsfw,
                l.source_category_key,
                l.created_at_ms,
                l.updated_at_ms,
                (SELECT COUNT(*)::bigint FROM user_list_items li WHERE li.list_id = l.list_id) AS item_count,
                (SELECT COUNT(*)::bigint FROM user_list_follows lf WHERE lf.list_id = l.list_id) AS follower_count,
                COALESCE(
                    ARRAY(
                        SELECT w.cover_url
                        FROM user_list_items li
                        INNER JOIN canonical_works w ON w.work_id = li.work_id
                        WHERE li.list_id = l.list_id
                          AND w.cover_url IS NOT NULL
                          AND trim(w.cover_url) <> ''
                          AND NOT {unpublished}
                        ORDER BY li.position ASC, li.added_at_ms ASC
                        LIMIT 4
                    ),
                    ARRAY[]::TEXT[]
                ) AS preview_covers,
                CASE WHEN $3::TEXT IS NOT NULL AND EXISTS (
                    SELECT 1 FROM user_list_follows lf WHERE lf.list_id = l.list_id AND lf.user_sub = $3
                ) THEN TRUE ELSE FALSE END AS is_following
            FROM user_lists l
            WHERE l.visibility = 'public'
              AND ($1::BOOL = TRUE OR l.is_nsfw = FALSE)
              AND (
                  $2::TEXT IS NULL
                  OR lower(l.title) LIKE $2
                  OR lower(l.description) LIKE $2
                  OR lower(l.owner_handle) LIKE $2
              )
            ORDER BY {order_clause}
            LIMIT $4 OFFSET $5
            "#,
            unpublished = unpublished_original_sql!()
        );

        let rows = sqlx::query(&sql)
            .bind(include_nsfw)
            .bind(q_pattern.as_deref())
            .bind(viewer_sub)
            .bind(limit.clamp(1, 100) as i64)
            .bind(offset as i64)
            .fetch_all(&self.pool)
            .await?;

        Ok(PublicListsResponse {
            lists: rows
                .into_iter()
                .map(|r| row_to_list_summary(r, viewer_sub))
                .collect(),
            total: total.max(0) as usize,
        })
    }

    pub async fn get_user_list(
        &self,
        id_or_slug: &str,
        viewer_sub: Option<&str>,
    ) -> Result<Option<UserListDetailResponse>, sqlx::Error> {
        let meta: Option<(String, String, String)> = sqlx::query_as(
            "SELECT list_id, owner_sub, visibility FROM user_lists WHERE list_id = $1 OR slug = $1 LIMIT 1",
        )
        .bind(id_or_slug)
        .fetch_optional(&self.pool)
        .await?;

        let Some((list_id, owner_sub, visibility)) = meta else {
            return Ok(None);
        };
        if visibility == "private" && viewer_sub != Some(owner_sub.as_str()) {
            return Ok(None);
        }

        let Some(summary) = self.fetch_list_summary_by_id(&list_id, viewer_sub).await? else {
            return Ok(None);
        };
        let items = self.fetch_list_items(&list_id, viewer_sub).await?;
        Ok(Some(UserListDetailResponse {
            list: summary,
            items,
        }))
    }

    pub async fn list_my_lists(&self, user_sub: &str) -> Result<MyListsResponse, sqlx::Error> {
        let owned_rows = sqlx::query(
            &format!(
                r#"
            SELECT
                l.list_id,
                l.slug,
                l.owner_sub,
                l.owner_handle,
                l.title,
                l.description,
                l.visibility,
                l.is_nsfw,
                l.source_category_key,
                l.created_at_ms,
                l.updated_at_ms,
                (SELECT COUNT(*)::bigint FROM user_list_items li WHERE li.list_id = l.list_id) AS item_count,
                (SELECT COUNT(*)::bigint FROM user_list_follows lf WHERE lf.list_id = l.list_id) AS follower_count,
                COALESCE(
                    ARRAY(
                        SELECT w.cover_url
                        FROM user_list_items li
                        INNER JOIN canonical_works w ON w.work_id = li.work_id
                        WHERE li.list_id = l.list_id
                          AND w.cover_url IS NOT NULL
                          AND trim(w.cover_url) <> ''
                          AND NOT {unpublished}
                        ORDER BY li.position ASC, li.added_at_ms ASC
                        LIMIT 4
                    ),
                    ARRAY[]::TEXT[]
                ) AS preview_covers,
                FALSE AS is_following
            FROM user_lists l
            WHERE l.owner_sub = $1
            ORDER BY l.updated_at_ms DESC
            LIMIT 200
                "#,
                unpublished = unpublished_original_sql!()
            ),
        )
        .bind(user_sub)
        .fetch_all(&self.pool)
        .await?;

        let following_rows = sqlx::query(
            &format!(
                r#"
            SELECT
                l.list_id,
                l.slug,
                l.owner_sub,
                l.owner_handle,
                l.title,
                l.description,
                l.visibility,
                l.is_nsfw,
                l.source_category_key,
                l.created_at_ms,
                l.updated_at_ms,
                (SELECT COUNT(*)::bigint FROM user_list_items li WHERE li.list_id = l.list_id) AS item_count,
                (SELECT COUNT(*)::bigint FROM user_list_follows lf WHERE lf.list_id = l.list_id) AS follower_count,
                COALESCE(
                    ARRAY(
                        SELECT w.cover_url
                        FROM user_list_items li
                        INNER JOIN canonical_works w ON w.work_id = li.work_id
                        WHERE li.list_id = l.list_id
                          AND w.cover_url IS NOT NULL
                          AND trim(w.cover_url) <> ''
                          AND NOT {unpublished}
                        ORDER BY li.position ASC, li.added_at_ms ASC
                        LIMIT 4
                    ),
                    ARRAY[]::TEXT[]
                ) AS preview_covers,
                TRUE AS is_following
            FROM user_list_follows lf
            INNER JOIN user_lists l ON l.list_id = lf.list_id
            WHERE lf.user_sub = $1
              AND l.owner_sub <> $1
              AND l.visibility <> 'private'
            ORDER BY l.updated_at_ms DESC
            LIMIT 200
                "#,
                unpublished = unpublished_original_sql!()
            ),
        )
        .bind(user_sub)
        .fetch_all(&self.pool)
        .await?;

        Ok(MyListsResponse {
            owned: owned_rows
                .into_iter()
                .map(|r| row_to_list_summary(r, Some(user_sub)))
                .collect(),
            following: following_rows
                .into_iter()
                .map(|r| row_to_list_summary(r, Some(user_sub)))
                .collect(),
        })
    }

    pub async fn create_user_list(
        &self,
        owner_sub: &str,
        owner_handle: &str,
        req: CreateUserListRequest,
    ) -> Result<Option<UserListSummary>, sqlx::Error> {
        let Some(title) = sanitize_list_title(&req.title) else {
            return Ok(None);
        };
        let description = sanitize_list_description(req.description.as_deref());
        let visibility = sanitize_list_visibility(req.visibility.as_deref())
            .unwrap_or_else(|| "private".to_string());
        let is_nsfw = req.is_nsfw.unwrap_or(false);
        let source_category_key = sanitize_source_category_key(req.source_category_key.as_deref());
        let now = now_ms();
        let list_id = format!("lst_{}", Uuid::new_v4().simple());
        let slug = make_list_slug(&title);

        let mut tx = self.pool.begin().await?;
        sqlx::query(
            r#"
            INSERT INTO user_lists (
                list_id, slug, owner_sub, owner_handle, title, description,
                visibility, is_nsfw, source_category_key, created_at_ms, updated_at_ms
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
            "#,
        )
        .bind(&list_id)
        .bind(&slug)
        .bind(owner_sub)
        .bind(owner_handle)
        .bind(&title)
        .bind(&description)
        .bind(&visibility)
        .bind(is_nsfw)
        .bind(source_category_key.as_deref())
        .bind(now)
        .bind(now)
        .execute(&mut *tx)
        .await?;

        if let Some(mut items) = req.items {
            follow_item_redirects(&mut tx, &mut items).await?;
            let mut seen = std::collections::HashSet::new();
            for (idx, item) in items.into_iter().take(MAX_LIST_ITEMS).enumerate() {
                if !seen.insert(item.work_id.clone()) {
                    continue;
                }
                let note = sanitize_list_note(item.note.as_deref());
                sqlx::query(
                    r#"
                    INSERT INTO user_list_items (list_id, work_id, position, note, added_at_ms)
                    SELECT $1, w.work_id, $3, $4, $5
                    FROM canonical_works w
                    WHERE w.work_id = $2
                    ON CONFLICT (list_id, work_id) DO NOTHING
                    "#,
                )
                .bind(&list_id)
                .bind(&item.work_id)
                .bind(idx as i32)
                .bind(&note)
                .bind(now)
                .execute(&mut *tx)
                .await?;
            }
        }
        tx.commit().await?;

        self.fetch_list_summary_by_id(&list_id, Some(owner_sub))
            .await
    }

    pub async fn update_user_list(
        &self,
        owner_sub: &str,
        list_id: &str,
        req: UpdateUserListRequest,
    ) -> Result<Option<UserListSummary>, sqlx::Error> {
        let existing: Option<(String, String, String, bool)> = sqlx::query_as(
            "SELECT title, description, visibility, is_nsfw FROM user_lists WHERE list_id = $1 AND owner_sub = $2",
        )
        .bind(list_id)
        .bind(owner_sub)
        .fetch_optional(&self.pool)
        .await?;

        let Some((cur_title, cur_desc, cur_vis, cur_nsfw)) = existing else {
            return Ok(None);
        };
        let title = req
            .title
            .as_deref()
            .and_then(sanitize_list_title)
            .unwrap_or(cur_title);
        let description = req
            .description
            .as_deref()
            .map(|d| sanitize_list_description(Some(d)))
            .unwrap_or(cur_desc);
        let visibility = sanitize_list_visibility(req.visibility.as_deref()).unwrap_or(cur_vis);
        let is_nsfw = req.is_nsfw.unwrap_or(cur_nsfw);
        let now = now_ms();

        sqlx::query(
            r#"
            UPDATE user_lists
            SET title = $3, description = $4, visibility = $5, is_nsfw = $6, updated_at_ms = $7
            WHERE list_id = $1 AND owner_sub = $2
            "#,
        )
        .bind(list_id)
        .bind(owner_sub)
        .bind(&title)
        .bind(&description)
        .bind(&visibility)
        .bind(is_nsfw)
        .bind(now)
        .execute(&self.pool)
        .await?;

        self.fetch_list_summary_by_id(list_id, Some(owner_sub))
            .await
    }

    pub async fn delete_user_list(
        &self,
        owner_sub: &str,
        list_id: &str,
    ) -> Result<bool, sqlx::Error> {
        let res = sqlx::query("DELETE FROM user_lists WHERE list_id = $1 AND owner_sub = $2")
            .bind(list_id)
            .bind(owner_sub)
            .execute(&self.pool)
            .await?;
        Ok(res.rows_affected() > 0)
    }

    pub async fn replace_user_list_items(
        &self,
        owner_sub: &str,
        list_id: &str,
        mut items: Vec<UserListItemInput>,
    ) -> Result<Option<UserListDetailResponse>, sqlx::Error> {
        let exists: Option<String> = sqlx::query_scalar(
            "SELECT list_id FROM user_lists WHERE list_id = $1 AND owner_sub = $2",
        )
        .bind(list_id)
        .bind(owner_sub)
        .fetch_optional(&self.pool)
        .await?;
        if exists.is_none() {
            return Ok(None);
        }

        let now = now_ms();
        let mut tx = self.pool.begin().await?;
        follow_item_redirects(&mut tx, &mut items).await?;
        sqlx::query("DELETE FROM user_list_items WHERE list_id = $1")
            .bind(list_id)
            .execute(&mut *tx)
            .await?;

        let mut seen = std::collections::HashSet::new();
        for (idx, item) in items.into_iter().take(MAX_LIST_ITEMS).enumerate() {
            if !seen.insert(item.work_id.clone()) {
                continue;
            }
            let note = sanitize_list_note(item.note.as_deref());
            sqlx::query(
                r#"
                INSERT INTO user_list_items (list_id, work_id, position, note, added_at_ms)
                SELECT $1, w.work_id, $3, $4, $5
                FROM canonical_works w
                WHERE w.work_id = $2
                ON CONFLICT (list_id, work_id) DO NOTHING
                "#,
            )
            .bind(list_id)
            .bind(&item.work_id)
            .bind(idx as i32)
            .bind(&note)
            .bind(now)
            .execute(&mut *tx)
            .await?;
        }

        sqlx::query("UPDATE user_lists SET updated_at_ms = $2 WHERE list_id = $1")
            .bind(list_id)
            .bind(now)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;

        let Some(summary) = self
            .fetch_list_summary_by_id(list_id, Some(owner_sub))
            .await?
        else {
            return Ok(None);
        };
        let records = self.fetch_list_items(list_id, Some(owner_sub)).await?;
        Ok(Some(UserListDetailResponse {
            list: summary,
            items: records,
        }))
    }

    pub async fn sync_category_lists(
        &self,
        owner_sub: &str,
        owner_handle: &str,
        categories: Vec<SyncCategoryListInput>,
    ) -> Result<Vec<UserListSummary>, sqlx::Error> {
        let now = now_ms();
        let mut synced_ids = Vec::new();
        let mut tx = self.pool.begin().await?;

        for cat in categories.into_iter().take(MAX_SYNC_CATEGORIES_BATCH) {
            let Some(cat_key) = sanitize_source_category_key(Some(&cat.source_category_key)) else {
                continue;
            };
            let Some(title) = sanitize_list_title(&cat.title) else {
                continue;
            };

            let existing: Option<(String, String, String, bool)> = sqlx::query_as(
                "SELECT list_id, description, visibility, is_nsfw FROM user_lists WHERE owner_sub = $1 AND source_category_key = $2",
            )
            .bind(owner_sub)
            .bind(&cat_key)
            .fetch_optional(&mut *tx)
            .await?;

            let list_id = if let Some((existing_id, cur_desc, cur_vis, cur_nsfw)) = existing {
                let next_desc = cat
                    .description
                    .as_deref()
                    .map(|d| sanitize_list_description(Some(d)))
                    .unwrap_or(cur_desc);
                let next_vis =
                    sanitize_list_visibility(cat.visibility.as_deref()).unwrap_or(cur_vis);
                let next_nsfw = cat.is_nsfw.unwrap_or(cur_nsfw);
                sqlx::query(
                    r#"
                    UPDATE user_lists
                    SET owner_handle = $2, title = $3, description = $4, visibility = $5, is_nsfw = $6, updated_at_ms = $7
                    WHERE list_id = $1
                    "#,
                )
                .bind(&existing_id)
                .bind(owner_handle)
                .bind(&title)
                .bind(&next_desc)
                .bind(&next_vis)
                .bind(next_nsfw)
                .bind(now)
                .execute(&mut *tx)
                .await?;
                existing_id
            } else {
                let new_id = format!("lst_{}", Uuid::new_v4().simple());
                let slug = make_list_slug(&title);
                let desc = sanitize_list_description(cat.description.as_deref());
                let vis = sanitize_list_visibility(cat.visibility.as_deref())
                    .unwrap_or_else(|| "private".to_string());
                let is_nsfw = cat.is_nsfw.unwrap_or(false);
                sqlx::query(
                    r#"
                    INSERT INTO user_lists (
                        list_id, slug, owner_sub, owner_handle, title, description,
                        visibility, is_nsfw, source_category_key, created_at_ms, updated_at_ms
                    )
                    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
                    "#,
                )
                .bind(&new_id)
                .bind(&slug)
                .bind(owner_sub)
                .bind(owner_handle)
                .bind(&title)
                .bind(&desc)
                .bind(&vis)
                .bind(is_nsfw)
                .bind(&cat_key)
                .bind(now)
                .bind(now)
                .execute(&mut *tx)
                .await?;
                new_id
            };

            // Preserve existing per-item notes and added_at_ms for works that stay in the category.
            let prev_rows: Vec<(String, String, i64)> = sqlx::query_as(
                "SELECT work_id, note, added_at_ms FROM user_list_items WHERE list_id = $1",
            )
            .bind(&list_id)
            .fetch_all(&mut *tx)
            .await?;
            let prev_map: std::collections::HashMap<String, (String, i64)> = prev_rows
                .into_iter()
                .map(|(wid, note, added)| (wid, (note, added)))
                .collect();

            sqlx::query("DELETE FROM user_list_items WHERE list_id = $1")
                .bind(&list_id)
                .execute(&mut *tx)
                .await?;

            let moved = redirects(&mut tx, &cat.work_ids).await?;
            let mut seen = std::collections::HashSet::new();
            for (idx, wid) in cat.work_ids.into_iter().take(MAX_LIST_ITEMS).enumerate() {
                let wid = moved.get(&wid).cloned().unwrap_or(wid);
                if !seen.insert(wid.clone()) {
                    continue;
                }
                let (note, added) = prev_map
                    .get(&wid)
                    .cloned()
                    .unwrap_or_else(|| (String::new(), now));
                sqlx::query(
                    r#"
                    INSERT INTO user_list_items (list_id, work_id, position, note, added_at_ms)
                    SELECT $1, w.work_id, $3, $4, $5
                    FROM canonical_works w
                    WHERE w.work_id = $2
                    ON CONFLICT (list_id, work_id) DO NOTHING
                    "#,
                )
                .bind(&list_id)
                .bind(&wid)
                .bind(idx as i32)
                .bind(&note)
                .bind(added)
                .execute(&mut *tx)
                .await?;
            }

            synced_ids.push(list_id);
        }

        tx.commit().await?;

        let mut out = Vec::with_capacity(synced_ids.len());
        for list_id in synced_ids {
            if let Some(summary) = self
                .fetch_list_summary_by_id(&list_id, Some(owner_sub))
                .await?
            {
                out.push(summary);
            }
        }
        Ok(out)
    }

    pub async fn toggle_follow_list(
        &self,
        id_or_slug: &str,
        user_sub: &str,
    ) -> Result<Option<FollowListResponse>, sqlx::Error> {
        let meta: Option<(String, String, String)> = sqlx::query_as(
            "SELECT list_id, owner_sub, visibility FROM user_lists WHERE list_id = $1 OR slug = $1 LIMIT 1",
        )
        .bind(id_or_slug)
        .fetch_optional(&self.pool)
        .await?;

        let Some((list_id, owner_sub, visibility)) = meta else {
            return Ok(None);
        };
        if visibility == "private" && owner_sub != user_sub {
            return Ok(None);
        }

        let deleted =
            sqlx::query("DELETE FROM user_list_follows WHERE list_id = $1 AND user_sub = $2")
                .bind(&list_id)
                .bind(user_sub)
                .execute(&self.pool)
                .await?;

        let following = if deleted.rows_affected() > 0 {
            false
        } else {
            sqlx::query(
                "INSERT INTO user_list_follows (list_id, user_sub, created_at_ms) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
            )
            .bind(&list_id)
            .bind(user_sub)
            .bind(now_ms())
            .execute(&self.pool)
            .await?;
            true
        };

        let follower_count: i64 =
            sqlx::query_scalar("SELECT COUNT(*)::bigint FROM user_list_follows WHERE list_id = $1")
                .bind(&list_id)
                .fetch_one(&self.pool)
                .await?;

        Ok(Some(FollowListResponse {
            list_id,
            following,
            follower_count: follower_count.max(0) as usize,
        }))
    }

    pub async fn clone_list(
        &self,
        id_or_slug: &str,
        user_sub: &str,
        user_handle: &str,
        req: CloneListRequest,
    ) -> Result<Option<CloneListResponse>, sqlx::Error> {
        let meta: Option<(String, String, String, String, String, bool)> = sqlx::query_as(
            "SELECT list_id, owner_sub, visibility, title, description, is_nsfw FROM user_lists WHERE list_id = $1 OR slug = $1 LIMIT 1",
        )
        .bind(id_or_slug)
        .fetch_optional(&self.pool)
        .await?;

        let Some((src_id, owner_sub, visibility, src_title, src_desc, src_nsfw)) = meta else {
            return Ok(None);
        };
        if visibility == "private" && owner_sub != user_sub {
            return Ok(None);
        }

        let title = req
            .title
            .as_deref()
            .and_then(sanitize_list_title)
            .unwrap_or(src_title);
        let now = now_ms();
        let new_id = format!("lst_{}", Uuid::new_v4().simple());
        let slug = make_list_slug(&title);

        let mut tx = self.pool.begin().await?;
        sqlx::query(
            r#"
            INSERT INTO user_lists (
                list_id, slug, owner_sub, owner_handle, title, description,
                visibility, is_nsfw, source_category_key, created_at_ms, updated_at_ms
            )
            VALUES ($1, $2, $3, $4, $5, $6, 'private', $7, NULL, $8, $9)
            "#,
        )
        .bind(&new_id)
        .bind(&slug)
        .bind(user_sub)
        .bind(user_handle)
        .bind(&title)
        .bind(&src_desc)
        .bind(src_nsfw)
        .bind(now)
        .bind(now)
        .execute(&mut *tx)
        .await?;

        sqlx::query(
            r#"
            INSERT INTO user_list_items (list_id, work_id, position, note, added_at_ms)
            SELECT $1, li.work_id, li.position, li.note, $3
            FROM user_list_items li
            WHERE li.list_id = $2
            ON CONFLICT (list_id, work_id) DO NOTHING
            "#,
        )
        .bind(&new_id)
        .bind(&src_id)
        .bind(now)
        .execute(&mut *tx)
        .await?;

        let added_to_library = if req.add_to_library.unwrap_or(true) {
            let res = sqlx::query(
                &format!(
                    r#"
                INSERT INTO user_reading_list (user_sub, work_id, status, progress_chapter, is_favorite, updated_at_ms)
                SELECT $1, li.work_id, 'plan_to_read', NULL, FALSE, $3
                FROM user_list_items li
                INNER JOIN canonical_works w ON w.work_id = li.work_id
                WHERE li.list_id = $2
                  AND (
                      NOT {unpublished}
                      OR EXISTS (
                          SELECT 1 FROM creator_series own
                          WHERE own.work_id = w.work_id AND own.owner_sub = $1
                      )
                  )
                ON CONFLICT (user_sub, work_id) DO NOTHING
                    "#,
                    unpublished = unpublished_original_sql!()
                ),
            )
            .bind(user_sub)
            .bind(&src_id)
            .bind(now)
            .execute(&mut *tx)
            .await?;
            res.rows_affected() as usize
        } else {
            0
        };

        tx.commit().await?;

        let Some(summary) = self
            .fetch_list_summary_by_id(&new_id, Some(user_sub))
            .await?
        else {
            return Ok(None);
        };
        Ok(Some(CloneListResponse {
            list: summary,
            added_to_library,
        }))
    }

    pub async fn list_genres(
        &self,
        parent: Option<&str>,
        limit: usize,
    ) -> Result<Vec<GenreCount>, sqlx::Error> {
        let norm_parent = parent.map(normalize_tag_key).filter(|p| !p.is_empty());
        let rows: Vec<(String, i64)> = sqlx::query_as(&format!(
            r#"
            SELECT
                replace(replace(lower(trim(t)), '-', ' '), '_', ' ') AS tag,
                COUNT(DISTINCT w.work_id)::bigint AS cnt
            FROM canonical_works w, unnest(w.canonical_tags) AS t
            WHERE trim(t) <> ''
              AND NOT {unpublished}
              AND (
                  $1::TEXT IS NULL
                  OR EXISTS (
                      SELECT 1 FROM unnest(w.canonical_tags) AS pt
                      WHERE replace(replace(lower(trim(pt)), '-', ' '), '_', ' ') = $1
                  )
              )
            GROUP BY replace(replace(lower(trim(t)), '-', ' '), '_', ' ')
            ORDER BY cnt DESC, tag ASC
            LIMIT 80
            "#,
            unpublished = unpublished_original_sql!()
        ))
        .bind(norm_parent.as_deref())
        .fetch_all(&self.pool)
        .await?;

        let mut out: Vec<GenreCount> = rows
            .into_iter()
            .filter(|(tag, _)| {
                !tag.is_empty()
                    && !is_format_meta_tag(tag)
                    && norm_parent.as_deref() != Some(tag.as_str())
            })
            .map(|(tag, cnt)| GenreCount {
                tag,
                count: cnt.max(0) as usize,
            })
            .collect();
        out.truncate(limit.clamp(1, 50));
        Ok(out)
    }

    pub async fn list_rankings(
        &self,
        genre: Option<&str>,
        subgenre: Option<&str>,
        format: Option<&str>,
        limit: usize,
        viewer_sub: Option<&str>,
    ) -> Result<Vec<RankedWorkEntry>, sqlx::Error> {
        let norm_genre = genre.map(normalize_tag_key).filter(|g| !g.is_empty());
        let norm_subgenre = subgenre.map(normalize_tag_key).filter(|g| !g.is_empty());
        let norm_format = format
            .map(|f| f.trim().to_ascii_lowercase())
            .filter(|f| matches!(f.as_str(), "manga" | "manhwa" | "manhua"));
        let limit_i64 = limit.clamp(1, 50) as i64;

        let format_clause = match norm_format.as_deref() {
            Some("manhwa") => {
                "AND w.canonical_tag_keys && ARRAY['manhwa', 'webtoon', 'webtoons', 'korean', 'long strip']::TEXT[]"
            }
            Some("manhua") => "AND w.canonical_tag_keys && ARRAY['manhua', 'chinese']::TEXT[]",
            Some("manga") => {
                "AND NOT (w.canonical_tag_keys && ARRAY['manhwa', 'webtoon', 'webtoons', 'korean', 'long strip', 'manhua', 'chinese']::TEXT[])"
            }
            _ => "",
        };

        let sql = format!(
            r#"
            SELECT
                w.work_id,
                w.canonical_title,
                w.author,
                w.synopsis,
                w.status,
                w.release_year,
                w.cover_url,
                w.canonical_tags,
                w.mal_id,
                w.anilist_id,
                w.kitsu_id,
                w.mangadex_id,
                w.mangaupdates_id,
                CASE
                    WHEN COALESCE(s.rating_count, 0) > 0
                        THEN ROUND((s.rating_sum::numeric / s.rating_count::numeric), 1)::float8
                    ELSE 0.0
                END AS average_rating,
                COALESCE(s.rating_count, 0)::bigint AS rating_count,
                COALESCE(s.comment_count, 0)::bigint AS comment_count,
                ur.stars AS user_rating,
                COALESCE(s.chapter_count, 0)::bigint AS chapter_count,
                s.latest_chapter AS latest_chapter,
                COALESCE(s.reader_count, 0)::bigint AS reader_count,
                COALESCE(s.source_count, 0)::bigint AS source_count,
                (
                    COALESCE(s.rating_sum, 0) * 12
                    + COALESCE(s.reader_count, 0) * 10
                    + COALESCE(s.favorite_reader_count, 0) * 6
                    + COALESCE(s.comment_count, 0) * 5
                    + COALESCE(s.source_report_sum, 0) * 8
                    + LEAST(COALESCE(s.chapter_count, 0), 250)
                    + CASE WHEN w.cover_url IS NOT NULL THEN 25 ELSE 0 END
                    + CASE WHEN w.anilist_id IS NOT NULL OR w.mal_id IS NOT NULL THEN 10 ELSE 0 END
                    + LEAST(GREATEST(COALESCE(w.anilist_popularity, 0), 0)::bigint / 2000, 140)
                    + GREATEST(COALESCE(w.anilist_score, 0), 0)::bigint / 2
                ) AS rank_score
            FROM canonical_works w
            LEFT JOIN work_stats s ON s.work_id = w.work_id
            LEFT JOIN work_ratings ur ON ur.work_id = w.work_id AND ur.user_sub = $1
            WHERE ($2::TEXT IS NULL OR w.canonical_tag_keys @> ARRAY[$2]::TEXT[])
              AND ($3::TEXT IS NULL OR w.canonical_tag_keys @> ARRAY[$3]::TEXT[])
              {format_clause}
              AND NOT {unpublished}
            ORDER BY rank_score DESC, average_rating DESC, chapter_count DESC, w.work_id ASC
            LIMIT $4
            "#,
            unpublished = unpublished_original_sql!(),
        );

        let rows = sqlx::query(&sql)
            .bind(viewer_sub)
            .bind(norm_genre.as_deref())
            .bind(norm_subgenre.as_deref())
            .bind(limit_i64)
            .fetch_all(&self.pool)
            .await?;

        Ok(rows
            .into_iter()
            .enumerate()
            .map(|(idx, row)| {
                let reader_count: i64 = row.get("reader_count");
                let source_count: i64 = row.get("source_count");
                let work = row_to_summary(row);
                RankedWorkEntry {
                    rank: idx + 1,
                    work,
                    reader_count: reader_count.max(0) as usize,
                    source_count: source_count.max(0) as usize,
                }
            })
            .collect())
    }

    pub async fn upsert_seeded_work(
        &self,
        enrichment: AnilistEnrichment,
    ) -> Result<Option<String>, sqlx::Error> {
        let Some(title) = enrichment
            .canonical_title
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
        else {
            return Ok(None);
        };
        let norm_title = normalize_text(&title);
        if norm_title.is_empty() {
            return Ok(None);
        }

        let req = WorkResolveRequest {
            title,
            author: enrichment.author.clone(),
            fingerprint: CanonicalWorkFingerprint {
                normalized_title: norm_title,
                normalized_author: enrichment.author.as_deref().map(normalize_text),
                external_ids: Some(enrichment.external_ids.clone()),
                canonical_tags: Some(enrichment.tags.clone()),
            },
            synopsis: enrichment.synopsis.clone(),
            status: enrichment.status.clone(),
            release_year: enrichment.release_year,
            cover_url: enrichment.cover_url.clone(),
        };

        let mut work_id = None;
        for attempt in 0..2 {
            match self.resolve_or_create_tx(&req, Submitter::Seeder).await {
                Ok(id) => {
                    work_id = Some(id);
                    break;
                }
                Err(err) if attempt == 0 && is_unique_violation(&err) => continue,
                Err(err) => return Err(err),
            }
        }
        let Some(work_id) = work_id else {
            return Ok(None);
        };
        let enriched = self
            .enrich_work_metadata_inner(&work_id, enrichment, None, false)
            .await?;
        Ok(enriched.map(|w| w.work_id))
    }

    pub async fn get_seed_slice_state(
        &self,
        slice_key: &str,
    ) -> Result<Option<(i32, Option<i64>)>, sqlx::Error> {
        let row: Option<(i32, Option<i64>)> = sqlx::query_as(
            "SELECT last_page, completed_at_ms FROM catalog_seed_state WHERE slice_key = $1",
        )
        .bind(slice_key)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row)
    }

    pub async fn save_seed_slice_progress(
        &self,
        slice_key: &str,
        last_page: i32,
        seeded_delta: i32,
        completed: bool,
    ) -> Result<(), sqlx::Error> {
        let now = now_ms();
        let completed_at = completed.then_some(now);
        sqlx::query(
            r#"
            INSERT INTO catalog_seed_state (slice_key, last_page, seeded_count, completed_at_ms, updated_at_ms)
            VALUES ($1, $2, $3, $4, $5)
            ON CONFLICT (slice_key) DO UPDATE SET
                last_page = EXCLUDED.last_page,
                seeded_count = CASE
                    WHEN EXCLUDED.last_page = 1 THEN EXCLUDED.seeded_count
                    ELSE catalog_seed_state.seeded_count + EXCLUDED.seeded_count
                END,
                completed_at_ms = EXCLUDED.completed_at_ms,
                updated_at_ms = EXCLUDED.updated_at_ms
            "#,
        )
        .bind(slice_key)
        .bind(last_page)
        .bind(seeded_delta.max(0))
        .bind(completed_at)
        .bind(now)
        .execute(&self.pool)
        .await?;
        Ok(())
    }
}

const PROPOSAL_SELECT: &str = r#"
    SELECT p.id, p.work_id, w.canonical_title, p.submit_count, p.created_at_ms, p.payload::TEXT AS payload
    FROM catalog_proposals p
    LEFT JOIN canonical_works w ON w.work_id = p.work_id
    WHERE p.status = 'pending'
"#;

fn encode_payload(payload: &CatalogProposalPayload) -> Result<String, sqlx::Error> {
    serde_json::to_string(payload).map_err(|e| sqlx::Error::Encode(Box::new(e)))
}

fn row_to_proposal(row: sqlx::postgres::PgRow) -> Result<CatalogProposal, sqlx::Error> {
    let payload: String = row.try_get("payload")?;
    Ok(CatalogProposal {
        id: row.try_get("id")?,
        work_id: row.try_get("work_id")?,
        work_title: row.try_get("canonical_title")?,
        submit_count: row.try_get("submit_count")?,
        created_at_ms: row.try_get("created_at_ms")?,
        changes: serde_json::from_str(&payload).map_err(|e| sqlx::Error::Decode(Box::new(e)))?,
    })
}

async fn known_titles(pool: &PgPool, work_id: &str) -> Result<Vec<String>, sqlx::Error> {
    sqlx::query_scalar(
        r#"
        SELECT normalized_title FROM canonical_works WHERE work_id = $1
        UNION
        SELECT normalized_alias FROM work_aliases WHERE work_id = $1
        "#,
    )
    .bind(work_id)
    .fetch_all(pool)
    .await
}

const CANDIDATE_COLUMNS: &str = r#"
    w.work_id, w.normalized_title, w.normalized_author,
    w.mal_id, w.anilist_id, w.kitsu_id, w.mangadex_id, w.mangaupdates_id, w.creator_original,
    ARRAY(SELECT a.normalized_alias FROM work_aliases a WHERE a.work_id = w.work_id) AS aliases
"#;

fn row_to_candidate(row: sqlx::postgres::PgRow) -> Result<WorkCandidate, sqlx::Error> {
    let mut titles = vec![row.try_get("normalized_title")?];
    titles.extend(row.try_get::<Vec<String>, _>("aliases")?);
    Ok(WorkCandidate {
        work_id: row.try_get("work_id")?,
        normalized_author: row.try_get("normalized_author")?,
        titles,
        ids: WireExternalIds {
            mal: row.try_get("mal_id")?,
            anilist: row.try_get("anilist_id")?,
            kitsu: row.try_get("kitsu_id")?,
            mangadex: row.try_get("mangadex_id")?,
            mangaupdates: row.try_get("mangaupdates_id")?,
        },
        creator_original: row.try_get("creator_original")?,
    })
}

/// Drops the IDs that an unpublished comic still holds, since a second work can't store them.
async fn drop_ids_of_unpublished(
    conn: &mut PgConnection,
    ids: &mut WireExternalIds,
) -> Result<(), sqlx::Error> {
    if ids.is_empty() {
        return Ok(());
    }
    let rows = sqlx::query(&format!(
        r#"
        SELECT w.mal_id, w.anilist_id, w.kitsu_id, w.mangadex_id, w.mangaupdates_id
        FROM canonical_works w
        WHERE (w.mal_id = $1 OR w.anilist_id = $2 OR w.kitsu_id = $3
            OR w.mangadex_id = $4 OR w.mangaupdates_id = $5)
          AND {}
        "#,
        unpublished_original_sql!()
    ))
    .bind(ids.mal)
    .bind(ids.anilist)
    .bind(ids.kitsu)
    .bind(ids.mangadex.as_deref())
    .bind(ids.mangaupdates.as_deref())
    .fetch_all(conn)
    .await?;
    for row in rows {
        ids.mal = ids
            .mal
            .filter(|id| row.get::<Option<i64>, _>("mal_id") != Some(*id));
        ids.anilist = ids
            .anilist
            .filter(|id| row.get::<Option<i64>, _>("anilist_id") != Some(*id));
        ids.kitsu = ids
            .kitsu
            .filter(|id| row.get::<Option<i64>, _>("kitsu_id") != Some(*id));
        ids.mangadex = ids
            .mangadex
            .take()
            .filter(|id| row.get::<Option<String>, _>("mangadex_id").as_ref() != Some(id));
        ids.mangaupdates = ids
            .mangaupdates
            .take()
            .filter(|id| row.get::<Option<String>, _>("mangaupdates_id").as_ref() != Some(id));
    }
    Ok(())
}

/// Works sharing the exact title, an alias or an external ID, canonical titles first. Unpublished
/// comics are left out unless a creator is adding their own.
async fn exact_candidates(
    conn: &mut PgConnection,
    query: &WorkQuery,
    with_unpublished: bool,
) -> Result<Vec<WorkCandidate>, sqlx::Error> {
    sqlx::query(&format!(
        r#"
        SELECT {CANDIDATE_COLUMNS}
        FROM canonical_works w
        WHERE w.work_id IN (
            SELECT work_id FROM canonical_works WHERE normalized_title = $1 AND $1 <> ''
            UNION SELECT work_id FROM work_aliases WHERE normalized_alias = $1 AND $1 <> ''
            UNION SELECT work_id FROM canonical_works WHERE mal_id = $2
            UNION SELECT work_id FROM canonical_works WHERE anilist_id = $3
            UNION SELECT work_id FROM canonical_works WHERE kitsu_id = $4
            UNION SELECT work_id FROM canonical_works WHERE mangadex_id = $5
            UNION SELECT work_id FROM canonical_works WHERE mangaupdates_id = $6
        )
          AND ($7 OR NOT {unpublished})
        ORDER BY (w.normalized_title = $1) DESC, w.created_at_ms, w.work_id
        "#,
        unpublished = unpublished_original_sql!()
    ))
    .bind(&query.title)
    .bind(query.ids.mal)
    .bind(query.ids.anilist)
    .bind(query.ids.kitsu)
    .bind(query.ids.mangadex.as_deref())
    .bind(query.ids.mangaupdates.as_deref())
    .bind(with_unpublished)
    .fetch_all(conn)
    .await?
    .into_iter()
    .map(row_to_candidate)
    .collect()
}

async fn match_candidates(
    conn: &mut PgConnection,
    query: &WorkQuery,
    candidates: &[WorkCandidate],
    with_unpublished: bool,
) -> Result<Option<WorkMatch>, sqlx::Error> {
    let exact = pick_match(query, candidates);
    if exact.is_some() || query.title.is_empty() {
        return Ok(exact);
    }
    // pg_trgm similarity (>= 0.84, or >= 0.72 with matching author)
    let similar = sqlx::query(&format!(
        r#"
        SELECT {CANDIDATE_COLUMNS}
        FROM canonical_works w
        WHERE w.normalized_title % $1
          AND similarity(w.normalized_title, $1) >= CASE
            WHEN $2::TEXT IS NOT NULL AND w.normalized_author = $2 THEN 0.72
            ELSE 0.84
        END
          AND ($3 OR NOT {unpublished})
        ORDER BY (w.creator_original AND w.normalized_author IS DISTINCT FROM $2::TEXT),
            similarity(w.normalized_title, $1) DESC
        LIMIT 1
        "#,
        unpublished = unpublished_original_sql!()
    ))
    .bind(&query.title)
    .bind(query.author.as_deref())
    .bind(with_unpublished)
    .fetch_optional(conn)
    .await?
    .map(row_to_candidate)
    .transpose()?;
    Ok(similar.and_then(|c| similar_match(query, &c)))
}

fn row_to_summary(row: sqlx::postgres::PgRow) -> WorkSummary {
    let rating_count: i64 = row.get("rating_count");
    let comment_count: i64 = row.get("comment_count");
    let user_rating: Option<i16> = row.get("user_rating");
    let chapter_count: i64 = row.get("chapter_count");
    let ext = WireExternalIds {
        mal: row.get("mal_id"),
        anilist: row.get("anilist_id"),
        kitsu: row.get("kitsu_id"),
        mangadex: row.get("mangadex_id"),
        mangaupdates: row.get("mangaupdates_id"),
    };
    WorkSummary {
        work_id: row.get("work_id"),
        canonical_title: row.get("canonical_title"),
        average_rating: row.get("average_rating"),
        rating_count: rating_count.max(0) as usize,
        comment_count: comment_count.max(0) as usize,
        user_rating: user_rating.map(|s| s.clamp(1, 5) as u8),
        author: row.get("author"),
        synopsis: row.get("synopsis"),
        status: row.get("status"),
        release_year: row.get("release_year"),
        cover_url: row.get("cover_url"),
        tags: row.get("canonical_tags"),
        external_ids: if ext.is_empty() { None } else { Some(ext) },
        chapter_count: chapter_count.max(0) as usize,
        latest_chapter: row.get("latest_chapter"),
    }
}

fn row_to_list_summary(row: sqlx::postgres::PgRow, viewer_sub: Option<&str>) -> UserListSummary {
    let owner_sub: String = row.get("owner_sub");
    let item_count: i64 = row.get("item_count");
    let follower_count: i64 = row.get("follower_count");
    UserListSummary {
        list_id: row.get("list_id"),
        slug: row.get("slug"),
        owner_handle: row.get("owner_handle"),
        title: row.get("title"),
        description: row.get("description"),
        visibility: row.get("visibility"),
        is_nsfw: row.get("is_nsfw"),
        source_category_key: row.get("source_category_key"),
        item_count: item_count.max(0) as usize,
        follower_count: follower_count.max(0) as usize,
        preview_covers: row.get("preview_covers"),
        is_owner: viewer_sub.is_some_and(|s| s == owner_sub),
        is_following: row.get("is_following"),
        created_at_ms: row.get("created_at_ms"),
        updated_at_ms: row.get("updated_at_ms"),
    }
}

async fn follow_item_redirects(
    conn: &mut PgConnection,
    items: &mut [UserListItemInput],
) -> Result<(), sqlx::Error> {
    // Locking waits for a merge in progress and holds off new ones until commit. The replacement can
    // be merged away before it is locked, so this repeats until every locked ID is current.
    loop {
        let ids: Vec<String> = items.iter().map(|i| i.work_id.clone()).collect();
        sqlx::query(
            "SELECT 1 FROM canonical_works WHERE work_id = ANY($1) ORDER BY work_id FOR KEY SHARE",
        )
        .bind(&ids)
        .execute(&mut *conn)
        .await?;
        let moved = redirects(conn, &ids).await?;
        if moved.is_empty() {
            return Ok(());
        }
        for item in items.iter_mut() {
            if let Some(work_id) = moved.get(&item.work_id) {
                item.work_id = work_id.clone();
            }
        }
    }
}

/// Adds chapters to a work, filling in only what the catalog doesn't know about them yet.
pub(crate) async fn upsert_work_chapters(
    conn: &mut PgConnection,
    work_id: &str,
    chapters: Vec<ChapterMetadataInput>,
    now: i64,
) -> Result<usize, sqlx::Error> {
    let mut synced_count = 0usize;

    for item in chapters {
        let Some(ch_num) = sanitize_chapter_number(item.chapter_number) else {
            continue;
        };
        let vol = item.volume_number.and_then(sanitize_chapter_number);
        let title = sanitize_chapter_title(item.chapter_title.as_deref());
        let published = sanitize_published_at(item.published_at_ms);

        sqlx::query(
            r#"
            INSERT INTO work_chapters (
                work_id, chapter_number, volume_number, chapter_title, published_at_ms, updated_at_ms
            )
            VALUES ($1, $2, $3, $4, $5, $6)
            ON CONFLICT (work_id, chapter_number)
            DO UPDATE SET
                volume_number = COALESCE(work_chapters.volume_number, EXCLUDED.volume_number),
                chapter_title = CASE
                    WHEN work_chapters.chapter_title = '' THEN EXCLUDED.chapter_title
                    ELSE work_chapters.chapter_title
                END,
                published_at_ms = COALESCE(work_chapters.published_at_ms, EXCLUDED.published_at_ms),
                updated_at_ms = EXCLUDED.updated_at_ms
            "#,
        )
        .bind(work_id)
        .bind(ch_num)
        .bind(vol)
        .bind(&title)
        .bind(published)
        .bind(now)
        .execute(&mut *conn)
        .await?;
        synced_count += 1;
    }

    if synced_count > 0 {
        sqlx::query("UPDATE canonical_works SET updated_at_ms = $2 WHERE work_id = $1")
            .bind(work_id)
            .bind(now)
            .execute(&mut *conn)
            .await?;
    }
    Ok(synced_count)
}

fn is_unique_violation(err: &sqlx::Error) -> bool {
    match err {
        sqlx::Error::Database(db_err) => db_err.code().as_deref() == Some("23505"),
        _ => false,
    }
}

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

#[cfg(test)]
pub(crate) fn test_pg_lock() -> &'static tokio::sync::Mutex<()> {
    static LOCK: std::sync::OnceLock<tokio::sync::Mutex<()>> = std::sync::OnceLock::new();
    LOCK.get_or_init(|| tokio::sync::Mutex::new(()))
}

#[cfg(test)]
mod pg_tests {
    use super::*;
    use crate::models::{CanonicalWorkFingerprint, WireExternalIds};

    #[tokio::test]
    async fn pg_store_end_to_end_resolve_rate_author_handle_and_chapter_comments() {
        let Ok(url) = std::env::var("TEST_DATABASE_URL") else {
            return;
        };
        let _guard = test_pg_lock().lock().await;
        let store = PgCatalogStore::connect(&url)
            .await
            .expect("connect test postgres");
        sqlx::query(
            "TRUNCATE TABLE user_reading_list, work_source_availability, work_official_links, work_tracker_listings, work_chapters, comment_reports, comment_votes, work_comments, work_ratings, work_aliases, canonical_works, creator_reports, creator_follows, creator_chapters, creator_series, creator_media, catalog_seed_state RESTART IDENTITY CASCADE",
        )
        .execute(&store.pool())
        .await
        .expect("truncate test tables");

        // Resolve same work via MAL ID + edition suffix, ensure deduplication & idempotency
        let w1 = store
            .resolve_or_create(
                WorkResolveRequest {
                    title: "Solo Leveling (Official)".into(),
                    author: Some("Chugong".into()),
                    fingerprint: CanonicalWorkFingerprint {
                        normalized_title: "solo leveling official".into(),
                        normalized_author: Some("chugong".into()),
                        external_ids: Some(WireExternalIds {
                            mal: Some(121496),
                            ..Default::default()
                        }),
                        canonical_tags: Some(vec!["action".into()]),
                    },
                    synopsis: Some("An E-rank hunter awakens a hidden system.".into()),
                    status: Some("completed".into()),
                    release_year: Some(2018),
                    cover_url: None,
                },
                None,
            )
            .await
            .expect("resolve w1");

        let w2 = store
            .resolve_or_create(
                WorkResolveRequest {
                    title: "Solo Leveling".into(),
                    author: Some("Chugong".into()),
                    fingerprint: CanonicalWorkFingerprint {
                        normalized_title: "solo leveling".into(),
                        normalized_author: Some("chugong".into()),
                        external_ids: Some(WireExternalIds {
                            mal: Some(121496),
                            anilist: Some(105398),
                            ..Default::default()
                        }),
                        canonical_tags: None,
                    },
                    synopsis: None,
                    status: None,
                    release_year: None,
                    cover_url: None,
                },
                None,
            )
            .await
            .expect("resolve w2");
        assert_eq!(w1.work_id, w2.work_id);
        assert_eq!(w2.status.as_deref(), Some("completed"));
        assert_eq!(w2.release_year, Some(2018));

        // Non-destructive enrichment fills missing cover_url while keeping existing synopsis
        let enriched = store
            .enrich_work_metadata(
                &w1.work_id,
                AnilistEnrichment {
                    author: Some("Other Author".into()),
                    synopsis: Some("Should not overwrite existing synopsis".into()),
                    status: Some("ongoing".into()),
                    release_year: Some(2020),
                    cover_url: Some(
                        "https://s4.anilist.co/file/anilistcdn/media/manga/cover/large/bx105398.jpg"
                            .into(),
                    ),
                    tags: vec!["Fantasy".into()],
                    external_ids: WireExternalIds {
                        anilist: Some(105398),
                        mal: Some(121496),
                        ..Default::default()
                    },
                    aliases: vec![],
                    tracker_listings: vec![],
                    official_links: vec![],
                    ..Default::default()
                },
                None,
            )
            .await
            .expect("enrich")
            .expect("work exists");
        assert_eq!(
            enriched.synopsis.as_deref(),
            Some("An E-rank hunter awakens a hidden system.")
        );
        assert!(enriched
            .cover_url
            .as_deref()
            .unwrap()
            .starts_with("https://s4.anilist.co/"));

        // Rating must persist and return real author_handle
        let rated = store
            .rate_work(
                &w1.work_id,
                "user-sub-1",
                "galih_reader",
                RateRequest {
                    stars: 5,
                    review: Some("Masterpiece!".into()),
                },
            )
            .await
            .expect("rate")
            .expect("work exists");
        assert_eq!(rated.rating_count, 1);

        let reviews = store
            .list_reviews(&w1.work_id)
            .await
            .expect("reviews")
            .expect("work exists");
        assert_eq!(reviews.len(), 1);
        assert_eq!(reviews[0].author_handle, "galih_reader");

        // Comments must support chapter BETWEEN filtering
        store
            .add_comment(
                &w1.work_id,
                "user-sub-1",
                "galih_reader",
                PostCommentRequest {
                    chapter_number: Some(45.5),
                    body: "Arise!".into(),
                    is_spoiler: true,
                },
            )
            .await
            .expect("comment")
            .expect("work exists");

        // Sync chapter metadata and verify joined comment counts
        let synced = store
            .sync_work_chapters(
                &w1.work_id,
                vec![
                    ChapterMetadataInput {
                        chapter_number: 1.0,
                        volume_number: Some(1.0),
                        chapter_title: Some("The Weakest Hunter".into()),
                        published_at_ms: Some(1520121600000),
                    },
                    ChapterMetadataInput {
                        chapter_number: 45.5,
                        volume_number: Some(4.0),
                        chapter_title: Some("Job Change: Shadow Monarch".into()),
                        published_at_ms: Some(1546300800000),
                    },
                ],
            )
            .await
            .expect("sync chapters")
            .expect("work exists");
        assert_eq!(synced.total_chapters, 2);

        let chapters = store
            .list_work_chapters(&w1.work_id)
            .await
            .expect("list chapters")
            .expect("work exists");
        assert_eq!(chapters.len(), 2);
        assert_eq!(chapters[0].chapter_number, 45.5);
        assert_eq!(chapters[0].chapter_title, "Job Change: Shadow Monarch");
        assert_eq!(chapters[0].comment_count, 1);

        let filtered = store
            .list_comments(
                &w1.work_id,
                Some(45.5),
                CommentSort::New,
                Some("user-sub-1"),
            )
            .await
            .expect("list comments")
            .expect("work exists");
        assert_eq!(filtered.len(), 1);
        assert_eq!(filtered[0].body, "Arise!");
        assert!(filtered[0].is_own);

        let empty = store
            .list_comments(&w1.work_id, Some(99.0), CommentSort::New, None)
            .await
            .expect("list empty")
            .expect("work exists");
        assert!(empty.is_empty());

        // Search via pg_trgm % operator
        let listed = store
            .list_works(
                &crate::store::ListWorksFilter {
                    query: Some("Solo Leveling"),
                    limit: 50,
                    ..Default::default()
                },
                Some("user-sub-1"),
            )
            .await
            .expect("list works");
        assert!(listed
            .iter()
            .any(|w| w.work_id == w1.work_id && w.chapter_count == 2));

        // Verify Creators Postgres schema & queries against real Postgres
        let creators = crate::creators::CreatorBackend::postgres(store.pool());
        let asset_id = format!("ast_{}", Uuid::new_v4().simple());
        creators
            .reserve_media(&asset_id, "creator-sub-1", "image/png", 1024, 4096)
            .await
            .expect("record media");
        let series = creators
            .create_series(
                w1.work_id.clone(),
                "creator-sub-1",
                "galih_creator",
                crate::creators::CreateSeriesRequest {
                    title: "Pendekar Langit PG".into(),
                    synopsis: "Original indie series".into(),
                    lang: "id".into(),
                    status: "ongoing".into(),
                    tags: vec!["action".into()],
                    cover_asset_id: Some(asset_id.clone()),
                    support_url: Some("https://trakteer.id/galih_creator".into()),
                    is_nsfw: false,
                    original_work_attested: true,
                    visibility: "published".into(),
                },
            )
            .await
            .expect("create creator series");
        assert_eq!(
            series.support_url.as_deref(),
            Some("https://trakteer.id/galih_creator")
        );

        let follow_res = creators
            .toggle_follow_series(&series.series_id, "reader-sub-1")
            .await
            .expect("follow creator");
        assert!(follow_res.following);
        assert_eq!(follow_res.follower_count, 1);

        let ch = creators
            .create_chapter(
                &crate::store::CatalogBackend::postgres(store.clone()),
                &series.series_id,
                "creator-sub-1",
                crate::creators::CreateChapterRequest {
                    chapter_number: 1.0,
                    title: "Bab 1".into(),
                    page_asset_ids: vec![asset_id.clone()],
                    original_work_attested: true,
                    visibility: "published".into(),
                },
            )
            .await
            .expect("create chapter");
        let pages = creators
            .get_chapter_pages(&ch.chapter_id, None)
            .await
            .expect("get pages");
        assert_eq!(pages.page_urls.len(), 1);
        let detail = creators
            .get_series_detail(&series.slug, Some("reader-sub-1"))
            .await
            .expect("get detail by slug");
        assert_eq!(detail.chapters.len(), 1);
        assert_eq!(detail.series.read_count, 1);
        assert_eq!(detail.series.follower_count, 1);
        assert!(detail.series.viewer_following);
        assert_eq!(
            detail.series.support_url.as_deref(),
            Some("https://trakteer.id/galih_creator")
        );

        let listed_creators = creators
            .list_series(
                Some("Pendekar"),
                Some("id"),
                false,
                "latest",
                false,
                true,
                Some("reader-sub-1"),
            )
            .await
            .expect("list followed creator series");
        assert!(listed_creators
            .iter()
            .any(|s| s.series_id == series.series_id && s.viewer_following));

        // Verify per-user reading list table & queries against real Postgres
        let saved = store
            .upsert_user_library(
                "user-sub-1",
                &w1.work_id,
                UpsertUserLibraryRequest {
                    status: Some("reading".into()),
                    progress_chapter: Some(45.5),
                    is_favorite: Some(true),
                },
            )
            .await
            .expect("upsert user library")
            .expect("work exists");
        assert_eq!(saved.status, "reading");
        assert_eq!(saved.progress_chapter, Some(45.5));
        assert!(saved.is_favorite);

        let user_list = store
            .list_user_library("user-sub-1", Some("reading"))
            .await
            .expect("list user library");
        assert_eq!(user_list.len(), 1);
        assert_eq!(user_list[0].work.work_id, w1.work_id);

        let deleted = store
            .delete_user_library("user-sub-1", &w1.work_id)
            .await
            .expect("delete user library");
        assert!(deleted);
        let after_delete = store
            .list_user_library("user-sub-1", None)
            .await
            .expect("list after delete");
        assert!(after_delete.is_empty());

        let genres = store.list_genres(None, 20).await.expect("list genres");
        assert!(genres.iter().any(|g| g.tag == "action" && g.count >= 1));

        let ranked = store
            .list_rankings(Some("action"), None, None, 10, Some("user-sub-1"))
            .await
            .expect("list rankings");
        assert!(!ranked.is_empty());
        assert_eq!(ranked[0].rank, 1);

        // Verify AniList seeder upsert, checkpoint table, and Sports -> Football sub-genre ranking
        let seeded_id = store
            .upsert_seeded_work(AnilistEnrichment {
                canonical_title: Some("Blue Lock".to_string()),
                author: Some("Muneyuki Kaneshiro".to_string()),
                synopsis: Some("Japan seeks the ultimate striker.".to_string()),
                status: Some("ongoing".to_string()),
                release_year: Some(2018),
                cover_url: Some(
                    "https://s4.anilist.co/file/anilistcdn/media/manga/cover/large/bx106130.jpg"
                        .to_string(),
                ),
                tags: vec![
                    "Action".to_string(),
                    "Sports".to_string(),
                    "Football".to_string(),
                ],
                popularity: Some(128646),
                average_score: Some(82),
                external_ids: WireExternalIds {
                    anilist: Some(106130),
                    mal: Some(114745),
                    ..Default::default()
                },
                aliases: vec![WorkAliasRecord {
                    title: "BLUELOCK".to_string(),
                    kind: "anilist_romaji".to_string(),
                }],
                tracker_listings: vec![],
                official_links: vec![],
            })
            .await
            .expect("upsert seeded work")
            .expect("seeded work id");

        let seeded_again = store
            .upsert_seeded_work(AnilistEnrichment {
                canonical_title: Some("Blue Lock".to_string()),
                tags: vec!["Sports".to_string(), "Battle Royale".to_string()],
                popularity: Some(130000),
                average_score: Some(83),
                external_ids: WireExternalIds {
                    anilist: Some(106130),
                    ..Default::default()
                },
                ..Default::default()
            })
            .await
            .expect("re-upsert seeded work")
            .expect("deduped work id");
        assert_eq!(seeded_id, seeded_again);

        let sports_sub = store
            .list_genres(Some("sports"), 20)
            .await
            .expect("sports subgenres");
        assert!(sports_sub.iter().any(|g| g.tag == "football"));
        assert!(sports_sub.iter().any(|g| g.tag == "battle royale"));

        let top_football = store
            .list_rankings(Some("sports"), Some("football"), None, 10, None)
            .await
            .expect("top football");
        assert_eq!(top_football.len(), 1);
        assert_eq!(top_football[0].work.work_id, seeded_id);

        assert!(store
            .get_seed_slice_state("genre_sports")
            .await
            .expect("get empty slice")
            .is_none());
        store
            .save_seed_slice_progress("genre_sports", 1, 50, false)
            .await
            .expect("save page 1");
        let mid = store
            .get_seed_slice_state("genre_sports")
            .await
            .expect("get mid slice")
            .expect("slice exists");
        assert_eq!(mid.0, 1);
        assert!(mid.1.is_none());
        store
            .save_seed_slice_progress("genre_sports", 2, 50, true)
            .await
            .expect("save page 2 complete");
        let done = store
            .get_seed_slice_state("genre_sports")
            .await
            .expect("get done slice")
            .expect("slice exists");
        assert_eq!(done.0, 2);
        assert!(done.1.is_some());

        // Verify get_work_details executes cleanly against real PostgreSQL (no text = text[] error)
        let details = store
            .get_work_details(&seeded_id)
            .await
            .expect("get_work_details")
            .expect("details exist");
        assert_eq!(details.work_id, seeded_id);
        assert!(details.aliases.iter().any(|a| a.title == "BLUELOCK"));
        assert!(!details.similar_works.is_empty());
    }
}
