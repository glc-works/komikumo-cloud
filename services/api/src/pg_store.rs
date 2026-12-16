use sqlx::{PgPool, Row};
use uuid::Uuid;

use crate::anilist::AnilistEnrichment;
use crate::models::{
    CatalogStatsResponse, ChapterCommentCount, ChapterMetadataInput, CommentRecord, CommentSort,
    CommentVoteResponse, PostCommentRequest, RateRequest, ReportCommentResponse, ReviewRecord,
    SyncChaptersResponse, UpdateWorkMetadataRequest, WireExternalIds, WorkChapterMetadata,
    WorkResolveRequest, WorkSummary,
};
use crate::normalize::normalize_text;
use crate::store::{
    is_self_hosted_cover_url, sanitize_author, sanitize_chapter_number, sanitize_chapter_title,
    sanitize_cover_url, sanitize_published_at, sanitize_release_year, sanitize_status,
    sanitize_synopsis, sanitize_tags, should_upgrade_cover, DeleteCommentOutcome,
    AUTO_HIDE_REPORT_THRESHOLD, MAX_CHAPTER_SYNC_BATCH, MAX_COMMENT_CHARS,
};

const MIGRATION_0001: &str = include_str!("../migrations/0001_initial_catalog_social.sql");
const MIGRATION_0002: &str = include_str!("../migrations/0002_social_votes_moderation.sql");
const MIGRATION_0003: &str = include_str!("../migrations/0003_creators_publishing.sql");
const MIGRATION_0004: &str = include_str!("../migrations/0004_work_metadata_chapters.sql");
const MIGRATION_0005: &str = include_str!("../migrations/0005_creator_follows_support.sql");

#[derive(Clone)]
pub struct PgCatalogStore {
    pool: PgPool,
}

impl PgCatalogStore {
    pub async fn connect(database_url: &str) -> Result<Self, sqlx::Error> {
        let pool = PgPool::connect(database_url).await?;
        sqlx::raw_sql(MIGRATION_0001).execute(&pool).await?;
        sqlx::raw_sql(MIGRATION_0002).execute(&pool).await?;
        sqlx::raw_sql(MIGRATION_0003).execute(&pool).await?;
        sqlx::raw_sql(MIGRATION_0004).execute(&pool).await?;
        sqlx::raw_sql(MIGRATION_0005).execute(&pool).await?;
        Ok(Self { pool })
    }

    pub fn pool(&self) -> PgPool {
        self.pool.clone()
    }

    pub async fn resolve_or_create(
        &self,
        req: WorkResolveRequest,
        viewer_sub: Option<&str>,
    ) -> Result<WorkSummary, sqlx::Error> {
        let mut last_err = None;
        for attempt in 0..2 {
            match self.resolve_or_create_tx(&req).await {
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

    async fn resolve_or_create_tx(&self, req: &WorkResolveRequest) -> Result<String, sqlx::Error> {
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
        let incoming = req.fingerprint.external_ids.clone().unwrap_or_default();
        let clean_author = sanitize_author(req.author.as_deref());
        let clean_synopsis = sanitize_synopsis(req.synopsis.as_deref());
        let clean_status = sanitize_status(req.status.as_deref());
        let clean_year = sanitize_release_year(req.release_year);
        let clean_cover = sanitize_cover_url(req.cover_url.as_deref());
        let clean_tags = sanitize_tags(req.fingerprint.canonical_tags.as_deref());

        let mut tx = self.pool.begin().await?;

        // 1. Exact external tracker ID match
        let matched_by_id: Option<String> = sqlx::query_scalar(
            r#"
            SELECT work_id FROM canonical_works
            WHERE ($1::BIGINT IS NOT NULL AND mal_id = $1)
               OR ($2::BIGINT IS NOT NULL AND anilist_id = $2)
               OR ($3::BIGINT IS NOT NULL AND kitsu_id = $3)
               OR ($4::TEXT IS NOT NULL AND mangadex_id = $4)
               OR ($5::TEXT IS NOT NULL AND mangaupdates_id = $5)
            LIMIT 1
            "#,
        )
        .bind(incoming.mal)
        .bind(incoming.anilist)
        .bind(incoming.kitsu)
        .bind(incoming.mangadex.as_deref())
        .bind(incoming.mangaupdates.as_deref())
        .fetch_optional(&mut *tx)
        .await?;

        // 2. Exact normalized title or alias match
        let matched_by_exact = if matched_by_id.is_some() {
            matched_by_id
        } else {
            sqlx::query_scalar(
                r#"
                SELECT work_id FROM canonical_works WHERE normalized_title = $1
                UNION
                SELECT work_id FROM work_aliases WHERE normalized_alias = $1
                LIMIT 1
                "#,
            )
            .bind(&norm_title)
            .fetch_optional(&mut *tx)
            .await?
        };

        // 3. pg_trgm similarity match (>= 0.84, or >= 0.72 with matching author)
        let matched_id = if matched_by_exact.is_some() {
            matched_by_exact
        } else {
            sqlx::query_scalar(
                r#"
                SELECT work_id
                FROM canonical_works
                WHERE normalized_title % $1
                  AND similarity(normalized_title, $1) >= CASE
                    WHEN $2::TEXT IS NOT NULL AND normalized_author = $2 THEN 0.72
                    ELSE 0.84
                END
                ORDER BY similarity(normalized_title, $1) DESC
                LIMIT 1
                "#,
            )
            .bind(&norm_title)
            .bind(norm_author.as_deref())
            .fetch_optional(&mut *tx)
            .await?
        };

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
                    canonical_tags, created_at_ms, updated_at_ms
                )
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $16)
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
            .execute(&mut *tx)
            .await?;
            new_id
        };

        tx.commit().await?;
        Ok(work_id)
    }

    pub async fn list_works(
        &self,
        query: Option<&str>,
        viewer_sub: Option<&str>,
        limit: usize,
        offset: usize,
    ) -> Result<Vec<WorkSummary>, sqlx::Error> {
        let norm_q = query.map(normalize_text).filter(|q| !q.is_empty());
        let limit_i64 = (limit.clamp(1, 200)) as i64;
        let offset_i64 = offset as i64;
        let rows = if let Some(q) = norm_q {
            sqlx::query(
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
                    (SELECT r2.stars FROM work_ratings r2 WHERE r2.work_id = w.work_id AND r2.user_sub = $2) AS user_rating,
                    (SELECT COUNT(*)::bigint FROM work_chapters wc WHERE wc.work_id = w.work_id) AS chapter_count,
                    (SELECT MAX(wc.chapter_number) FROM work_chapters wc WHERE wc.work_id = w.work_id) AS latest_chapter
                FROM canonical_works w
                LEFT JOIN work_ratings r ON r.work_id = w.work_id
                WHERE w.normalized_title LIKE '%' || $1 || '%'
                   OR (w.normalized_title % $1 AND similarity(w.normalized_title, $1) >= 0.35)
                   OR EXISTS (
                       SELECT 1 FROM work_aliases a
                       WHERE a.work_id = w.work_id AND a.normalized_alias LIKE '%' || $1 || '%'
                   )
                GROUP BY w.work_id, w.canonical_title, w.author, w.synopsis, w.status, w.release_year, w.cover_url, w.canonical_tags, w.mal_id, w.anilist_id, w.kitsu_id, w.mangadex_id, w.mangaupdates_id
                ORDER BY similarity(w.normalized_title, $1) DESC, rating_count DESC, w.work_id ASC
                LIMIT $3 OFFSET $4
                "#,
            )
            .bind(&q)
            .bind(viewer_sub)
            .bind(limit_i64)
            .bind(offset_i64)
            .fetch_all(&self.pool)
            .await?
        } else {
            sqlx::query(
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
                    (SELECT r2.stars FROM work_ratings r2 WHERE r2.work_id = w.work_id AND r2.user_sub = $1) AS user_rating,
                    (SELECT COUNT(*)::bigint FROM work_chapters wc WHERE wc.work_id = w.work_id) AS chapter_count,
                    (SELECT MAX(wc.chapter_number) FROM work_chapters wc WHERE wc.work_id = w.work_id) AS latest_chapter
                FROM canonical_works w
                LEFT JOIN work_ratings r ON r.work_id = w.work_id
                GROUP BY w.work_id, w.canonical_title, w.author, w.synopsis, w.status, w.release_year, w.cover_url, w.canonical_tags, w.mal_id, w.anilist_id, w.kitsu_id, w.mangadex_id, w.mangaupdates_id
                ORDER BY rating_count DESC, w.updated_at_ms DESC, w.work_id ASC
                LIMIT $2 OFFSET $3
                "#,
            )
            .bind(viewer_sub)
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
                COALESCE(ROUND(AVG(r.stars)::numeric, 1)::float8, 0.0) AS average_rating,
                COUNT(DISTINCT r.user_sub)::bigint AS rating_count,
                (SELECT COUNT(*)::bigint FROM work_comments c WHERE c.work_id = w.work_id AND c.deleted_at_ms IS NULL AND c.hidden_at_ms IS NULL) AS comment_count,
                (SELECT r2.stars FROM work_ratings r2 WHERE r2.work_id = w.work_id AND r2.user_sub = $2) AS user_rating,
                (SELECT COUNT(*)::bigint FROM work_chapters wc WHERE wc.work_id = w.work_id) AS chapter_count,
                (SELECT MAX(wc.chapter_number) FROM work_chapters wc WHERE wc.work_id = w.work_id) AS latest_chapter
            FROM canonical_works w
            LEFT JOIN work_ratings r ON r.work_id = w.work_id
            WHERE w.work_id = $1
            GROUP BY w.work_id, w.canonical_title, w.author, w.synopsis, w.status, w.release_year, w.cover_url, w.canonical_tags, w.mal_id, w.anilist_id, w.kitsu_id, w.mangadex_id, w.mangaupdates_id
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
        let mut synced_count = 0usize;

        for item in chapters.into_iter().take(MAX_CHAPTER_SYNC_BATCH) {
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
                        WHEN EXCLUDED.chapter_title <> '' AND (work_chapters.chapter_title = '' OR length(EXCLUDED.chapter_title) > length(work_chapters.chapter_title))
                            THEN EXCLUDED.chapter_title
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
            .execute(&mut *tx)
            .await?;
            synced_count += 1;
        }

        if synced_count > 0 {
            sqlx::query("UPDATE canonical_works SET updated_at_ms = $2 WHERE work_id = $1")
                .bind(work_id)
                .bind(now)
                .execute(&mut *tx)
                .await?;
        }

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
        let existing: Option<(Option<String>,)> =
            sqlx::query_as("SELECT cover_url FROM canonical_works WHERE work_id = $1")
                .bind(work_id)
                .fetch_optional(&self.pool)
                .await?;
        let Some((existing_cover,)) = existing else {
            return Ok(None);
        };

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
        let tags = sanitize_tags(Some(&enrichment.tags));
        let now = now_ms();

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
                    WHEN cardinality(canonical_tags) = 0 AND cardinality($10::TEXT[]) > 0 THEN $10
                    ELSE canonical_tags
                END,
                updated_at_ms = $11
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
        .bind(&tags)
        .bind(now)
        .execute(&self.pool)
        .await?;

        self.get_work(work_id, viewer_sub).await
    }

    pub async fn list_works_needing_cover_mirror(
        &self,
        limit: usize,
    ) -> Result<Vec<(String, String, Option<String>)>, sqlx::Error> {
        let rows: Vec<(String, String, Option<String>)> = sqlx::query_as(
            r#"
            SELECT work_id, canonical_title, cover_url
            FROM canonical_works
            WHERE cover_url IS NULL
               OR (
                   cover_url NOT LIKE '/v1/media/covers/%'
                   AND cover_url NOT LIKE '/v1/creators/media/%'
                   AND cover_url NOT LIKE '/assets/%'
               )
            ORDER BY updated_at_ms DESC, work_id ASC
            LIMIT $1
            "#,
        )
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
        Ok(CatalogStatsResponse {
            work_count: work_count.max(0) as usize,
            rating_count: rating_count.max(0) as usize,
            comment_count: comment_count.max(0) as usize,
            storage_backend: "postgres".to_string(),
        })
    }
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
mod pg_tests {
    use super::*;
    use crate::models::{CanonicalWorkFingerprint, WireExternalIds};

    #[tokio::test]
    async fn pg_store_end_to_end_resolve_rate_author_handle_and_chapter_comments() {
        let Ok(url) = std::env::var("TEST_DATABASE_URL") else {
            return;
        };
        let store = PgCatalogStore::connect(&url)
            .await
            .expect("connect test postgres");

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
            .list_works(Some("Solo Leveling"), Some("user-sub-1"), 50, 0)
            .await
            .expect("list works");
        assert!(listed
            .iter()
            .any(|w| w.work_id == w1.work_id && w.chapter_count == 2));

        // Verify Creators Postgres schema & queries against real Postgres
        let creators = crate::creators::CreatorBackend::postgres(store.pool());
        let asset_id = format!("ast_{}", Uuid::new_v4().simple());
        creators
            .record_media(&asset_id, "creator-sub-1", "image/png", 1024)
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
    }
}
