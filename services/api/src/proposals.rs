//! Decides which work a submission belongs to, whether it may change that work directly, and what
//! is left for an admin to review.

use std::collections::hash_map::DefaultHasher;
use std::collections::{HashMap, HashSet};
use std::hash::{Hash, Hasher};

use crate::models::{
    BatchContributeItem, CatalogCheckItem, CatalogProposalPayload, ChapterMetadataInput,
    WireExternalIds, WorkAliasRecord, WorkResolveRequest, WorkSummary,
};
use crate::normalize::{normalize_text, trigram_similarity};
use crate::store::{
    chapter_key, sanitize_alias_record, sanitize_author, sanitize_chapter_number,
    sanitize_chapter_title, sanitize_cover_url, sanitize_published_at, sanitize_release_year,
    sanitize_status, sanitize_synopsis, sanitize_tags, MAX_CHAPTER_SYNC_BATCH,
};

pub const TITLE_SIMILARITY: f64 = 0.84;
pub const TITLE_SIMILARITY_SAME_AUTHOR: f64 = 0.72;
pub const MAX_PENDING_PROPOSALS: i64 = 2_000;
pub const MAX_PENDING_PROPOSALS_PER_WORK: i64 = 5;
const MAX_PROPOSED_TITLES: usize = 8;

/// The normalized identity a submission claims.
#[derive(Debug, Clone, Default)]
pub struct WorkQuery {
    pub title: String,
    pub author: Option<String>,
    pub ids: WireExternalIds,
}

impl WorkQuery {
    pub fn from_request(req: &WorkResolveRequest) -> Self {
        let claimed = &req.fingerprint;
        let title = normalize_text(&req.title);
        let claimed_title = normalize_text(&claimed.normalized_title);
        // The client's normalized title only counts when it belongs to the title it came with.
        let same_title = trigram_similarity(&title, &claimed_title) >= TITLE_SIMILARITY_SAME_AUTHOR;
        Self {
            title: if same_title { claimed_title } else { title },
            author: claimed
                .normalized_author
                .as_deref()
                .or(req.author.as_deref())
                .map(normalize_text)
                .filter(|s| !s.is_empty()),
            ids: claimed.external_ids.clone().unwrap_or_default(),
        }
    }

    pub fn from_check(item: &CatalogCheckItem) -> Self {
        Self {
            title: normalize_text(&item.normalized_title),
            author: item
                .normalized_author
                .as_deref()
                .map(normalize_text)
                .filter(|s| !s.is_empty()),
            ids: item.external_ids.clone().unwrap_or_default(),
        }
    }
}

/// A work that shares an exact title, an alias or an external ID with the query.
#[derive(Debug, Clone)]
pub struct WorkCandidate {
    pub work_id: String,
    pub normalized_author: Option<String>,
    /// Normalized canonical title first, then aliases.
    pub titles: Vec<String>,
    pub ids: WireExternalIds,
    /// Added by a creator as their own comic, which may share its title with a published one.
    pub creator_original: bool,
}

impl WorkCandidate {
    fn is_someone_elses_original(&self, query: &WorkQuery) -> bool {
        self.creator_original && self.normalized_author != query.author
    }

    /// A title alone may still mean the creator's comic. Another author or a tracker ID does not.
    fn is_another_comic(&self, query: &WorkQuery) -> bool {
        self.is_someone_elses_original(query)
            && !ids_overlap(&self.ids, &query.ids)
            && (query.author.is_some() || query.ids != WireExternalIds::default())
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WorkMatch {
    pub work_id: String,
    /// Title and external IDs point at this same work, so a submission may be merged into it.
    pub agrees: bool,
    /// Another work already holds one of the submitted external IDs.
    pub ids_owned_elsewhere: bool,
}

pub fn ids_overlap(a: &WireExternalIds, b: &WireExternalIds) -> bool {
    (a.mal.is_some() && a.mal == b.mal)
        || (a.anilist.is_some() && a.anilist == b.anilist)
        || (a.kitsu.is_some() && a.kitsu == b.kitsu)
        || (a.mangadex.is_some() && a.mangadex == b.mangadex)
        || (a.mangaupdates.is_some() && a.mangaupdates == b.mangaupdates)
}

pub fn ids_conflict(a: &WireExternalIds, b: &WireExternalIds) -> bool {
    fn differ<T: PartialEq>(a: &Option<T>, b: &Option<T>) -> bool {
        matches!((a, b), (Some(a), Some(b)) if a != b)
    }
    differ(&a.mal, &b.mal)
        || differ(&a.anilist, &b.anilist)
        || differ(&a.kitsu, &b.kitsu)
        || differ(&a.mangadex, &b.mangadex)
        || differ(&a.mangaupdates, &b.mangaupdates)
}

pub fn title_fits(title: &str, known: &[String], same_author: bool) -> bool {
    let threshold = if same_author {
        TITLE_SIMILARITY_SAME_AUTHOR
    } else {
        TITLE_SIMILARITY
    };
    known
        .iter()
        .any(|k| k == title || trigram_similarity(k, title) >= threshold)
}

/// Picks the work for `query`, preferring one whose title and ID both match, then the title.
/// `candidates` must list canonical-title matches before alias matches.
pub fn pick_match(query: &WorkQuery, candidates: &[WorkCandidate]) -> Option<WorkMatch> {
    let candidates = || candidates.iter().filter(|c| !c.is_another_comic(query));
    let has_id = |c: &&WorkCandidate| ids_overlap(&c.ids, &query.ids);
    let has_title = |c: &&WorkCandidate| !query.title.is_empty() && c.titles.contains(&query.title);
    let chosen = candidates()
        .find(|c| has_id(c) && has_title(c))
        .or_else(|| candidates().find(|c| has_title(c) && !c.is_someone_elses_original(query)))
        .or_else(|| candidates().find(has_id))
        .or_else(|| candidates().find(has_title))?;

    let ids_owned_elsewhere = candidates().any(|c| c.work_id != chosen.work_id && has_id(&c));
    let same_author = query.author.is_some() && query.author == chosen.normalized_author;
    Some(WorkMatch {
        work_id: chosen.work_id.clone(),
        agrees: !ids_owned_elsewhere
            && !ids_conflict(&chosen.ids, &query.ids)
            && title_fits(&query.title, &chosen.titles, same_author),
        ids_owned_elsewhere,
    })
}

/// A match found by title similarity alone, which means no work holds the submitted IDs.
pub fn similar_match(query: &WorkQuery, candidate: &WorkCandidate) -> Option<WorkMatch> {
    (!candidate.is_another_comic(query)).then(|| WorkMatch {
        work_id: candidate.work_id.clone(),
        agrees: !ids_conflict(&candidate.ids, &query.ids),
        ids_owned_elsewhere: false,
    })
}

/// What the catalog already holds for the work a proposal targets.
pub struct KnownWork {
    pub summary: WorkSummary,
    pub titles: HashSet<String>,
    /// Chapter key to whether that chapter already has a title.
    pub chapters: HashMap<i64, bool>,
    pub ids_owned_elsewhere: bool,
}

fn open_id(incoming: Option<&String>, known: Option<&String>) -> Option<String> {
    incoming
        .filter(|id| {
            known.is_none()
                && !id.is_empty()
                && id.len() <= 80
                && id
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
        })
        .cloned()
}

/// Keeps only what `item` would add to `known`, or the whole submission for a new title.
/// Returns `None` when there is nothing to review.
pub fn proposal_payload(
    item: &BatchContributeItem,
    known: Option<&KnownWork>,
) -> Option<CatalogProposalPayload> {
    let summary = known.map(|k| &k.summary);
    let is_known_title = |norm: &str| known.is_some_and(|k| k.titles.contains(norm));

    let mut titles: Vec<String> = Vec::new();
    let mut seen = HashSet::new();
    let submitted = (!is_known_title(&normalize_text(&item.fingerprint.normalized_title)))
        .then_some(item.title.as_str());
    let listed = item
        .tracker_listings
        .iter()
        .map(|l| l.listed_title.as_str())
        .take(MAX_PROPOSED_TITLES);
    for raw in submitted.into_iter().chain(listed) {
        let alias = WorkAliasRecord {
            title: raw.to_string(),
            kind: String::new(),
        };
        if let Some((norm, title, _)) = sanitize_alias_record(&alias) {
            if titles.len() < MAX_PROPOSED_TITLES && !is_known_title(&norm) && seen.insert(norm) {
                titles.push(title);
            }
        }
    }
    if known.is_none() && normalize_text(&item.title).is_empty() {
        return None;
    }

    let ids_open = known.is_none_or(|k| !k.ids_owned_elsewhere);
    let external_ids = item
        .fingerprint
        .external_ids
        .as_ref()
        .filter(|_| ids_open)
        .map(|new| {
            let old = summary
                .and_then(|s| s.external_ids.clone())
                .unwrap_or_default();
            WireExternalIds {
                mal: new.mal.filter(|_| old.mal.is_none()),
                anilist: new.anilist.filter(|_| old.anilist.is_none()),
                kitsu: new.kitsu.filter(|_| old.kitsu.is_none()),
                mangadex: open_id(new.mangadex.as_ref(), old.mangadex.as_ref()),
                mangaupdates: open_id(new.mangaupdates.as_ref(), old.mangaupdates.as_ref()),
            }
        })
        .filter(|ids| !ids.is_empty());

    let mut chapter_keys = HashSet::new();
    let chapters = item
        .chapters
        .iter()
        .take(MAX_CHAPTER_SYNC_BATCH)
        .filter_map(|c| {
            let number = sanitize_chapter_number(c.chapter_number)?;
            let title = sanitize_chapter_title(c.chapter_title.as_deref());
            let key = chapter_key(number);
            let adds = match known.and_then(|k| k.chapters.get(&key)) {
                None => true,
                Some(has_title) => !has_title && !title.is_empty(),
            };
            (adds && chapter_keys.insert(key)).then(|| ChapterMetadataInput {
                chapter_number: number,
                volume_number: c.volume_number.and_then(sanitize_chapter_number),
                chapter_title: Some(title).filter(|t| !t.is_empty()),
                published_at_ms: sanitize_published_at(c.published_at_ms),
            })
        })
        .collect();

    let payload = CatalogProposalPayload {
        titles,
        author: sanitize_author(item.author.as_deref())
            .filter(|_| summary.is_none_or(|s| s.author.is_none())),
        synopsis: sanitize_synopsis(item.synopsis.as_deref())
            .filter(|_| summary.is_none_or(|s| s.synopsis.is_none())),
        status: sanitize_status(item.status.as_deref())
            .filter(|_| summary.is_none_or(|s| s.status.is_none())),
        release_year: sanitize_release_year(item.release_year)
            .filter(|_| summary.is_none_or(|s| s.release_year.is_none())),
        cover_url: sanitize_cover_url(item.cover_url.as_deref())
            .filter(|_| summary.is_none_or(|s| s.cover_url.is_none())),
        tags: if summary.is_none_or(|s| s.tags.is_empty()) {
            sanitize_tags(item.fingerprint.canonical_tags.as_deref())
        } else {
            Vec::new()
        },
        external_ids,
        chapters,
    };
    (payload != CatalogProposalPayload::default()).then_some(payload)
}

pub fn new_title_key(norm_title: &str) -> String {
    format!("new:{norm_title}")
}

/// Identical submissions share a key, so they count up one proposal instead of adding rows.
pub fn dedupe_key(work_id: Option<&str>, payload: &CatalogProposalPayload) -> String {
    match work_id {
        None => new_title_key(&normalize_text(
            payload.titles.first().map_or("", String::as_str),
        )),
        Some(id) => {
            let mut hasher = DefaultHasher::new();
            serde_json::to_string(payload)
                .unwrap_or_default()
                .hash(&mut hasher);
            format!("work:{id}:{:016x}", hasher.finish())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn work(id: &str, titles: &[&str], anilist: Option<i64>) -> WorkCandidate {
        WorkCandidate {
            work_id: id.into(),
            normalized_author: None,
            titles: titles.iter().map(|t| t.to_string()).collect(),
            ids: WireExternalIds {
                anilist,
                ..Default::default()
            },
            creator_original: false,
        }
    }

    fn query(title: &str, anilist: Option<i64>) -> WorkQuery {
        WorkQuery {
            title: title.into(),
            author: None,
            ids: WireExternalIds {
                anilist,
                ..Default::default()
            },
        }
    }

    #[test]
    fn ignores_a_normalized_title_that_belongs_to_another_title() {
        let req = |title: &str, normalized: &str| WorkResolveRequest {
            title: title.into(),
            author: None,
            fingerprint: crate::models::CanonicalWorkFingerprint {
                normalized_title: normalized.into(),
                normalized_author: None,
                external_ids: None,
                canonical_tags: None,
            },
            synopsis: None,
            status: None,
            release_year: None,
            cover_url: None,
        };
        let title = |t, n| WorkQuery::from_request(&req(t, n)).title;
        assert_eq!(title("Naruto", "one piece"), "naruto");
        assert_eq!(title("Naruto", ""), "naruto");
        assert_eq!(
            title(
                "Frieren: Beyond Journey's End",
                "frieren beyond journeys end"
            ),
            "frieren beyond journeys end"
        );
    }

    #[test]
    fn merges_only_when_title_and_id_point_at_the_same_work() {
        let one_piece = work("op", &["one piece", "wan pisu"], Some(30013));
        let naruto = work("na", &["naruto"], None);
        let both = [naruto.clone(), one_piece.clone()];

        let m = pick_match(&query("wan pisu", Some(30013)), &both[1..]).unwrap();
        assert!(m.agrees);
        // Known title, new ID that nobody holds.
        assert!(
            pick_match(&query("naruto", Some(30011)), &both[..1])
                .unwrap()
                .agrees
        );

        // Someone else's ID on an unknown title is readable, not mergeable.
        let m = pick_match(&query("naruto", Some(30013)), &both[1..]).unwrap();
        assert_eq!((m.work_id.as_str(), m.agrees), ("op", false));
        // Someone else's ID on a known title: the title wins and nothing is merged.
        let m = pick_match(&query("naruto", Some(30013)), &both).unwrap();
        assert_eq!(
            (m.work_id.as_str(), m.agrees, m.ids_owned_elsewhere),
            ("na", false, true)
        );
        // Same title, different ID.
        assert!(
            !pick_match(&query("one piece", Some(1)), &both[1..])
                .unwrap()
                .agrees
        );
        let agrees = |id| similar_match(&query("one piece x", id), &one_piece).map(|m| m.agrees);
        assert_eq!(agrees(Some(1)), Some(false));
        assert_eq!(agrees(None), Some(true));
        assert_eq!(pick_match(&query("bleach", None), &[]), None);
    }

    #[test]
    fn a_creators_own_comic_stays_apart_from_a_published_one() {
        let mut original = work("cid", &["love letter"], None);
        original.normalized_author = Some("cid".into());
        original.creator_original = true;
        let published = work("pub", &["love letter"], Some(77001));
        let by = |author: &str| WorkQuery {
            author: Some(author.into()),
            ..query("love letter", None)
        };
        let pick = |q: &WorkQuery, works: &[WorkCandidate]| {
            pick_match(q, works).map(|m| {
                assert!(m.agrees);
                m.work_id
            })
        };
        let by_title = query("love letter", None);
        let by_id = query("love letter", Some(77001));

        let both = [original.clone(), published];
        for reader in [&by_title, &by("mika tan"), &by_id] {
            assert_eq!(pick(reader, &both).as_deref(), Some("pub"));
        }
        assert_eq!(pick(&by("cid"), &both).as_deref(), Some("cid"));

        // Without the published one, a title alone still finds the creator's comic.
        let alone = &both[..1];
        assert_eq!(pick(&by_title, alone).as_deref(), Some("cid"));
        assert_eq!(pick(&by("mika tan"), alone), None);
        assert_eq!(pick(&by_id, alone), None);
        assert_eq!(similar_match(&by("mika tan"), &original), None);
    }
}
