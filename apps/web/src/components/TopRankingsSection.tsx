import React, { useEffect, useMemo, useRef, useState } from "react";
import { formatTagLabel } from "../lib/formatTag";
import {
  GENRE_SUBGENRES,
  getSearchKeywordsForTag,
  normalizeTagKey,
  resolveSubGenres,
} from "../lib/genreTaxonomy";
import type { Lang } from "../lib/i18n";
import type { WorkSummary } from "./CommunityDetail";
import { UiSelect } from "./UiSelect";
import { WorkCover } from "./WorkCover";
import { WorkLink } from "./WorkLink";

export interface GenreCount {
  tag: string;
  count: number;
}

export interface RankedWorkEntry {
  rank: number;
  work: WorkSummary;
  readerCount?: number;
  sourceCount?: number;
}

const META_TAGS = new Set([
  "manga",
  "manhwa",
  "manhua",
  "webtoon",
  "webtoons",
  "korean",
  "chinese",
  "japanese",
  "long strip",
  "long-strip",
  "full color",
  "full-color",
]);

interface TopRankingsSectionProps {
  lang: Lang;
  apiBase: string;
  authHeaders: Record<string, string>;
  apiOffline: boolean;
  genres: GenreCount[];
  fallbackWorks: WorkSummary[];
  selectedWorkId: string | null;
  renderStatusDot: (workId: string) => React.ReactNode;
  onSelectWork: (work: WorkSummary) => void;
  onBrowseGenre: (tag: string, subTag: string, format: "" | "manga" | "manhwa" | "manhua") => void;
  labels: {
    formatAll: string;
    formatManga: string;
    formatManhwa: string;
    formatManhua: string;
  };
}

function matchesFormatClient(
  tags: string[] | undefined,
  fmt: "" | "manga" | "manhwa" | "manhua",
): boolean {
  if (!fmt) return true;
  const lowered = (tags || []).map((t) => t.trim().toLowerCase());
  const isManhwa = lowered.some((t) =>
    ["manhwa", "webtoon", "webtoons", "korean", "long strip", "long-strip"].includes(t),
  );
  const isManhua = lowered.some((t) => t === "manhua" || t === "chinese");
  if (fmt === "manhwa") return isManhwa;
  if (fmt === "manhua") return isManhua;
  return !isManhwa && !isManhua;
}

export function TopRankingsSection({
  lang,
  apiBase,
  authHeaders,
  apiOffline,
  genres,
  fallbackWorks,
  selectedWorkId,
  renderStatusDot,
  onSelectWork,
  onBrowseGenre,
  labels,
}: TopRankingsSectionProps) {
  const isId = lang === "id";
  const [activeGenre, setActiveGenre] = useState<string>("");
  const [activeSubGenre, setActiveSubGenre] = useState<string>("");
  const [activeFormat, setActiveFormat] = useState<"" | "manga" | "manhwa" | "manhua">("");
  const [liveSubTags, setLiveSubTags] = useState<GenreCount[]>([]);
  const [entries, setEntries] = useState<RankedWorkEntry[]>([]);
  const [loading, setLoading] = useState(!apiOffline);
  const [initialized, setInitialized] = useState(apiOffline);

  const cacheRef = useRef<Map<string, RankedWorkEntry[]>>(new Map());
  const subGenreCacheRef = useRef<Map<string, GenreCount[]>>(new Map());

  // Only list genres that actually have titles in the catalog so users never hit 0-result dead ends.
  const allGenreOptions = useMemo(() => {
    const map = new Map<string, number>();
    for (const g of genres) {
      const k = normalizeTagKey(g.tag);
      if (k && g.count > 0) map.set(k, (map.get(k) || 0) + g.count);
    }
    if (map.size === 0) {
      for (const parent of Object.keys(GENRE_SUBGENRES)) {
        map.set(parent, 0);
      }
    }
    return Array.from(map.entries())
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
  }, [genres]);

  const visibleGenres = useMemo(() => {
    const top = genres.filter((g) => g.count > 0).slice(0, 10);
    if (activeGenre && !top.some((g) => normalizeTagKey(g.tag) === normalizeTagKey(activeGenre))) {
      const found = allGenreOptions.find(
        (g) => normalizeTagKey(g.tag) === normalizeTagKey(activeGenre),
      );
      if (found) return [...top.slice(0, 9), found];
    }
    return top;
  }, [genres, activeGenre, allGenreOptions]);

  // Load live co-occurring sub-genres when a parent genre is active
  useEffect(() => {
    setActiveSubGenre("");
    if (!activeGenre) {
      setLiveSubTags([]);
      return;
    }
    if (apiOffline) {
      const counts = new Map<string, number>();
      const parentKey = normalizeTagKey(activeGenre);
      for (const w of fallbackWorks) {
        const keys = (w.tags || []).map(normalizeTagKey);
        if (!keys.includes(parentKey)) continue;
        for (const k of keys) {
          if (k && k !== parentKey && !META_TAGS.has(k)) {
            counts.set(k, (counts.get(k) || 0) + 1);
          }
        }
      }
      setLiveSubTags(Array.from(counts.entries()).map(([tag, count]) => ({ tag, count })));
      return;
    }

    const cached = subGenreCacheRef.current.get(activeGenre);
    if (cached) {
      setLiveSubTags(cached);
      return;
    }

    const controller = new AbortController();
    fetch(`${apiBase}/v1/genres?parent=${encodeURIComponent(activeGenre)}&limit=20`, {
      signal: controller.signal,
    })
      .then((r) => (r.ok ? r.json() : { genres: [] }))
      .then((d: { genres?: GenreCount[] }) => {
        const list = Array.isArray(d.genres) ? d.genres : [];
        subGenreCacheRef.current.set(activeGenre, list);
        setLiveSubTags(list);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setLiveSubTags([]);
      });
    return () => controller.abort();
  }, [activeGenre, apiBase, apiOffline, fallbackWorks]);

  const subGenres = useMemo(
    () => resolveSubGenres(activeGenre, liveSubTags),
    [activeGenre, liveSubTags],
  );

  useEffect(() => {
    if (apiOffline) {
      const gKey = normalizeTagKey(activeGenre);
      const sgKey = normalizeTagKey(activeSubGenre);
      const local = fallbackWorks
        .filter((w) => {
          const keys = (w.tags || []).map(normalizeTagKey);
          if (gKey && !keys.includes(gKey)) return false;
          if (sgKey && !keys.includes(sgKey)) return false;
          return matchesFormatClient(w.tags, activeFormat);
        })
        .slice(0, 10)
        .map((work, idx) => ({ rank: idx + 1, work }));
      setEntries(local);
      setLoading(false);
      setInitialized(true);
      return;
    }

    const cacheKey = `${activeGenre}|${activeSubGenre}|${activeFormat}`;
    const cached = cacheRef.current.get(cacheKey);
    if (cached) {
      setEntries(cached);
      setLoading(false);
      setInitialized(true);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    const params = new URLSearchParams();
    params.set("limit", "10");
    if (activeGenre) params.set("genre", activeGenre);
    if (activeSubGenre) params.set("subgenre", activeSubGenre);
    if (activeFormat) params.set("format", activeFormat);

    fetch(`${apiBase}/v1/rankings?${params.toString()}`, {
      headers: authHeaders,
      signal: controller.signal,
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { rankings?: RankedWorkEntry[] } | null) => {
        if (data && Array.isArray(data.rankings)) {
          cacheRef.current.set(cacheKey, data.rankings);
          setEntries(data.rankings);
        }
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
      })
      .finally(() => {
        setLoading(false);
        setInitialized(true);
      });

    return () => controller.abort();
  }, [activeGenre, activeSubGenre, activeFormat, apiBase, authHeaders, apiOffline, fallbackWorks]);

  if (initialized && !loading && entries.length === 0 && !activeGenre && !activeFormat) {
    return null;
  }

  const heading = activeGenre
    ? activeSubGenre
      ? `Top 10 ${formatTagLabel(activeGenre)} · ${formatTagLabel(activeSubGenre)}`
      : `Top 10 ${formatTagLabel(activeGenre)}`
    : isId
      ? "Top 10 Katalog"
      : "Top 10 Catalog";

  return (
    <section className="rankings-section" aria-label={heading}>
      <div className="rankings-head">
        <div className="rankings-title-group">
          <h2 className="shelf-title">{heading}</h2>
          <span className="rankings-sub">
            {isId ? "Berdasarkan skor, pembaca & kelengkapan" : "Ranked by score, readers & depth"}
          </span>
        </div>

        <div className="rankings-head-actions">
          <UiSelect
            size="sm"
            searchable
            ariaLabel={isId ? "Pilih genre peringkat" : "Pick ranking genre"}
            searchPlaceholder={isId ? "Cari genre (mis. Sports)…" : "Search genre (e.g. Sports)…"}
            emptyText={isId ? "Genre tidak ditemukan." : "No matching genre."}
            value={activeGenre}
            active={Boolean(activeGenre)}
            onChange={(v) => setActiveGenre(v)}
            options={[
              { value: "", label: isId ? "Semua Genre" : "All Genres" },
              ...allGenreOptions.map((g) => ({
                value: g.tag,
                label: formatTagLabel(g.tag),
                meta: g.count > 0 ? String(g.count) : undefined,
                keywords: getSearchKeywordsForTag(g.tag),
              })),
            ]}
          />

          <UiSelect
            size="sm"
            ariaLabel={labels.formatAll}
            value={activeFormat}
            active={Boolean(activeFormat)}
            onChange={(v) => setActiveFormat(v as "" | "manga" | "manhwa" | "manhua")}
            options={[
              { value: "", label: labels.formatAll },
              { value: "manga", label: labels.formatManga },
              { value: "manhwa", label: labels.formatManhwa },
              { value: "manhua", label: labels.formatManhua },
            ]}
          />

          {(activeGenre || activeSubGenre || activeFormat) && (
            <button
              type="button"
              className="shelf-more-btn"
              onClick={() => onBrowseGenre(activeGenre, activeSubGenre, activeFormat)}
            >
              {isId ? "Lihat semua →" : "See all →"}
            </button>
          )}
        </div>
      </div>

      {visibleGenres.length > 0 && (
        <div className="rankings-genre-rail" role="tablist" aria-label="Top 10 by genre">
          <button
            type="button"
            role="tab"
            aria-selected={activeGenre === ""}
            className={activeGenre === "" ? "chip active" : "chip"}
            onClick={() => setActiveGenre("")}
          >
            {isId ? "Semua" : "All"}
          </button>
          {visibleGenres.map((g) => {
            const key = normalizeTagKey(g.tag);
            const selected = normalizeTagKey(activeGenre) === key;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={selected}
                className={selected ? "chip active" : "chip"}
                onClick={() => setActiveGenre((prev) => (normalizeTagKey(prev) === key ? "" : key))}
              >
                {formatTagLabel(key)}
                {g.count > 0 && <span className="chip-count">{g.count}</span>}
              </button>
            );
          })}
        </div>
      )}

      {activeGenre && subGenres.length > 0 && (
        <div className="rankings-subgenre-rail" role="group" aria-label="Sub-genre filter">
          <span className="rankings-subgenre-label">{isId ? "Sub-genre:" : "Sub-genre:"}</span>
          <button
            type="button"
            className={activeSubGenre === "" ? "subchip active" : "subchip"}
            onClick={() => setActiveSubGenre("")}
          >
            {isId ? "Semua" : "All"}
          </button>
          {subGenres.slice(0, 12).map((sg) => {
            const selected = normalizeTagKey(activeSubGenre) === sg.tag;
            return (
              <button
                key={sg.tag}
                type="button"
                className={selected ? "subchip active" : "subchip"}
                onClick={() =>
                  setActiveSubGenre((prev) => (normalizeTagKey(prev) === sg.tag ? "" : sg.tag))
                }
              >
                {formatTagLabel(sg.tag)}
                {sg.count > 0 && <span className="chip-count">{sg.count}</span>}
              </button>
            );
          })}
        </div>
      )}

      {entries.length === 0 ? (
        loading ? (
          <ol
            className="rankings-grid"
            aria-busy="true"
            aria-label={isId ? "Memuat peringkat" : "Loading rankings"}
          >
            {Array.from({ length: 10 }).map((_, idx) => (
              <li key={`sk-${idx}`} className="rankings-row-wrap">
                <div className="rankings-row rankings-skeleton-row" aria-hidden="true">
                  <span className="rankings-num">#{idx + 1}</span>
                  <div className="rankings-thumb skeleton-block" />
                  <div className="rankings-main">
                    <div className="skeleton-line skeleton-line-title" />
                    <div className="skeleton-line skeleton-line-sub" />
                  </div>
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <div className="rankings-empty">
            <p className="muted">
              {isId
                ? "Belum ada judul untuk kombinasi genre & sub-genre ini."
                : "No titles match this genre and sub-genre yet."}
            </p>
          </div>
        )
      ) : (
        <ol className={`rankings-grid${loading ? " is-loading" : ""}`}>
          {entries.map((item) => {
            const w = item.work;
            const chText =
              w.latestChapter != null
                ? `Ch. ${w.latestChapter}`
                : w.chapterCount
                  ? `${w.chapterCount} ch`
                  : null;
            const displayTags = (w.tags || [])
              .filter((tg) => !META_TAGS.has(tg.trim().toLowerCase()))
              .slice(0, 2);
            const medalClass =
              item.rank === 1
                ? " rank-gold"
                : item.rank === 2
                  ? " rank-silver"
                  : item.rank === 3
                    ? " rank-bronze"
                    : "";

            return (
              <li key={w.workId} className="rankings-row-wrap">
                <WorkLink
                  workId={w.workId}
                  className={selectedWorkId === w.workId ? "rankings-row active" : "rankings-row"}
                  onOpen={() => onSelectWork(w)}
                >
                  <span className={`rankings-num${medalClass}`}>#{item.rank}</span>
                  <WorkCover
                    className="rankings-thumb"
                    title={w.canonicalTitle}
                    coverUrl={w.coverUrl}
                    apiBase={apiBase}
                    eager
                  />
                  <div className="rankings-main">
                    <strong className="rankings-work-title">
                      {renderStatusDot(w.workId)}
                      {w.canonicalTitle}
                    </strong>
                    <div className="rankings-work-sub">
                      <span>
                        {[w.author, w.releaseYear].filter(Boolean).join(" · ") ||
                          (w.status ? formatTagLabel(w.status) : "—")}
                      </span>
                    </div>
                    {displayTags.length > 0 && (
                      <div className="rankings-work-tags">
                        {displayTags.map((tg) => (
                          <span key={tg} className="rankings-tag-pill">
                            {formatTagLabel(tg)}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="rankings-metrics">
                    {w.ratingCount > 0 ? (
                      <span className="rankings-score">★ {w.averageRating.toFixed(1)}</span>
                    ) : w.status ? (
                      <span className="rankings-status">{formatTagLabel(w.status)}</span>
                    ) : null}
                    {chText && <span className="rankings-ch">{chText}</span>}
                  </div>
                </WorkLink>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
