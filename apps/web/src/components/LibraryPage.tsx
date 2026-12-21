import { useMemo, useState } from "react";
import { WorkCover } from "./WorkCover";
import type { WorkSummary } from "./CommunityDetail";
import {
  ListMosaicCover,
  visibilityLabel,
  type ListVisibility,
  type MyListsResponse,
  type UserListSummary,
} from "./ListsPage";
import type { Lang } from "../lib/i18n";

export type ReadingStatus = "reading" | "plan_to_read" | "completed" | "on_hold" | "dropped";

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
  myLists?: MyListsResponse;
  onSelectWork: (work: WorkSummary) => void;
  onQuickIncrement: (entry: UserLibraryEntry) => void;
  onSignIn: () => void;
  onBrowseCatalog: () => void;
  onOpenList?: (slug: string) => void;
  onBrowseLists?: () => void;
  onUpdateList?: (
    listId: string,
    patch: { visibility?: ListVisibility; isNsfw?: boolean },
  ) => Promise<void> | void;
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
  myLists,
  onSelectWork,
  onQuickIncrement,
  onSignIn,
  onBrowseCatalog,
  onOpenList,
  onBrowseLists,
  onUpdateList,
  labels,
}: LibraryPageProps) {
  const [section, setSection] = useState<"titles" | "lists">("titles");
  const [filterTab, setFilterTab] = useState<FilterTab>("all");
  const [search, setSearch] = useState("");
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);
  const ownedLists: UserListSummary[] = myLists?.owned ?? [];
  const followedLists: UserListSummary[] = myLists?.following ?? [];
  const totalLists = ownedLists.length + followedLists.length;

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
          {onOpenList && (
            <div className="library-section-switch" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={section === "titles"}
                className={section === "titles" ? "chip active" : "chip"}
                onClick={() => setSection("titles")}
              >
                {lang === "id" ? "Judul" : "Titles"}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={section === "lists"}
                className={section === "lists" ? "chip active" : "chip"}
                onClick={() => setSection("lists")}
              >
                {lang === "id" ? "List & Kategori" : "Lists & Categories"}
                {totalLists > 0 && <span className="chip-count">{totalLists}</span>}
              </button>
            </div>
          )}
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

      {section === "lists" && onOpenList ? (
        <section className="library-lists-panel">
          <div className="library-lists-intro">
            <p className="muted">
              {lang === "id"
                ? "Kategori yang disinkronkan dari Akun GLC muncul di sini (default Privat). Ubah ke Link Saja atau Publik untuk membagikan daftar bacaanmu ke teman."
                : "Categories synced via your GLC Account appear here (Private by default). Switch any list to Unlisted or Public to share it with friends."}
            </p>
            {onBrowseLists && (
              <button type="button" className="btn-secondary btn-sm" onClick={onBrowseLists}>
                {lang === "id" ? "Jelajahi List Komunitas →" : "Explore Community Lists →"}
              </button>
            )}
          </div>

          {totalLists === 0 ? (
            <div className="empty-catalog-state">
              <strong className="library-empty-title">
                {lang === "id"
                  ? "Belum ada List atau Kategori tersinkron."
                  : "No lists or synced categories yet."}
              </strong>
              <p className="muted">
                {lang === "id"
                  ? "Sinkronkan aplikasi Komikumo dengan Akun GLC atau buat list baru di halaman List."
                  : "Sync Komikumo with your GLC Account or create a new list from the Lists page."}
              </p>
              {onBrowseLists && (
                <button type="button" className="btn-primary btn-sm" onClick={onBrowseLists}>
                  {lang === "id" ? "Buka Halaman List" : "Open Lists Page"}
                </button>
              )}
            </div>
          ) : (
            <div className="lists-grid">
              {[...ownedLists, ...followedLists].map((list) => {
                const shareUrl = `${window.location.origin}/l/${encodeURIComponent(list.slug)}`;
                return (
                  <article key={list.listId} className="list-card">
                    <button
                      type="button"
                      className="list-card-cover-wrap"
                      onClick={() => onOpenList(list.slug)}
                    >
                      <ListMosaicCover
                        covers={list.previewCovers}
                        title={list.title}
                        apiBase={apiBase}
                        blurred={list.isNsfw}
                      />
                      <span className={`list-card-vis-pill pill-vis-${list.visibility}`}>
                        {visibilityLabel(list.visibility, lang)}
                      </span>
                      {list.isNsfw && <span className="list-card-nsfw-pill">18+</span>}
                    </button>
                    <div className="list-card-body">
                      <button
                        type="button"
                        className="list-card-title"
                        onClick={() => onOpenList(list.slug)}
                      >
                        {list.title}
                      </button>
                      <div className="list-card-foot">
                        <span>
                          {list.isOwner
                            ? lang === "id"
                              ? "Milikku"
                              : "Owned"
                            : `${lang === "id" ? "Diikuti" : "Following"} · @${list.ownerHandle}`}{" "}
                          · {list.itemCount} {labels.statWorks} · {list.followerCount}{" "}
                          {lang === "id" ? "pengikut" : "followers"}
                        </span>
                      </div>
                      {list.isOwner && onUpdateList && (
                        <div className="list-card-quick-controls">
                          <select
                            aria-label={
                              lang === "id"
                                ? `Visibilitas ${list.title}`
                                : `Visibility for ${list.title}`
                            }
                            value={list.visibility}
                            onChange={(e) =>
                              void onUpdateList(list.listId, {
                                visibility: e.target.value as ListVisibility,
                              })
                            }
                          >
                            <option value="private">{lang === "id" ? "Privat" : "Private"}</option>
                            <option value="unlisted">
                              {lang === "id" ? "Link Saja" : "Unlisted"}
                            </option>
                            <option value="public">{lang === "id" ? "Publik" : "Public"}</option>
                          </select>
                          <button
                            type="button"
                            className="btn-link-inline"
                            onClick={() => {
                              navigator.clipboard?.writeText(shareUrl).catch(() => {});
                              setCopiedSlug(list.slug);
                              window.setTimeout(
                                () => setCopiedSlug((cur) => (cur === list.slug ? null : cur)),
                                2000,
                              );
                            }}
                          >
                            {copiedSlug === list.slug
                              ? lang === "id"
                                ? "✓ Disalin"
                                : "✓ Copied"
                              : lang === "id"
                                ? "Salin Link"
                                : "Copy Link"}
                          </button>
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      ) : (
        <>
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
              <p className="muted">
                {lang === "id" ? "Memuat pustakamu…" : "Loading your library…"}
              </p>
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
        </>
      )}
    </main>
  );
}
