-- Lists published creator chapters that the catalog missed, because listing them used to be a separate
-- step that could fail on its own.

INSERT INTO work_chapters (work_id, chapter_number, chapter_title, published_at_ms, updated_at_ms)
SELECT DISTINCT ON (s.work_id, ROUND(c.chapter_number::NUMERIC, 3))
    s.work_id, ROUND(c.chapter_number::NUMERIC, 3)::FLOAT8, c.title, c.created_at_ms, c.created_at_ms
FROM creator_chapters c
JOIN creator_series s ON s.series_id = c.series_id
WHERE s.visibility <> 'taken_down' AND c.visibility = 'published'
ORDER BY s.work_id, ROUND(c.chapter_number::NUMERIC, 3), c.created_at_ms
ON CONFLICT (work_id, chapter_number) DO NOTHING;
