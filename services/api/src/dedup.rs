//! Recognizes catalog works that are the same comic, using one AniList record as the evidence,
//! and merges them without losing what readers attached to them.

use std::collections::{HashMap, HashSet};

use sqlx::{PgConnection, Row};

use crate::anilist::AnilistEnrichment;
use crate::models::WireExternalIds;
use crate::normalize::normalize_text;
use crate::proposals::{ids_conflict, ids_overlap, title_fits, WorkCandidate};
use crate::store::merge_external_ids;

/// What AniList says about one comic, normalized for comparison.
pub struct AnilistIdentity {
    pub ids: WireExternalIds,
    author: Option<String>,
    /// Every title AniList lists, synonyms included.
    pub titles: Vec<String>,
    /// English, romaji and native titles. Synonyms are too loose to identify a comic by themselves.
    official: HashSet<String>,
}

impl AnilistIdentity {
    pub fn new(enrichment: &AnilistEnrichment) -> Self {
        let mut titles = Vec::new();
        let mut official = HashSet::new();
        let listed = enrichment
            .aliases
            .iter()
            .map(|a| (a.title.as_str(), a.kind != "anilist_synonym"));
        for (raw, is_official) in enrichment
            .canonical_title
            .as_deref()
            .map(|t| (t, true))
            .into_iter()
            .chain(listed)
        {
            let norm = normalize_text(raw);
            if norm.is_empty() {
                continue;
            }
            if is_official {
                official.insert(norm.clone());
            }
            if !titles.contains(&norm) {
                titles.push(norm);
            }
        }
        Self {
            ids: enrichment.external_ids.clone(),
            author: enrichment
                .author
                .as_deref()
                .map(normalize_text)
                .filter(|s| !s.is_empty()),
            titles,
            official,
        }
    }

    /// AniList's title search returns its closest guess, which can be another comic.
    pub fn describes(
        &self,
        norm_title: &str,
        norm_author: Option<&str>,
        ids: &WireExternalIds,
    ) -> bool {
        ids_overlap(ids, &self.ids)
            || (!ids_conflict(ids, &self.ids)
                && title_fits(norm_title, &self.titles, self.wrote(norm_author)))
    }

    /// Stricter than `describes`, because a merge cannot be undone.
    pub fn is_same_comic(&self, work: &WorkCandidate) -> bool {
        let title = &work.titles[0];
        let author = work.normalized_author.as_deref();
        if ids_conflict(&work.ids, &self.ids) {
            return false;
        }
        if ids_overlap(&work.ids, &self.ids) {
            return title_fits(title, &self.titles, self.wrote(author));
        }
        self.titles.contains(title)
            && (self.wrote(author) || (author.is_none() && self.official.contains(title)))
    }

    /// Ignores name order and co-authors: "Oda Eiichiro" is "Eiichiro Oda".
    pub fn wrote(&self, author: Option<&str>) -> bool {
        let (Some(a), Some(b)) = (self.author.as_deref(), author) else {
            return false;
        };
        let a: HashSet<&str> = a.split(' ').collect();
        let b: HashSet<&str> = b.split(' ').filter(|s| !s.is_empty()).collect();
        !b.is_empty() && (a.is_subset(&b) || b.is_subset(&a))
    }

    /// The work to keep and the ones to merge into it, or `None` when `work_id` has no duplicate.
    /// `works` must list the oldest first.
    pub fn plan_merge(
        &self,
        work_id: &str,
        works: Vec<WorkCandidate>,
    ) -> Option<(String, Vec<String>)> {
        let mut same: Vec<WorkCandidate> = works
            .into_iter()
            .filter(|w| self.is_same_comic(w))
            .collect();
        same.sort_by_key(|w| self.ids.anilist.is_none() || w.ids.anilist != self.ids.anilist);
        if !same.iter().any(|w| w.work_id == work_id) {
            return None;
        }
        let kept = same.remove(0);
        // The kept work takes over the IDs of each absorbed one, so the next must fit those too.
        let mut ids = kept.ids;
        let mut absorbed = Vec::new();
        for work in same {
            if !ids_conflict(&work.ids, &ids) {
                merge_external_ids(&mut ids, &work.ids);
                absorbed.push(work.work_id);
            }
        }
        (!absorbed.is_empty()).then_some((kept.work_id, absorbed))
    }
}

/// Moves everything that belongs to `from` into `into`, then deletes `from`.
///
/// Deleting a work cascades, so a table that references `canonical_works` and is not handled here
/// loses its rows (`work_stats` is recounted by triggers). The caller must hold `FOR UPDATE` locks
/// on both works. Reader rows are locked as well: updating one does not lock its work, so an edit
/// made between the copy and the delete would be lost.
pub async fn merge_works(
    conn: &mut PgConnection,
    into: &str,
    from: &str,
    now: i64,
) -> Result<(), sqlx::Error> {
    const MOVES: &[&str] = &[
        r#"
        INSERT INTO work_aliases (work_id, normalized_alias, raw_title, source_kind)
        SELECT $1, normalized_title, canonical_title, 'merged'
        FROM canonical_works WHERE work_id = $2 AND normalized_title <> ''
        ON CONFLICT (work_id, normalized_alias) DO NOTHING
        "#,
        r#"
        INSERT INTO work_aliases (work_id, normalized_alias, raw_title, source_kind)
        SELECT $1, normalized_alias, raw_title, source_kind
        FROM work_aliases WHERE work_id = $2
        ON CONFLICT (work_id, normalized_alias) DO NOTHING
        "#,
        r#"
        INSERT INTO work_chapters (work_id, chapter_number, volume_number, chapter_title, published_at_ms, updated_at_ms)
        SELECT $1, chapter_number, volume_number, chapter_title, published_at_ms, updated_at_ms
        FROM work_chapters WHERE work_id = $2
        ON CONFLICT (work_id, chapter_number) DO UPDATE SET
            volume_number = COALESCE(work_chapters.volume_number, EXCLUDED.volume_number),
            chapter_title = CASE
                WHEN work_chapters.chapter_title = '' THEN EXCLUDED.chapter_title
                ELSE work_chapters.chapter_title
            END,
            published_at_ms = COALESCE(work_chapters.published_at_ms, EXCLUDED.published_at_ms)
        "#,
        r#"
        INSERT INTO work_ratings (work_id, user_sub, author_handle, stars, review, updated_at_ms)
        SELECT $1, user_sub, author_handle, stars, review, updated_at_ms
        FROM work_ratings WHERE work_id = $2 FOR UPDATE
        ON CONFLICT (work_id, user_sub) DO UPDATE SET
            author_handle = EXCLUDED.author_handle,
            stars = EXCLUDED.stars,
            review = COALESCE(EXCLUDED.review, work_ratings.review),
            updated_at_ms = EXCLUDED.updated_at_ms
        WHERE EXCLUDED.updated_at_ms > work_ratings.updated_at_ms
        "#,
        "UPDATE work_comments SET work_id = $1 WHERE work_id = $2",
        r#"
        INSERT INTO work_tracker_listings (work_id, tracker, remote_id, listed_title, url, updated_at_ms)
        SELECT $1, tracker, remote_id, listed_title, url, updated_at_ms
        FROM work_tracker_listings WHERE work_id = $2
        ON CONFLICT (work_id, tracker) DO NOTHING
        "#,
        r#"
        INSERT INTO work_official_links (work_id, site, url, lang, updated_at_ms)
        SELECT $1, site, url, lang, updated_at_ms
        FROM work_official_links WHERE work_id = $2
        ON CONFLICT (work_id, url) DO NOTHING
        "#,
        r#"
        INSERT INTO work_source_availability (work_id, source_key, lang, latest_chapter, report_count, updated_at_ms)
        SELECT $1, source_key, lang, latest_chapter, report_count, updated_at_ms
        FROM work_source_availability WHERE work_id = $2
        ON CONFLICT (work_id, source_key) DO UPDATE SET
            report_count = work_source_availability.report_count + EXCLUDED.report_count,
            latest_chapter = GREATEST(work_source_availability.latest_chapter, EXCLUDED.latest_chapter)
        "#,
        r#"
        INSERT INTO user_reading_list (user_sub, work_id, status, progress_chapter, is_favorite, updated_at_ms)
        SELECT user_sub, $1, status, progress_chapter, is_favorite, updated_at_ms
        FROM user_reading_list WHERE work_id = $2 FOR UPDATE
        ON CONFLICT (user_sub, work_id) DO UPDATE SET
            status = CASE
                WHEN EXCLUDED.updated_at_ms > user_reading_list.updated_at_ms THEN EXCLUDED.status
                ELSE user_reading_list.status
            END,
            progress_chapter = GREATEST(user_reading_list.progress_chapter, EXCLUDED.progress_chapter),
            is_favorite = user_reading_list.is_favorite OR EXCLUDED.is_favorite,
            updated_at_ms = GREATEST(user_reading_list.updated_at_ms, EXCLUDED.updated_at_ms)
        "#,
        r#"
        INSERT INTO user_list_items (list_id, work_id, position, note, added_at_ms)
        SELECT list_id, $1, position, note, added_at_ms
        FROM user_list_items WHERE work_id = $2 FOR UPDATE
        ON CONFLICT (list_id, work_id) DO UPDATE SET
            note = CASE
                WHEN user_list_items.note IN ('', EXCLUDED.note) THEN EXCLUDED.note
                WHEN EXCLUDED.note = '' THEN user_list_items.note
                ELSE user_list_items.note || E'\n' || EXCLUDED.note
            END
        "#,
        // The key embeds the work ID, see `proposals::dedupe_key`.
        r#"
        UPDATE catalog_proposals o
        SET submit_count = o.submit_count + p.submit_count,
            updated_at_ms = GREATEST(o.updated_at_ms, p.updated_at_ms)
        FROM catalog_proposals p
        WHERE p.work_id = $2 AND o.dedupe_key = replace(p.dedupe_key, $2, $1)
        "#,
        r#"
        UPDATE catalog_proposals p
        SET work_id = $1, dedupe_key = replace(p.dedupe_key, $2, $1)
        WHERE p.work_id = $2
          AND NOT EXISTS (
              SELECT 1 FROM catalog_proposals o WHERE o.dedupe_key = replace(p.dedupe_key, $2, $1)
          )
        "#,
        "UPDATE creator_series SET work_id = $1 WHERE work_id = $2",
        "UPDATE work_redirects SET work_id = $1 WHERE work_id = $2",
    ];
    for sql in MOVES {
        sqlx::query(sql)
            .bind(into)
            .bind(from)
            .execute(&mut *conn)
            .await?;
    }

    // Deleted before the update below, because external IDs are unique.
    let old = sqlx::query(
        r#"
        DELETE FROM canonical_works WHERE work_id = $1
        RETURNING mal_id, anilist_id, kitsu_id, mangadex_id, mangaupdates_id, author,
                  normalized_author, synopsis, status, release_year, cover_url, canonical_tags,
                  creator_original
        "#,
    )
    .bind(from)
    .fetch_one(&mut *conn)
    .await?;
    sqlx::query(
        r#"
        UPDATE canonical_works
        SET mal_id = COALESCE(mal_id, $2),
            anilist_id = COALESCE(anilist_id, $3),
            kitsu_id = COALESCE(kitsu_id, $4),
            mangadex_id = COALESCE(mangadex_id, $5),
            mangaupdates_id = COALESCE(mangaupdates_id, $6),
            author = COALESCE(author, $7),
            normalized_author = COALESCE(normalized_author, $8),
            synopsis = COALESCE(synopsis, $9),
            status = COALESCE(status, $10),
            release_year = COALESCE(release_year, $11),
            cover_url = COALESCE(cover_url, $12),
            canonical_tags = CASE WHEN cardinality(canonical_tags) = 0 THEN $13 ELSE canonical_tags END,
            updated_at_ms = $14,
            creator_original = creator_original AND $15
        WHERE work_id = $1
        "#,
    )
    .bind(into)
    .bind(old.try_get::<Option<i64>, _>("mal_id")?)
    .bind(old.try_get::<Option<i64>, _>("anilist_id")?)
    .bind(old.try_get::<Option<i64>, _>("kitsu_id")?)
    .bind(old.try_get::<Option<String>, _>("mangadex_id")?)
    .bind(old.try_get::<Option<String>, _>("mangaupdates_id")?)
    .bind(old.try_get::<Option<String>, _>("author")?)
    .bind(old.try_get::<Option<String>, _>("normalized_author")?)
    .bind(old.try_get::<Option<String>, _>("synopsis")?)
    .bind(old.try_get::<Option<String>, _>("status")?)
    .bind(old.try_get::<Option<i16>, _>("release_year")?)
    .bind(old.try_get::<Option<String>, _>("cover_url")?)
    .bind(old.try_get::<Vec<String>, _>("canonical_tags")?)
    .bind(now)
    .bind(old.try_get::<bool, _>("creator_original")?)
    .execute(&mut *conn)
    .await?;
    sqlx::query(
        "INSERT INTO work_redirects (old_work_id, work_id, created_at_ms) VALUES ($1, $2, $3)",
    )
    .bind(from)
    .bind(into)
    .bind(now)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Maps the IDs in `work_ids` that were merged away to the works that replaced them.
pub async fn redirects(
    conn: &mut PgConnection,
    work_ids: &[String],
) -> Result<HashMap<String, String>, sqlx::Error> {
    let rows: Vec<(String, String)> = sqlx::query_as(
        "SELECT old_work_id, work_id FROM work_redirects WHERE old_work_id = ANY($1)",
    )
    .bind(work_ids)
    .fetch_all(conn)
    .await?;
    Ok(rows.into_iter().collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::WorkAliasRecord;

    fn one_piece() -> AnilistIdentity {
        let alias = |title: &str, kind: &str| WorkAliasRecord {
            title: title.into(),
            kind: kind.into(),
        };
        AnilistIdentity::new(&AnilistEnrichment {
            canonical_title: Some("One Piece".into()),
            author: Some("Eiichiro Oda".into()),
            external_ids: WireExternalIds {
                anilist: Some(30013),
                mal: Some(13),
                ..Default::default()
            },
            aliases: vec![
                alias("ワンピース", "anilist_native"),
                alias("Pirates", "anilist_synonym"),
            ],
            ..Default::default()
        })
    }

    fn work(id: &str, title: &str, author: Option<&str>, anilist: Option<i64>) -> WorkCandidate {
        WorkCandidate {
            work_id: id.into(),
            normalized_author: author.map(normalize_text),
            titles: vec![normalize_text(title)],
            ids: WireExternalIds {
                anilist,
                ..Default::default()
            },
            creator_original: false,
        }
    }

    #[test]
    fn merges_only_what_anilist_proves_to_be_the_same_comic() {
        let op = one_piece();
        for same in [
            work("a", "ONE PIECE!", None, None),
            work("a", "ワンピース", None, None),
            work("a", "Pirates", Some("Oda Eiichiro"), None),
            work("a", "One Piece", None, Some(30013)),
        ] {
            assert!(op.is_same_comic(&same), "{same:?}");
        }
        for other in [
            work("a", "One Piece", Some("Someone Else"), None),
            work("a", "One Piece", None, Some(999)),
            work("a", "One Piece Party", Some("Ei Andou"), None),
            // A synonym alone is not proof, and neither is an ID stuck to another title.
            work("a", "Pirates", None, None),
            work("a", "Naruto", None, Some(30013)),
        ] {
            assert!(!op.is_same_comic(&other), "{other:?}");
        }
    }

    #[test]
    fn rejects_a_search_result_for_another_title() {
        let op = one_piece();
        let none = WireExternalIds::default();
        assert!(op.describes("one piece", None, &none));
        assert!(!op.describes("naruto", None, &none));
        let other = WireExternalIds {
            mal: Some(11),
            ..Default::default()
        };
        assert!(!op.describes("one piece", None, &other));
    }

    #[test]
    fn keeps_the_work_that_holds_the_anilist_id() {
        let works = || {
            vec![
                work("old", "ワンピース", None, None),
                work("holder", "One Piece", None, Some(30013)),
                work("naruto", "Naruto", None, None),
            ]
        };
        let op = one_piece();
        let plan = Some(("holder".to_string(), vec!["old".to_string()]));
        assert_eq!(op.plan_merge("old", works()), plan);
        assert_eq!(op.plan_merge("holder", works()), plan);
        assert_eq!(op.plan_merge("naruto", works()), None);
    }

    #[test]
    fn absorbed_works_must_not_conflict_with_each_other() {
        let with_kitsu = |id: &str, kitsu| {
            let mut w = work(id, "One Piece", None, None);
            w.ids.kitsu = Some(kitsu);
            w
        };
        let works = vec![
            work("kept", "One Piece", None, Some(30013)),
            with_kitsu("first", 1),
            with_kitsu("second", 2),
        ];
        assert_eq!(
            one_piece().plan_merge("kept", works),
            Some(("kept".to_string(), vec!["first".to_string()]))
        );
    }
}
