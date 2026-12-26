-- Apps and shared links keep the ID of a work that was merged into another one.

CREATE TABLE IF NOT EXISTS work_redirects (
    old_work_id TEXT PRIMARY KEY,
    work_id TEXT NOT NULL REFERENCES canonical_works(work_id) ON DELETE CASCADE,
    created_at_ms BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_work_redirects_work
    ON work_redirects (work_id);
