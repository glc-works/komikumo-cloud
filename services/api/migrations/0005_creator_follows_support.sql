-- Creator support links (Trakteer / Saweria / Ko-fi / Patreon) and reader follow relationships

ALTER TABLE creator_series ADD COLUMN IF NOT EXISTS support_url TEXT;

CREATE TABLE IF NOT EXISTS creator_follows (
    follower_sub TEXT NOT NULL,
    creator_sub TEXT NOT NULL,
    created_at_ms BIGINT NOT NULL,
    PRIMARY KEY (follower_sub, creator_sub)
);

CREATE INDEX IF NOT EXISTS idx_creator_follows_creator
    ON creator_follows (creator_sub);
CREATE INDEX IF NOT EXISTS idx_creator_follows_follower
    ON creator_follows (follower_sub, created_at_ms DESC);
