-- Shareable reading lists & synced categories (Spotify-playlist style).
-- Supports Private (default), Unlisted (link-only), and Public discovery,
-- plus optional 18+/NSFW flagging (opt-in for hidden/vault profiles).

CREATE TABLE IF NOT EXISTS user_lists (
    list_id TEXT PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    owner_sub TEXT NOT NULL,
    owner_handle TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    visibility TEXT NOT NULL DEFAULT 'private',
    is_nsfw BOOLEAN NOT NULL DEFAULT FALSE,
    source_category_key TEXT,
    created_at_ms BIGINT NOT NULL,
    updated_at_ms BIGINT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_lists_owner_source_category
    ON user_lists (owner_sub, source_category_key)
    WHERE source_category_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_user_lists_owner
    ON user_lists (owner_sub, updated_at_ms DESC);

CREATE INDEX IF NOT EXISTS idx_user_lists_public
    ON user_lists (visibility, is_nsfw, updated_at_ms DESC);

CREATE TABLE IF NOT EXISTS user_list_items (
    list_id TEXT NOT NULL REFERENCES user_lists(list_id) ON DELETE CASCADE,
    work_id TEXT NOT NULL REFERENCES canonical_works(work_id) ON DELETE CASCADE,
    position INTEGER NOT NULL DEFAULT 0,
    note TEXT NOT NULL DEFAULT '',
    added_at_ms BIGINT NOT NULL,
    PRIMARY KEY (list_id, work_id)
);

CREATE INDEX IF NOT EXISTS idx_user_list_items_order
    ON user_list_items (list_id, position ASC, added_at_ms ASC);

CREATE TABLE IF NOT EXISTS user_list_follows (
    list_id TEXT NOT NULL REFERENCES user_lists(list_id) ON DELETE CASCADE,
    user_sub TEXT NOT NULL,
    created_at_ms BIGINT NOT NULL,
    PRIMARY KEY (list_id, user_sub)
);

CREATE INDEX IF NOT EXISTS idx_user_list_follows_user
    ON user_list_follows (user_sub, created_at_ms DESC);
