export interface GenreTagCount {
  tag: string;
  count: number;
}

export function normalizeTagKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ");
}

/**
 * Curated Genre -> Sub-Genre taxonomy (AniList Genres -> Tags/Themes).
 * Live catalog co-occurring tags from `/v1/genres?parent=...` are merged on top
 * so populated sub-genres rise first with live counts while curated sub-genres
 * (like Sports -> Football, Basketball, Boxing) remain immediately discoverable.
 */
export const GENRE_SUBGENRES: Record<string, readonly string[]> = {
  sports: [
    "football",
    "basketball",
    "volleyball",
    "baseball",
    "boxing",
    "tennis",
    "martial arts",
    "racing",
    "cycling",
    "swimming",
    "esports",
  ],
  action: [
    "murim",
    "martial arts",
    "swordplay",
    "superpower",
    "assassin",
    "military",
    "survival",
    "battle royale",
    "mecha",
    "revenge",
  ],
  fantasy: [
    "dark fantasy",
    "isekai",
    "reincarnation",
    "regression",
    "dungeon",
    "magic",
    "demons",
    "system",
    "tower",
    "villainess",
    "dragons",
  ],
  adventure: [
    "isekai",
    "dungeon",
    "survival",
    "post apocalyptic",
    "treasure hunt",
    "exploration",
    "pirates",
  ],
  comedy: [
    "romcom",
    "slice of life",
    "school life",
    "parody",
    "workplace",
    "cooking",
    "4-koma",
  ],
  drama: [
    "tragedy",
    "psychological",
    "revenge",
    "historical",
    "family",
    "medical",
    "coming of age",
  ],
  romance: [
    "romcom",
    "school life",
    "historical",
    "shoujo",
    "josei",
    "villainess",
    "office",
    "harem",
  ],
  mystery: [
    "detective",
    "crime",
    "thriller",
    "psychological",
    "conspiracy",
    "noir",
  ],
  "sci fi": [
    "cyberpunk",
    "mecha",
    "time travel",
    "post apocalyptic",
    "space",
    "virtual reality",
    "ai",
  ],
  horror: [
    "survival",
    "zombies",
    "ghost",
    "gore",
    "supernatural",
    "psychological",
  ],
  "slice of life": [
    "school life",
    "cooking",
    "music",
    "workplace",
    "healing",
    "rural",
  ],
  supernatural: [
    "demons",
    "vampire",
    "ghost",
    "exorcism",
    "necromancy",
    "magic",
  ],
  psychological: [
    "thriller",
    "mystery",
    "tragedy",
    "survival",
    "mind games",
  ],
  shounen: [
    "martial arts",
    "superpower",
    "school life",
    "sports",
    "tournament",
    "demons",
  ],
};

/** Bilingual search keywords so Indonesian/English synonyms find genres & sub-genres quickly. */
export const TAG_SEARCH_KEYWORDS: Record<string, readonly string[]> = {
  sports: ["sport", "olahraga", "bola"],
  football: ["soccer", "sepak bola", "sepakbola", "bola", "futsal"],
  basketball: ["basket", "nba"],
  volleyball: ["voli", "volley"],
  baseball: ["bisbol"],
  boxing: ["tinju", "mma"],
  "martial arts": ["beladiri", "bela diri", "silat", "kungfu", "karate"],
  murim: ["wuxia", "xianxia", "cultivation", "kultivasi", "pendekar"],
  fantasy: ["fantasi", "sihir"],
  "dark fantasy": ["fantasi gelap"],
  isekai: ["dunia lain", "transmigrasi"],
  reincarnation: ["reinkarnasi", "lahir kembali"],
  regression: ["regresi", "kembali ke masa lalu"],
  romance: ["romantis", "romansa", "cinta"],
  comedy: ["komedi", "lucu", "humor"],
  horror: ["horor", "seram", "hantu"],
  mystery: ["misteri", "detektif"],
  "slice of life": ["kehidupan sehari hari", "santai"],
  "school life": ["sekolah", "sma", "pelajar"],
  cooking: ["masak", "kuliner", "makanan", "food"],
  "sci fi": ["sci-fi", "scifi", "fiksi ilmiah", "teknologi"],
  "time travel": ["perjalanan waktu"],
  supernatural: ["supranatural", "gaib"],
  historical: ["sejarah", "kerajaan"],
  revenge: ["balas dendam", "dendam"],
};

const PARENT_GENRE_SET = new Set(Object.keys(GENRE_SUBGENRES));

export function getSearchKeywordsForTag(rawTag: string): string[] {
  const key = normalizeTagKey(rawTag);
  const direct = TAG_SEARCH_KEYWORDS[key] ? [...TAG_SEARCH_KEYWORDS[key]] : [];
  // Include curated children in parent genre search keywords so searching "football"
  // even surfaces "Sports" if user searches in the main Genre dropdown.
  const children = GENRE_SUBGENRES[key];
  if (children) {
    direct.push(...children);
  }
  return direct;
}

/**
 * Merges live co-occurring sub-tags from `/v1/genres?parent=...` with curated
 * sub-genres for `parentGenre`. Populated sub-genres appear first ordered by
 * live count, followed by curated sub-genres (count: 0) so users can always
 * explore e.g. Sports -> Football, Basketball, Boxing.
 */
export function resolveSubGenres(
  parentGenre: string,
  liveCoTags: GenreTagCount[],
): GenreTagCount[] {
  const parentKey = normalizeTagKey(parentGenre);
  if (!parentKey) return [];

  const curatedList = GENRE_SUBGENRES[parentKey] ?? [];
  const curatedSet = new Set(curatedList.map(normalizeTagKey));
  const liveByKey = new Map<string, number>();

  for (const item of liveCoTags) {
    const k = normalizeTagKey(item.tag);
    if (!k || k === parentKey) continue;
    liveByKey.set(k, (liveByKey.get(k) || 0) + item.count);
  }

  const out: GenreTagCount[] = [];
  const seen = new Set<string>();

  // 1. Live tags that are either in curated sub-genres OR are specific sub-tags (not broad parent genres)
  const prioritizedLive = Array.from(liveByKey.entries())
    .filter(([k]) => curatedSet.has(k) || !PARENT_GENRE_SET.has(k))
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

  for (const [k, count] of prioritizedLive) {
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ tag: k, count });
  }

  // 2. Remaining curated sub-genres for this parent (e.g. Sports -> Football, Basketball)
  for (const raw of curatedList) {
    const k = normalizeTagKey(raw);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ tag: k, count: liveByKey.get(k) || 0 });
  }

  // 3. If a parent genre has no curated list and few specific sub-tags, fall back to top co-occurring tags
  if (out.length < 4) {
    const fallbackLive = Array.from(liveByKey.entries()).sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
    );
    for (const [k, count] of fallbackLive) {
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ tag: k, count });
      if (out.length >= 10) break;
    }
  }

  return out;
}
