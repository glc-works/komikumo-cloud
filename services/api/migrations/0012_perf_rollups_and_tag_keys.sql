-- Wave 2 performance migration:
-- 1. Normalized `canonical_tag_keys` column + GIN index so tag/format filters use index scans
--    instead of per-row `unnest(canonical_tags)` sequential scans.
-- 2. Trigger-maintained `work_stats` rollup table eliminating 9-11 correlated scalar subqueries
--    per row in `list_works`, `get_work`, and `list_rankings`.

CREATE OR REPLACE FUNCTION msync_normalize_tag_keys(tags TEXT[])
RETURNS TEXT[]
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT COALESCE(
        ARRAY(
            SELECT DISTINCT regexp_replace(
                replace(replace(lower(trim(t)), '-', ' '), '_', ' '),
                '\s+',
                ' ',
                'g'
            )
            FROM unnest(COALESCE(tags, '{}')) AS t
            WHERE trim(t) <> ''
        ),
        '{}'
    );
$$;

ALTER TABLE canonical_works
    ADD COLUMN IF NOT EXISTS canonical_tag_keys TEXT[] NOT NULL DEFAULT '{}';

UPDATE canonical_works
SET canonical_tag_keys = msync_normalize_tag_keys(canonical_tags)
WHERE cardinality(canonical_tags) > 0
  AND cardinality(canonical_tag_keys) = 0;

CREATE INDEX IF NOT EXISTS idx_canonical_works_tag_keys_gin
    ON canonical_works USING GIN (canonical_tag_keys);

CREATE OR REPLACE FUNCTION msync_sync_canonical_tag_keys()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.canonical_tag_keys := msync_normalize_tag_keys(NEW.canonical_tags);
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_canonical_works_sync_tag_keys ON canonical_works;
CREATE TRIGGER trg_canonical_works_sync_tag_keys
    BEFORE INSERT OR UPDATE OF canonical_tags ON canonical_works
    FOR EACH ROW
    EXECUTE FUNCTION msync_sync_canonical_tag_keys();

CREATE TABLE IF NOT EXISTS work_stats (
    work_id TEXT PRIMARY KEY REFERENCES canonical_works(work_id) ON DELETE CASCADE,
    rating_count BIGINT NOT NULL DEFAULT 0,
    rating_sum BIGINT NOT NULL DEFAULT 0,
    comment_count BIGINT NOT NULL DEFAULT 0,
    chapter_count BIGINT NOT NULL DEFAULT 0,
    latest_chapter DOUBLE PRECISION,
    reader_count BIGINT NOT NULL DEFAULT 0,
    favorite_reader_count BIGINT NOT NULL DEFAULT 0,
    source_count BIGINT NOT NULL DEFAULT 0,
    source_report_sum BIGINT NOT NULL DEFAULT 0
);

CREATE OR REPLACE FUNCTION msync_refresh_work_stats(p_work_ids TEXT[])
RETURNS VOID
LANGUAGE plpgsql
AS $$
BEGIN
    IF p_work_ids IS NULL OR cardinality(p_work_ids) = 0 THEN
        RETURN;
    END IF;

    INSERT INTO work_stats (
        work_id,
        rating_count,
        rating_sum,
        comment_count,
        chapter_count,
        latest_chapter,
        reader_count,
        favorite_reader_count,
        source_count,
        source_report_sum
    )
    SELECT
        w.work_id,
        COALESCE(r.rating_count, 0),
        COALESCE(r.rating_sum, 0),
        COALESCE(c.comment_count, 0),
        COALESCE(ch.chapter_count, 0),
        ch.latest_chapter,
        COALESCE(rl.reader_count, 0),
        COALESCE(rl.favorite_reader_count, 0),
        COALESCE(sa.source_count, 0),
        COALESCE(sa.source_report_sum, 0)
    FROM canonical_works w
    LEFT JOIN (
        SELECT work_id, COUNT(*)::bigint AS rating_count, COALESCE(SUM(stars), 0)::bigint AS rating_sum
        FROM work_ratings
        WHERE work_id = ANY(p_work_ids)
        GROUP BY work_id
    ) r ON r.work_id = w.work_id
    LEFT JOIN (
        SELECT work_id, COUNT(*)::bigint AS comment_count
        FROM work_comments
        WHERE work_id = ANY(p_work_ids)
          AND deleted_at_ms IS NULL
          AND hidden_at_ms IS NULL
        GROUP BY work_id
    ) c ON c.work_id = w.work_id
    LEFT JOIN (
        SELECT work_id, COUNT(*)::bigint AS chapter_count, MAX(chapter_number) AS latest_chapter
        FROM work_chapters
        WHERE work_id = ANY(p_work_ids)
        GROUP BY work_id
    ) ch ON ch.work_id = w.work_id
    LEFT JOIN (
        SELECT
            work_id,
            COUNT(*)::bigint AS reader_count,
            COUNT(*) FILTER (WHERE is_favorite = TRUE)::bigint AS favorite_reader_count
        FROM user_reading_list
        WHERE work_id = ANY(p_work_ids)
        GROUP BY work_id
    ) rl ON rl.work_id = w.work_id
    LEFT JOIN (
        SELECT
            work_id,
            COUNT(*)::bigint AS source_count,
            COALESCE(SUM(report_count), 0)::bigint AS source_report_sum
        FROM work_source_availability
        WHERE work_id = ANY(p_work_ids)
        GROUP BY work_id
    ) sa ON sa.work_id = w.work_id
    WHERE w.work_id = ANY(p_work_ids)
    ON CONFLICT (work_id) DO UPDATE SET
        rating_count = EXCLUDED.rating_count,
        rating_sum = EXCLUDED.rating_sum,
        comment_count = EXCLUDED.comment_count,
        chapter_count = EXCLUDED.chapter_count,
        latest_chapter = EXCLUDED.latest_chapter,
        reader_count = EXCLUDED.reader_count,
        favorite_reader_count = EXCLUDED.favorite_reader_count,
        source_count = EXCLUDED.source_count,
        source_report_sum = EXCLUDED.source_report_sum;
END;
$$;

CREATE OR REPLACE FUNCTION msync_init_work_stats()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    INSERT INTO work_stats (work_id)
    VALUES (NEW.work_id)
    ON CONFLICT (work_id) DO NOTHING;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_canonical_works_init_stats ON canonical_works;
CREATE TRIGGER trg_canonical_works_init_stats
    AFTER INSERT ON canonical_works
    FOR EACH ROW
    EXECUTE FUNCTION msync_init_work_stats();

CREATE OR REPLACE FUNCTION msync_stats_after_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    ids TEXT[];
BEGIN
    SELECT ARRAY(SELECT DISTINCT work_id FROM new_rows) INTO ids;
    PERFORM msync_refresh_work_stats(ids);
    RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION msync_stats_after_update()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    ids TEXT[];
BEGIN
    SELECT ARRAY(
        SELECT DISTINCT work_id FROM (
            SELECT work_id FROM new_rows
            UNION
            SELECT work_id FROM old_rows
        ) u
    ) INTO ids;
    PERFORM msync_refresh_work_stats(ids);
    RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION msync_stats_after_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    ids TEXT[];
BEGIN
    SELECT ARRAY(SELECT DISTINCT work_id FROM old_rows) INTO ids;
    PERFORM msync_refresh_work_stats(ids);
    RETURN NULL;
END;
$$;

-- work_ratings triggers
DROP TRIGGER IF EXISTS trg_work_ratings_stats_ins ON work_ratings;
CREATE TRIGGER trg_work_ratings_stats_ins
    AFTER INSERT ON work_ratings
    REFERENCING NEW TABLE AS new_rows
    FOR EACH STATEMENT
    EXECUTE FUNCTION msync_stats_after_insert();

DROP TRIGGER IF EXISTS trg_work_ratings_stats_upd ON work_ratings;
CREATE TRIGGER trg_work_ratings_stats_upd
    AFTER UPDATE ON work_ratings
    REFERENCING NEW TABLE AS new_rows OLD TABLE AS old_rows
    FOR EACH STATEMENT
    EXECUTE FUNCTION msync_stats_after_update();

DROP TRIGGER IF EXISTS trg_work_ratings_stats_del ON work_ratings;
CREATE TRIGGER trg_work_ratings_stats_del
    AFTER DELETE ON work_ratings
    REFERENCING OLD TABLE AS old_rows
    FOR EACH STATEMENT
    EXECUTE FUNCTION msync_stats_after_delete();

-- work_comments triggers
DROP TRIGGER IF EXISTS trg_work_comments_stats_ins ON work_comments;
CREATE TRIGGER trg_work_comments_stats_ins
    AFTER INSERT ON work_comments
    REFERENCING NEW TABLE AS new_rows
    FOR EACH STATEMENT
    EXECUTE FUNCTION msync_stats_after_insert();

DROP TRIGGER IF EXISTS trg_work_comments_stats_upd ON work_comments;
CREATE TRIGGER trg_work_comments_stats_upd
    AFTER UPDATE ON work_comments
    REFERENCING NEW TABLE AS new_rows OLD TABLE AS old_rows
    FOR EACH STATEMENT
    EXECUTE FUNCTION msync_stats_after_update();

DROP TRIGGER IF EXISTS trg_work_comments_stats_del ON work_comments;
CREATE TRIGGER trg_work_comments_stats_del
    AFTER DELETE ON work_comments
    REFERENCING OLD TABLE AS old_rows
    FOR EACH STATEMENT
    EXECUTE FUNCTION msync_stats_after_delete();

-- work_chapters triggers
DROP TRIGGER IF EXISTS trg_work_chapters_stats_ins ON work_chapters;
CREATE TRIGGER trg_work_chapters_stats_ins
    AFTER INSERT ON work_chapters
    REFERENCING NEW TABLE AS new_rows
    FOR EACH STATEMENT
    EXECUTE FUNCTION msync_stats_after_insert();

DROP TRIGGER IF EXISTS trg_work_chapters_stats_upd ON work_chapters;
CREATE TRIGGER trg_work_chapters_stats_upd
    AFTER UPDATE ON work_chapters
    REFERENCING NEW TABLE AS new_rows OLD TABLE AS old_rows
    FOR EACH STATEMENT
    EXECUTE FUNCTION msync_stats_after_update();

DROP TRIGGER IF EXISTS trg_work_chapters_stats_del ON work_chapters;
CREATE TRIGGER trg_work_chapters_stats_del
    AFTER DELETE ON work_chapters
    REFERENCING OLD TABLE AS old_rows
    FOR EACH STATEMENT
    EXECUTE FUNCTION msync_stats_after_delete();

-- user_reading_list triggers
DROP TRIGGER IF EXISTS trg_user_reading_list_stats_ins ON user_reading_list;
CREATE TRIGGER trg_user_reading_list_stats_ins
    AFTER INSERT ON user_reading_list
    REFERENCING NEW TABLE AS new_rows
    FOR EACH STATEMENT
    EXECUTE FUNCTION msync_stats_after_insert();

DROP TRIGGER IF EXISTS trg_user_reading_list_stats_upd ON user_reading_list;
CREATE TRIGGER trg_user_reading_list_stats_upd
    AFTER UPDATE ON user_reading_list
    REFERENCING NEW TABLE AS new_rows OLD TABLE AS old_rows
    FOR EACH STATEMENT
    EXECUTE FUNCTION msync_stats_after_update();

DROP TRIGGER IF EXISTS trg_user_reading_list_stats_del ON user_reading_list;
CREATE TRIGGER trg_user_reading_list_stats_del
    AFTER DELETE ON user_reading_list
    REFERENCING OLD TABLE AS old_rows
    FOR EACH STATEMENT
    EXECUTE FUNCTION msync_stats_after_delete();

-- work_source_availability triggers
DROP TRIGGER IF EXISTS trg_work_source_availability_stats_ins ON work_source_availability;
CREATE TRIGGER trg_work_source_availability_stats_ins
    AFTER INSERT ON work_source_availability
    REFERENCING NEW TABLE AS new_rows
    FOR EACH STATEMENT
    EXECUTE FUNCTION msync_stats_after_insert();

DROP TRIGGER IF EXISTS trg_work_source_availability_stats_upd ON work_source_availability;
CREATE TRIGGER trg_work_source_availability_stats_upd
    AFTER UPDATE ON work_source_availability
    REFERENCING NEW TABLE AS new_rows OLD TABLE AS old_rows
    FOR EACH STATEMENT
    EXECUTE FUNCTION msync_stats_after_update();

DROP TRIGGER IF EXISTS trg_work_source_availability_stats_del ON work_source_availability;
CREATE TRIGGER trg_work_source_availability_stats_del
    AFTER DELETE ON work_source_availability
    REFERENCING OLD TABLE AS old_rows
    FOR EACH STATEMENT
    EXECUTE FUNCTION msync_stats_after_delete();

-- Idempotent one-time backfill for any existing works missing a work_stats row.
DO $$
DECLARE
    missing_ids TEXT[];
BEGIN
    SELECT ARRAY(
        SELECT w.work_id
        FROM canonical_works w
        LEFT JOIN work_stats s ON s.work_id = w.work_id
        WHERE s.work_id IS NULL
    ) INTO missing_ids;
    IF missing_ids IS NOT NULL AND cardinality(missing_ids) > 0 THEN
        PERFORM msync_refresh_work_stats(missing_ids);
    END IF;
END;
$$;
