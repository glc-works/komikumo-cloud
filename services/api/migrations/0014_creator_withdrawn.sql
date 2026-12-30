-- Deleting a creator series keeps its work in the catalog. This marks works whose creator took them
-- back, so they stay out of search results.

ALTER TABLE canonical_works
    ADD COLUMN IF NOT EXISTS creator_withdrawn BOOLEAN NOT NULL DEFAULT FALSE;
