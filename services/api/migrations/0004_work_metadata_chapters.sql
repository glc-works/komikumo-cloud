-- Canonical work metadata (synopsis, status, year, cover) and self-building chapter index (metadata only, zero image hosting)

ALTER TABLE canonical_works ADD COLUMN IF NOT EXISTS author TEXT;
ALTER TABLE canonical_works ADD COLUMN IF NOT EXISTS synopsis TEXT;
ALTER TABLE canonical_works ADD COLUMN IF NOT EXISTS status TEXT;
ALTER TABLE canonical_works ADD COLUMN IF NOT EXISTS release_year SMALLINT;
ALTER TABLE canonical_works ADD COLUMN IF NOT EXISTS cover_url TEXT;

CREATE TABLE IF NOT EXISTS work_chapters (
    work_id TEXT NOT NULL REFERENCES canonical_works(work_id) ON DELETE CASCADE,
    chapter_number DOUBLE PRECISION NOT NULL,
    volume_number DOUBLE PRECISION,
    chapter_title TEXT NOT NULL DEFAULT '',
    published_at_ms BIGINT,
    updated_at_ms BIGINT NOT NULL,
    PRIMARY KEY (work_id, chapter_number)
);

CREATE INDEX IF NOT EXISTS idx_work_chapters_work_num
    ON work_chapters (work_id, chapter_number DESC);
