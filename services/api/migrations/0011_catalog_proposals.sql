-- Catalog submissions that wait for an admin: everything sent without sign-in, and signed-in
-- submissions whose title and external IDs point at different works.

CREATE TABLE IF NOT EXISTS catalog_proposals (
    id TEXT PRIMARY KEY,
    -- NULL when the title is not in the catalog yet.
    work_id TEXT REFERENCES canonical_works(work_id) ON DELETE CASCADE,
    dedupe_key TEXT NOT NULL UNIQUE,
    payload JSONB NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'rejected')),
    submit_count BIGINT NOT NULL DEFAULT 1,
    created_at_ms BIGINT NOT NULL,
    updated_at_ms BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_catalog_proposals_pending
    ON catalog_proposals (submit_count DESC, created_at_ms DESC)
    WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_catalog_proposals_work
    ON catalog_proposals (work_id);
