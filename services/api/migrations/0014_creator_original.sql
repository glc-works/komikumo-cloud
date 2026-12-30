-- Marks works that entered the catalog as a creator's own comic, so they stay out of search results
-- while no public series exists, also after the series is deleted.

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'canonical_works' AND column_name = 'creator_original'
    ) THEN
        ALTER TABLE canonical_works
            ADD COLUMN creator_original BOOLEAN NOT NULL DEFAULT FALSE;

        -- A creator's request makes the work first and its series a moment later.
        UPDATE canonical_works w SET creator_original = TRUE
        FROM creator_series cs
        WHERE cs.work_id = w.work_id
          AND LOWER(BTRIM(cs.author_handle)) = LOWER(BTRIM(w.author))
          AND cs.created_at_ms - w.created_at_ms BETWEEN 0 AND 60000;
    END IF;
END $$;
