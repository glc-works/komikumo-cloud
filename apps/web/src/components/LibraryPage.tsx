import { useMemo, useState } from "react";
import { WorkCover } from "./WorkCover";
import type { WorkSummary } from "./CommunityDetail";
import type { Lang } from "../lib/i18n";

export type ReadingStatus =
  | "reading"
  | "plan_to_read"
  | "completed"
  | "on_hold"
  | "dropped";

export interface UserLibraryEntry {
  work: WorkSummary;
  status: ReadingStatus;
  progressChapter?: number | null;
  isFavorite: boolean;
  updatedAtMs: number;
}

export const READING_STATUSES: readonly ReadingStatus[] = [
  "reading",
  "plan_to_read",
  "completed",
  "on_hold",
  "dropped",
] as const;

export function formatReadingStatus(
  status: string,
  labels: {
    statusReading: string;
    statusPlan: string;
    statusCompleted: string;
    statusOnHold: string;
    statusDropped: string;
  },
): string {
  switch (status) {
    case "reading":
      return labels.statusReading;
    case "plan_to_read":
      return labels.statusPlan;
    case "completed":
      return labels.statusCompleted;
    case "on_hold":
      return labels.statusOnHold;
    case "dropped":
      return labels.statusDropped;
    default:
      return labels.statusPlan;
  }
}

interface LibraryPageProps {
  lang: Lang;
  token: string;
  canSignIn: boolean;
  apiBase: string;
  webReaderUrl: string;
  entries: UserLibraryEntry[];
  loading: boolean;
  savingWorkId: string | null;
  selectedWorkId: string | null;
  onSelectWork: (work: WorkSummary) => void;
  onQuickIncrement: (entry: UserLibraryEntry) => void;
  onSignIn: () => void;
  onBrowseCatalog: () => void;
  labels: {
    libraryHeading: string;
    librarySignInTitle: string;
    librarySignInDesc: string;
    libraryEmpty: string;
    libraryEmptyHint: string;
    libraryExploreBtn: string;
    librarySearchPlaceholder: string;
    libraryFilterAll: string;
    libraryFilterFav: string;
    statusReading: string;
    statusPlan: string;
    statusCompleted: string;
    statusOnHold: string;
    statusDropped: string;
    continueReadingBtn: string;
    navWebReader: string;
    signIn: string;
    statWorks: string;
  };
}

type FilterTab = "all" | ReadingStatus | "favorites";

export function LibraryPage({
  lang,
  token,
  canSignIn,
  apiBase,
  webReaderUrl,
  entries,
  loading,
  savingWorkId,
  selectedWorkId,
  onSelectWork,
  onQuickIncrement,
  onSignIn,
  onBrowseCatalog,
  labels,
}: LibraryPageProps) {
  const [filterTab, setFilterTab] = useState<FilterTab>("all");
  const [search, setSearch] = useState("");

  const counts = useMemo(() => {
    const map: Record<FilterTab, number> = {
      all: entries.length,
      reading: 0,
      plan_to_read: 0,
      completed: 0,
      on_hold: 0,
      dropped: 0,
      favorites: 0,
    };
    for (const e of entries) {
      if (e.status in map) {
        map[e.status] += 1;
      }
      if (e.isFavorite) {
        map.favorites += 1;
      }
    }
    return map;
  }, [entries]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((e) => {
      if (filterTab === "favorites" && !e.isFavorite) return false;
      if (filterTab !== "all" && filterTab !== "favorites" && e.status !== filterTab) {
        return false;
      }
      if (!q) return true;
      return (
        e.work.canonicalTitle.toLowerCase().includes(q) ||
        (e.work.author || "").toLowerCase().includes(q)
      );
    });
  }, [entries, filterTab, search]);

  if (!token) {
    return (
      <main className="library-page">
        <div className="library-gate-card">
          <div className="library-gate-icon" aria-hidden="true">
            <svg
              width="26"
              height="26"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
            </svg>
          </div>
          <h1 className="library-gate-title">{labels.librarySignInTitle}</h1>
          <p className="library-gate-desc">{labels.librarySignInDesc}</p>
          <div className="library-gate-actions">
            {canSignIn && (
              <button type="button" className="btn-primary" onClick={onSignIn}>
                {labels.signIn} · GLC Account
              </button>
            )}
            <a
              className="btn-secondary"
              href={webReaderUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              {labels.navWebReader}
            </a>
            <button type="button" className="btn-ghost" onClick={onBrowseCatalog}>
              {labels.libraryExploreBtn}
            </button>
          </div>
        </div>
      </main>
    );
  }

  const readerBase = webReaderUrl.replace(/\/+$/, "");

  return (
    <main className="library-page">
      <div className="hub-bar">
        <div className="hub-heading">
          <h1 className="hub-title">{labels.libraryHeading}</h1>
          <span className="hub-count-pill">
            {counts.all} {labels.statWorks}
            {counts.reading > 0
              ? ` · ${counts.reading} ${lang === "id" ? "dibaca" : "reading"}`
              : ""}
            {counts.completed > 0
              ? ` · ${counts.completed} ${lang === "id" ? "selesai" : "done"}`
              : ""}
          </span>
        </div>

        <div className="hub-bar-right">
          <a
            className="btn-secondary btn-sm"
            href={webReaderUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            {labels.navWebReader}
          </a>
        </div>
      </div>

      {entries.length > 0 && (
        <div className="catalog-controls">
          <div className="catalog-controls-primary">
            <label className="search-field">
              <svg
                className="search-field-icon"
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="7.5" />
                <line x1="20.5" y1="20.5" x2="16.4" y2="16.4" />
              </svg>
              <input
                className="search-field-input"
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={labels.librarySearchPlaceholder}
              />
            </label>
          </div>

          <div className="filter-rail" role="tablist" aria-label="Filter library status">
            {(
              [
                { id: "all", label: labels.libraryFilterAll },
                { id: "reading", label: labels.statusReading },
                { id: "plan_to_read", label: labels.statusPlan },
                { id: "completed", label: labels.statusCompleted },
                { id: "on_hold", label: labels.statusOnHold },
                { id: "dropped", label: labels.statusDropped },
                { id: "favorites", label: `★ ${labels.libraryFilterFav}` },
              ] as { id: FilterTab; label: string }[]
            ).map((tab) => {
              const cnt = counts[tab.id];
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={filterTab === tab.id}
                  className={filterTab === tab.id ? "chip active" : "chip"}
                  onClick={() => setFilterTab(tab.id)}
                >
                  {tab.label}
                  {cnt > 0 && <span className="chip-count">{cnt}</span>}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {loading && entries.length === 0 ? (
        <div className="empty-catalog-state">
          <p className="muted">{lang === "id" ? "Memuat pustakamu…" : "Loading your library…"}</p>
        </div>
      ) : entries.length === 0 ? (
        <div className="empty-catalog-state">
          <strong className="library-empty-title">{labels.libraryEmpty}</strong>
          <p className="muted">{labels.libraryEmptyHint}</p>
          <button type="button" className="btn-primary btn-sm" onClick={onBrowseCatalog}>
            {labels.libraryExploreBtn}
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="empty-catalog-state">
          <p className="muted">
            {lang === "id"
              ? "Tidak ada judul di kategori ini."
              : "No titles match this filter."}
          </p>
        </div>
      ) : (
        <div className="catalog-grid">
          {filtered.map((entry) => {
            const w = entry.work;
            const statusText = formatReadingStatus(entry.status, labels);
            const curCh = entry.progressChapter;
            const progressLabel =
              curCh != null
                ? w.latestChapter != null && w.latestChapter > 0
                  ? `Ch. ${curCh} / ${w.latestChapter}`
                  : `Ch. ${curCh}`
                : w.latestChapter != null
                  ? `Ch. ${w.latestChapter}`
                  : null;
            const readerLink = `${readerBase}/?q=${encodeURIComponent(w.canonicalTitle)}`;
            const isSaving = savingWorkId === w.workId;

            return (
              <div key={w.workId} className="library-card-shell">
                <button
                  type="button"
                  className={
                    selectedWorkId === w.workId ? "catalog-card active" : "catalog-card"
                  }
                  onClick={() => onSelectWork(w)}
                >
                  <div className="catalog-cover-wrap">
                    <WorkCover
                      className="catalog-cover"
                      title={w.canonicalTitle}
                      coverUrl={w.coverUrl}
                      apiBase={apiBase}
                    />
                    <div className="catalog-cover-scrim" aria-hidden="true" />
                    <span className={`library-status-pill status-${entry.status}`}>
                      {statusText}
                    </span>
                    {entry.isFavorite && (
                      <span className="library-fav-badge" title={labels.libraryFilterFav}>
                        ★
                      </span>
                    )}
                  </div>
                  <div className="catalog-card-meta">
                    <strong className="catalog-card-title">{w.canonicalTitle}</strong>
                    <div className="catalog-card-sub">
                      <span className="catalog-card-author">
                        {w.author || (w.status ? w.status : "—")}
                      </span>
                      {progressLabel && (
                        <span className="library-card-progress">{progressLabel}</span>
                      )}
                    </div>
                  </div>
                </button>
                <div className="library-card-actions">
                  <button
                    type="button"
                    className="library-quick-btn"
                    disabled={isSaving}
                    onClick={() => onQuickIncrement(entry)}
                    title={lang === "id" ? "Tambah 1 chapter dibaca" : "Increment read chapter"}
                  >
                    {isSaving ? "…" : "+1 Ch"}
                  </button>
                  <a
                    className="library-continue-link"
                    href={readerLink}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {labels.continueReadingBtn}
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </main>
  );
}
