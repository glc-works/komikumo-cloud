-- Lists published creator chapters that the catalog missed, because listing them used to be a separate
-- step that could fail on its own. Numbers are rounded exactly like `sanitize_chapter_number`.

INSERT INTO work_chapters (work_id, chapter_number, chapter_title, published_at_ms, updated_at_ms)
SELECT DISTINCT ON (s.work_id, FLOOR(c.chapter_number * 1000 + 0.5) / 1000)
    s.work_id, FLOOR(c.chapter_number * 1000 + 0.5) / 1000, c.title, c.created_at_ms, c.created_at_ms
FROM creator_chapters c
JOIN creator_series s ON s.series_id = c.series_id
WHERE s.visibility <> 'taken_down' AND c.visibility = 'published'
ORDER BY s.work_id, FLOOR(c.chapter_number * 1000 + 0.5) / 1000, c.created_at_ms
ON CONFLICT (work_id, chapter_number) DO NOTHING;
