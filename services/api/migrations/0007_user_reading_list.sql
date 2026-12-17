-- Per-user personal reading list (status, chapter progress, favorite) synced to
-- the unified MSync web hub (`msync.glcode.id/library`) and client apps.

CREATE TABLE IF NOT EXISTS user_reading_list (
    user_sub TEXT NOT NULL,
    work_id TEXT NOT NULL REFERENCES canonical_works(work_id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'plan_to_read',
    progress_chapter DOUBLE PRECISION,
    is_favorite BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at_ms BIGINT NOT NULL,
    PRIMARY KEY (user_sub, work_id)
);

CREATE INDEX IF NOT EXISTS idx_user_reading_list_user
    ON user_reading_list (user_sub, updated_at_ms DESC);
