-- Rich multilingual aliases, external tracker listings, official publisher links,
-- and non-URL source availability signals for smart client-side migration.

ALTER TABLE work_aliases
    ADD COLUMN IF NOT EXISTS source_kind TEXT NOT NULL DEFAULT 'community';

CREATE TABLE IF NOT EXISTS work_tracker_listings (
    work_id TEXT NOT NULL REFERENCES canonical_works(work_id) ON DELETE CASCADE,
    tracker TEXT NOT NULL,
    remote_id TEXT NOT NULL,
    listed_title TEXT NOT NULL DEFAULT '',
    url TEXT,
    updated_at_ms BIGINT NOT NULL,
    PRIMARY KEY (work_id, tracker)
);

CREATE TABLE IF NOT EXISTS work_official_links (
    work_id TEXT NOT NULL REFERENCES canonical_works(work_id) ON DELETE CASCADE,
    site TEXT NOT NULL,
    url TEXT NOT NULL,
    lang TEXT,
    updated_at_ms BIGINT NOT NULL,
    PRIMARY KEY (work_id, url)
);

-- Stores ONLY opaque source IDs (e.g. mihon:<id> or msync:<pluginId>), language, and latest chapter number.
-- Never stores or serves external scanlator URLs or chapter links.
CREATE TABLE IF NOT EXISTS work_source_availability (
    work_id TEXT NOT NULL REFERENCES canonical_works(work_id) ON DELETE CASCADE,
    source_key TEXT NOT NULL,
    lang TEXT NOT NULL DEFAULT 'unknown',
    latest_chapter DOUBLE PRECISION,
    report_count BIGINT NOT NULL DEFAULT 1,
    updated_at_ms BIGINT NOT NULL,
    PRIMARY KEY (work_id, source_key)
);

CREATE INDEX IF NOT EXISTS idx_work_source_availability_work
    ON work_source_availability (work_id, report_count DESC, latest_chapter DESC NULLS LAST);
