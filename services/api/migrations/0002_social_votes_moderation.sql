-- Social v2: comment votes (Top Comments), soft-delete, and anti-spam reporting
ALTER TABLE work_comments ADD COLUMN IF NOT EXISTS deleted_at_ms BIGINT;
ALTER TABLE work_comments ADD COLUMN IF NOT EXISTS hidden_at_ms BIGINT;

CREATE INDEX IF NOT EXISTS idx_work_comments_visible
    ON work_comments (work_id, chapter_number, created_at_ms DESC)
    WHERE deleted_at_ms IS NULL AND hidden_at_ms IS NULL;

CREATE TABLE IF NOT EXISTS comment_votes (
    comment_id TEXT NOT NULL REFERENCES work_comments(id) ON DELETE CASCADE,
    user_sub TEXT NOT NULL,
    created_at_ms BIGINT NOT NULL,
    PRIMARY KEY (comment_id, user_sub)
);

CREATE INDEX IF NOT EXISTS idx_comment_votes_comment
    ON comment_votes (comment_id);

CREATE TABLE IF NOT EXISTS comment_reports (
    comment_id TEXT NOT NULL REFERENCES work_comments(id) ON DELETE CASCADE,
    reporter_sub TEXT NOT NULL,
    reason TEXT NOT NULL DEFAULT 'spam',
    created_at_ms BIGINT NOT NULL,
    PRIMARY KEY (comment_id, reporter_sub)
);

CREATE INDEX IF NOT EXISTS idx_comment_reports_comment
    ON comment_reports (comment_id);
