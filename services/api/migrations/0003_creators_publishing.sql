-- MSync Creators: Original / indie self-publishing schema (creator-attested original works + DMCA reporting)

CREATE TABLE IF NOT EXISTS creator_media (
    asset_id TEXT PRIMARY KEY,
    owner_sub TEXT NOT NULL,
    content_type TEXT NOT NULL,
    size_bytes BIGINT NOT NULL,
    created_at_ms BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_creator_media_owner
    ON creator_media (owner_sub, created_at_ms DESC);

CREATE TABLE IF NOT EXISTS creator_series (
    series_id TEXT PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    work_id TEXT NOT NULL REFERENCES canonical_works(work_id) ON DELETE CASCADE,
    owner_sub TEXT NOT NULL,
    author_handle TEXT NOT NULL,
    title TEXT NOT NULL,
    synopsis TEXT NOT NULL DEFAULT '',
    lang TEXT NOT NULL DEFAULT 'id',
    status TEXT NOT NULL DEFAULT 'ongoing' CHECK (status IN ('ongoing', 'completed', 'hiatus')),
    tags TEXT[] NOT NULL DEFAULT '{}',
    cover_asset_id TEXT REFERENCES creator_media(asset_id) ON DELETE SET NULL,
    is_nsfw BOOLEAN NOT NULL DEFAULT FALSE,
    original_work_attested BOOLEAN NOT NULL DEFAULT TRUE,
    visibility TEXT NOT NULL DEFAULT 'published' CHECK (visibility IN ('draft', 'published', 'taken_down')),
    report_count INTEGER NOT NULL DEFAULT 0,
    read_count BIGINT NOT NULL DEFAULT 0,
    created_at_ms BIGINT NOT NULL,
    updated_at_ms BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_creator_series_visibility_updated
    ON creator_series (visibility, is_nsfw, updated_at_ms DESC);
CREATE INDEX IF NOT EXISTS idx_creator_series_owner
    ON creator_series (owner_sub, updated_at_ms DESC);

CREATE TABLE IF NOT EXISTS creator_chapters (
    chapter_id TEXT PRIMARY KEY,
    series_id TEXT NOT NULL REFERENCES creator_series(series_id) ON DELETE CASCADE,
    chapter_number DOUBLE PRECISION NOT NULL,
    title TEXT NOT NULL,
    page_asset_ids TEXT[] NOT NULL DEFAULT '{}',
    page_count INTEGER NOT NULL DEFAULT 0,
    visibility TEXT NOT NULL DEFAULT 'published' CHECK (visibility IN ('draft', 'published', 'taken_down')),
    created_at_ms BIGINT NOT NULL,
    updated_at_ms BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_creator_chapters_series_num
    ON creator_chapters (series_id, chapter_number DESC, created_at_ms DESC);

CREATE TABLE IF NOT EXISTS creator_reports (
    series_id TEXT NOT NULL REFERENCES creator_series(series_id) ON DELETE CASCADE,
    reporter_sub TEXT NOT NULL,
    reason TEXT NOT NULL DEFAULT '',
    created_at_ms BIGINT NOT NULL,
    PRIMARY KEY (series_id, reporter_sub)
);
