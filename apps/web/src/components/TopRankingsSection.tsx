import React, { useEffect, useMemo, useRef, useState } from "react";
import { formatTagLabel } from "../lib/formatTag";
import type { Lang } from "../lib/i18n";
import type { WorkSummary } from "./CommunityDetail";
import { UiSelect } from "./UiSelect";
import { WorkCover } from "./WorkCover";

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
  onBrowseGenre: (tag: string, format: "" | "manga" | "manhwa" | "manhua") => void;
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
  const [activeFormat, setActiveFormat] = useState<"" | "manga" | "manhwa" | "manhua">("");
  const [entries, setEntries] = useState<RankedWorkEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const cacheRef = useRef<Map<string, RankedWorkEntry[]>>(new Map());

  const visibleGenres = useMemo(() => genres.slice(0, 10), [genres]);

  useEffect(() => {
    if (apiOffline) {
      const local = fallbackWorks
        .filter((w) => {
          if (activeGenre && !(w.tags || []).some((t) => t.toLowerCase() === activeGenre)) {
            return false;
          }
          return matchesFormatClient(w.tags, activeFormat);
        })
        .slice(0, 10)
        .map((work, idx) => ({ rank: idx + 1, work }));
      setEntries(local);
      return;
    }

    const cacheKey = `${activeGenre}|${activeFormat}`;
    const cached = cacheRef.current.get(cacheKey);
    if (cached) {
      setEntries(cached);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    const params = new URLSearchParams();
    params.set("limit", "10");
    if (activeGenre) params.set("genre", activeGenre);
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
      .finally(() => setLoading(false));

    return () => controller.abort();
  }, [activeGenre, activeFormat, apiBase, authHeaders, apiOffline, fallbackWorks]);

  if (!loading && entries.length === 0 && !activeGenre && !activeFormat) {
    return null;
  }

  const heading = activeGenre
    ? `Top 10 ${formatTagLabel(activeGenre)}`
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
          {(activeGenre || activeFormat) && (
            <button
              type="button"
              className="shelf-more-btn"
              onClick={() => onBrowseGenre(activeGenre, activeFormat)}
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
          {visibleGenres.map((g) => (
            <button
              key={g.tag}
              type="button"
              role="tab"
              aria-selected={activeGenre === g.tag}
              className={activeGenre === g.tag ? "chip active" : "chip"}
              onClick={() => setActiveGenre((prev) => (prev === g.tag ? "" : g.tag))}
            >
              {formatTagLabel(g.tag)}
              <span className="chip-count">{g.count}</span>
            </button>
          ))}
        </div>
      )}

      {entries.length === 0 ? (
        <div className="rankings-empty">
          <p className="muted">
            {loading
              ? isId
                ? "Memuat peringkat…"
                : "Loading rankings…"
              : isId
                ? "Belum ada judul untuk kombinasi genre & format ini."
                : "No titles match this genre and format yet."}
          </p>
        </div>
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
                <button
                  type="button"
                  className={
                    selectedWorkId === w.workId ? "rankings-row active" : "rankings-row"
                  }
                  onClick={() => onSelectWork(w)}
                >
                  <span className={`rankings-num${medalClass}`}>#{item.rank}</span>
                  <WorkCover
                    className="rankings-thumb"
                    title={w.canonicalTitle}
                    coverUrl={w.coverUrl}
                    apiBase={apiBase}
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
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
