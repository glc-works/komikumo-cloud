-- Performance indexes for user reading list lookups by work_id and catalog filtering/sorting.

CREATE INDEX IF NOT EXISTS idx_user_reading_list_work_id
    ON user_reading_list (work_id);

CREATE INDEX IF NOT EXISTS idx_canonical_works_updated_at
    ON canonical_works (updated_at_ms DESC);

CREATE INDEX IF NOT EXISTS idx_canonical_works_status
    ON canonical_works (status)
    WHERE status IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_canonical_works_release_year
    ON canonical_works (release_year)
    WHERE release_year IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_canonical_works_tags_gin
    ON canonical_works USING GIN (canonical_tags);
