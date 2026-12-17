-- Persist AniList discovery signals and resumable catalog seeder checkpoints.
ALTER TABLE canonical_works
    ADD COLUMN IF NOT EXISTS anilist_popularity INTEGER;

ALTER TABLE canonical_works
    ADD COLUMN IF NOT EXISTS anilist_score SMALLINT;

CREATE INDEX IF NOT EXISTS idx_canonical_works_anilist_popularity
    ON canonical_works (anilist_popularity DESC NULLS LAST);

CREATE TABLE IF NOT EXISTS catalog_seed_state (
    slice_key TEXT PRIMARY KEY,
    last_page INTEGER NOT NULL DEFAULT 0,
    seeded_count INTEGER NOT NULL DEFAULT 0,
    completed_at_ms BIGINT,
    updated_at_ms BIGINT NOT NULL
);
