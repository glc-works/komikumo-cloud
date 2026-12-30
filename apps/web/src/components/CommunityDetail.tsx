import React, { useEffect, useMemo, useState } from "react";
import { Rating, RatingItem } from "@ui-sdk/react/rating";
import { formatTagLabel } from "../lib/formatTag";
import { cleanSynopsisParagraphs } from "../lib/formatSynopsis";
import { parseInlineSpoilers } from "../lib/spoiler";
import { UiSelect } from "./UiSelect";
import { resolveSafeCoverSrc, WorkCover } from "./WorkCover";
import { WorkLink } from "./WorkLink";

export interface WorkSummary {
  workId: string;
  canonicalTitle: string;
  averageRating: number;
  ratingCount: number;
  commentCount: number;
  userRating?: number | null;
  coverUrl?: string | null;
  author?: string | null;
  synopsis?: string | null;
  status?: string | null;
  releaseYear?: number | null;
  tags?: string[];
  chapterCount?: number;
  latestChapter?: number | null;
  isPreview?: boolean;
  /** Only sent for a single work: search engines should skip its page. */
  noindex?: boolean;
}

export interface WorkChapterMetadata {
  chapterNumber: number;
  volumeNumber?: number | null;
  chapterTitle: string;
  publishedAtMs?: number | null;
  commentCount: number;
}

export interface WorkAliasRecord {
  title: string;
  kind?: string;
}

export interface TrackerListingRecord {
  tracker: string;
  remoteId: string;
  listedTitle: string;
  url?: string | null;
}

export interface OfficialLinkRecord {
  site: string;
  url: string;
  lang?: string | null;
}

export interface WorkMetadataDetails {
  workId: string;
  aliases: WorkAliasRecord[];
  trackerListings: TrackerListingRecord[];
  officialLinks: OfficialLinkRecord[];
  scoreDistribution?: number[];
  similarWorks?: WorkSummary[];
}

export interface ReviewRecord {
  workId: string;
  authorHandle: string;
  stars: number;
  review: string;
  updatedAtMs: number;
}

export interface CommentRecord {
  id: string;
  workId: string;
  chapterNumber?: number | null;
  authorHandle: string;
  body: string;
  isSpoiler: boolean;
  createdAtMs: number;
  likeCount?: number;
  viewerLiked?: boolean;
  isOwn?: boolean;
}

import type { ReadingStatus, UserLibraryEntry } from "./LibraryPage";

interface CommunityDetailProps {
  selected: WorkSummary | null;
  onClose: () => void;
  onSelectWork: (work: WorkSummary) => void;
  fallbackSimilarWorks?: WorkSummary[];
  details?: WorkMetadataDetails | null;
  token: string;
  canSignIn?: boolean;
  onSignIn?: () => void;
  libraryEntry?: UserLibraryEntry | null;
  librarySaving?: boolean;
  onSaveLibrary?: (payload: {
    status?: ReadingStatus;
    progressChapter?: number;
    isFavorite?: boolean;
  }) => void;
  onRemoveLibrary?: () => void;
  isPreviewMode: boolean;
  webReaderUrl: string;
  apiBase: string;
  chapters: WorkChapterMetadata[];
  stars: number;
  setStars: (n: number) => void;
  reviewText: string;
  setReviewText: (v: string) => void;
  reviews: ReviewRecord[];
  comments: CommentRecord[];
  commentSort: "new" | "top";
  setCommentSort: (s: "new" | "top") => void;
  onVoteComment: (commentId: string) => void;
  chapterFilter: string;
  setChapterFilter: (v: string) => void;
  commentBody: string;
  setCommentBody: (v: string) => void;
  commentChapter: string;
  setCommentChapter: (v: string) => void;
  commentSpoiler: boolean;
  setCommentSpoiler: (v: boolean) => void;
  revealed: Record<string, boolean>;
  onReveal: (id: string) => void;
  onRateSubmit: (e: React.FormEvent) => void;
  onCommentSubmit: (e: React.FormEvent) => void;
  labels: {
    worksHeading: string;
    emptyWorks: string;
    tabOverview: string;
    tabChapters: string;
    tabDiscussions: string;
    closeDetail: string;
    scoreDistHeading: string;
    similarWorksHeading: string;
    rateHeading: string;
    reviewPlaceholder: string;
    saveRating: string;
    signInPrompt: string;
    previewReadOnly: string;
    reviewsHeading: string;
    discussionsHeading: string;
    commentSortNew: string;
    commentSortTop: string;
    inlineSpoilerHint: string;
    chaptersHeading: string;
    chaptersSearchPlaceholder: string;
    chaptersSortNewest: string;
    chaptersSortOldest: string;
    chaptersEmpty: string;
    chaptersNotice: string;
    openInMsyncBtn: string;
    continueReadingBtn: string;
    saveToLibrary: string;
    removeFromLibrary: string;
    statusReading: string;
    statusPlan: string;
    statusCompleted: string;
    statusOnHold: string;
    statusDropped: string;
    libraryFilterFav: string;
    aliasesHeading: string;
    trackersHeading: string;
    officialLinksHeading: string;
    clearChapterFilter: string;
    chapterFilterPlaceholder: string;
    commentPlaceholder: string;
    chapterNumPlaceholder: string;
    spoilerLabel: string;
    postComment: string;
    spoilerBtn: string;
    statComments: string;
  };
}

function InlineSpoilerText({ text }: { text: string }) {
  const segments = useMemo(() => parseInlineSpoilers(text), [text]);
  const [openIndices, setOpenIndices] = useState<Record<number, boolean>>({});

  return (
    <>
      {segments.map((seg, idx) =>
        seg.type === "text" ? (
          <React.Fragment key={idx}>{seg.content}</React.Fragment>
        ) : (
          <button
            key={idx}
            type="button"
            className={openIndices[idx] ? "inline-spoiler revealed" : "inline-spoiler"}
            aria-pressed={Boolean(openIndices[idx])}
            onClick={() =>
              setOpenIndices((prev) => ({
                ...prev,
                [idx]: !prev[idx],
              }))
            }
          >
            {seg.content}
          </button>
        ),
      )}
    </>
  );
}

function formatChapterDate(tsMs?: number | null): string {
  if (!tsMs || tsMs <= 0) return "";
  try {
    return new Date(tsMs).toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  } catch {
    return "";
  }
}

function formatStatusLabel(status?: string | null): string {
  if (!status) return "";
  switch (status.toLowerCase()) {
    case "ongoing":
      return "Ongoing";
    case "completed":
      return "Completed";
    case "hiatus":
      return "Hiatus";
    case "cancelled":
      return "Cancelled";
    default:
      return status;
  }
}

function formatTrackerLabel(tracker: string): string {
  switch (tracker.toLowerCase()) {
    case "anilist":
      return "AniList";
    case "mal":
      return "MyAnimeList";
    case "kitsu":
      return "Kitsu";
    case "mangadex":
      return "MangaDex";
    case "mangaupdates":
      return "MangaUpdates";
    default:
      return tracker;
  }
}

function defaultTrackerUrl(tracker: string, remoteId: string): string | null {
  const id = encodeURIComponent(remoteId);
  switch (tracker.toLowerCase()) {
    case "anilist":
      return `https://anilist.co/manga/${id}`;
    case "mal":
      return `https://myanimelist.net/manga/${id}`;
    case "kitsu":
      return `https://kitsu.app/manga/${id}`;
    case "mangadex":
      return `https://mangadex.org/title/${id}`;
    case "mangaupdates":
      return `https://www.mangaupdates.com/series/${id}`;
    default:
      return null;
  }
}

type DetailTab = "overview" | "chapters" | "discussions";

export function CommunityDetail({
  selected,
  onClose,
  onSelectWork,
  fallbackSimilarWorks = [],
  details,
  token,
  canSignIn = false,
  onSignIn,
  libraryEntry = null,
  librarySaving = false,
  onSaveLibrary,
  onRemoveLibrary,
  isPreviewMode,
  webReaderUrl,
  apiBase,
  chapters,
  stars,
  setStars,
  reviewText,
  setReviewText,
  reviews,
  comments,
  commentSort,
  setCommentSort,
  onVoteComment,
  chapterFilter,
  setChapterFilter,
  commentBody,
  setCommentBody,
  commentChapter,
  setCommentChapter,
  commentSpoiler,
  setCommentSpoiler,
  revealed,
  onReveal,
  onRateSubmit,
  onCommentSubmit,
  labels,
}: CommunityDetailProps) {
  const readOnly = isPreviewMode || Boolean(selected?.isPreview);

  const [activeTab, setActiveTab] = useState<DetailTab>("overview");
  const [chapterQuery, setChapterQuery] = useState("");
  const [chapterSort, setChapterSort] = useState<"desc" | "asc">("desc");
  const [showAllAliases, setShowAllAliases] = useState(false);
  const [showAllTags, setShowAllTags] = useState(false);

  useEffect(() => {
    setChapterQuery("");
    setShowAllAliases(false);
    setShowAllTags(false);
    setActiveTab("overview");
  }, [selected?.workId]);

  useEffect(() => {
    if (!selected) return;
    const prevTitle = document.title;
    document.title = `${selected.canonicalTitle} — Komikumo`;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.title = prevTitle;
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [selected, onClose]);

  const distinctAliases = useMemo(() => {
    if (!details || !selected || details.workId !== selected.workId) return [];
    const seen = new Set<string>([selected.canonicalTitle.trim().toLowerCase()]);
    const out: WorkAliasRecord[] = [];
    for (const alias of details.aliases || []) {
      const clean = alias.title.trim();
      const key = clean.toLowerCase();
      if (!clean || seen.has(key)) continue;
      seen.add(key);
      out.push({ title: clean, kind: alias.kind });
    }
    return out;
  }, [details, selected]);

  const trackerListings = useMemo(() => {
    if (!details || !selected || details.workId !== selected.workId) return [];
    return details.trackerListings || [];
  }, [details, selected]);

  const officialLinks = useMemo(() => {
    if (!details || !selected || details.workId !== selected.workId) return [];
    return details.officialLinks || [];
  }, [details, selected]);

  const scoreDistribution = useMemo<[number, number, number, number, number]>(() => {
    if (
      details &&
      selected &&
      details.workId === selected.workId &&
      Array.isArray(details.scoreDistribution) &&
      details.scoreDistribution.length === 5
    ) {
      return [
        details.scoreDistribution[0] || 0,
        details.scoreDistribution[1] || 0,
        details.scoreDistribution[2] || 0,
        details.scoreDistribution[3] || 0,
        details.scoreDistribution[4] || 0,
      ];
    }
    const buckets: [number, number, number, number, number] = [0, 0, 0, 0, 0];
    for (const r of reviews) {
      if (r.stars >= 1 && r.stars <= 5) buckets[r.stars - 1] += 1;
    }
    return buckets;
  }, [details, selected, reviews]);

  const similarWorks = useMemo<WorkSummary[]>(() => {
    if (
      details &&
      selected &&
      details.workId === selected.workId &&
      Array.isArray(details.similarWorks) &&
      details.similarWorks.length > 0
    ) {
      return details.similarWorks;
    }
    return fallbackSimilarWorks;
  }, [details, selected, fallbackSimilarWorks]);

  const filteredChapters = useMemo(() => {
    const q = chapterQuery.trim().toLowerCase();
    const list = q
      ? chapters.filter(
          (ch) =>
            String(ch.chapterNumber).includes(q) ||
            ch.chapterTitle.toLowerCase().includes(q) ||
            (ch.volumeNumber != null && `vol ${ch.volumeNumber}`.includes(q)),
        )
      : [...chapters];
    list.sort((a, b) =>
      chapterSort === "desc"
        ? b.chapterNumber - a.chapterNumber
        : a.chapterNumber - b.chapterNumber,
    );
    return list;
  }, [chapters, chapterQuery, chapterSort]);

  if (!selected) return null;

  const handleSelectChapter = (chNum: number) => {
    const chStr = String(chNum);
    if (chapterFilter.trim() === chStr) {
      setChapterFilter("");
    } else {
      setChapterFilter(chStr);
      setCommentChapter(chStr);
      setActiveTab("discussions");
    }
  };

  const msyncSearchUrl = `${webReaderUrl.replace(/\/+$/, "")}/?q=${encodeURIComponent(selected.canonicalTitle)}`;
  const totalIndexedChapters = Math.max(selected.chapterCount ?? 0, chapters.length);
  const coverBgSrc = resolveSafeCoverSrc(selected.coverUrl, apiBase);
  const statusLabel = formatStatusLabel(selected.status);

  return (
    <div
      className="detail-sheet-root"
      role="dialog"
      aria-modal="true"
      aria-label={selected.canonicalTitle}
    >
      <div className="detail-sheet-backdrop" onClick={onClose} aria-hidden="true" />
      <aside className="detail-sheet">
        <header className="detail-sheet-hero">
          {coverBgSrc && (
            <div
              className="detail-sheet-hero-bg"
              style={{ backgroundImage: `url("${coverBgSrc.replace(/"/g, '\\"')}")` }}
              aria-hidden="true"
            />
          )}
          <div className="detail-sheet-topbar">
            <div className="detail-sheet-status-row">
              {statusLabel && <span className="status-pill">{statusLabel}</span>}
              {selected.releaseYear && <span className="mono-pill">{selected.releaseYear}</span>}
            </div>
            <button
              type="button"
              className="sheet-close-btn"
              onClick={onClose}
              aria-label={labels.closeDetail}
              title={labels.closeDetail}
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
              >
                <line x1="6" y1="6" x2="18" y2="18" />
                <line x1="18" y1="6" x2="6" y2="18" />
              </svg>
            </button>
          </div>

          <div className="detail-sheet-hero-content">
            <WorkCover
              className="detail-sheet-cover"
              title={selected.canonicalTitle}
              coverUrl={selected.coverUrl}
              apiBase={apiBase}
              decorative={false}
              eager
            />
            <div className="detail-sheet-head">
              <h2 className="detail-sheet-title">{selected.canonicalTitle}</h2>
              {selected.author && <p className="detail-sheet-author">{selected.author}</p>}
              <div className="detail-sheet-stats">
                <span className="rating-pill">
                  ★ <strong>{selected.averageRating.toFixed(1)}</strong>
                  <span className="rating-pill-count">({selected.ratingCount})</span>
                </span>
                {selected.latestChapter != null && selected.latestChapter > 0 ? (
                  <span className="detail-stat-item">Ch. {selected.latestChapter}</span>
                ) : totalIndexedChapters > 0 ? (
                  <span className="detail-stat-item">{totalIndexedChapters} ch</span>
                ) : null}
                <span className="detail-stat-item">
                  {selected.commentCount} {labels.statComments}
                </span>
              </div>
              <div className="detail-sheet-cta">
                <a
                  href={msyncSearchUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-primary btn-sm"
                >
                  {libraryEntry ? labels.continueReadingBtn : labels.openInMsyncBtn}
                </a>

                {!readOnly && onSaveLibrary && !libraryEntry && (token || canSignIn) && (
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    disabled={librarySaving}
                    onClick={() => {
                      if (!token) {
                        onSignIn?.();
                        return;
                      }
                      onSaveLibrary({ status: "plan_to_read" });
                    }}
                  >
                    {librarySaving ? "…" : labels.saveToLibrary}
                  </button>
                )}
              </div>

              {!readOnly && onSaveLibrary && libraryEntry && (
                <div className="detail-library-bar" aria-label="Reading list controls">
                  <UiSelect
                    size="sm"
                    ariaLabel="Reading status"
                    disabled={librarySaving}
                    value={libraryEntry.status}
                    active={
                      libraryEntry.status === "reading" || libraryEntry.status === "completed"
                    }
                    onChange={(val) => {
                      if (val === "__remove__") {
                        onRemoveLibrary?.();
                        return;
                      }
                      onSaveLibrary({ status: val as ReadingStatus });
                    }}
                    options={[
                      { value: "reading", label: labels.statusReading, dotColor: "#ffc83d" },
                      { value: "plan_to_read", label: labels.statusPlan, dotColor: "#60a5fa" },
                      { value: "completed", label: labels.statusCompleted, dotColor: "#34d399" },
                      { value: "on_hold", label: labels.statusOnHold, dotColor: "#fbbf24" },
                      { value: "dropped", label: labels.statusDropped, dotColor: "#f87171" },
                      ...(onRemoveLibrary
                        ? [
                            {
                              value: "__remove__",
                              label: labels.removeFromLibrary,
                              danger: true,
                              separatorBefore: true,
                            },
                          ]
                        : []),
                    ]}
                  />

                  <div className="progress-stepper">
                    <button
                      type="button"
                      className="stepper-btn"
                      disabled={librarySaving || (libraryEntry.progressChapter ?? 0) <= 0}
                      aria-label="Decrease chapter progress"
                      onClick={() => {
                        const cur = libraryEntry.progressChapter ?? 0;
                        const next = Math.max(0, Math.floor(cur) - 1);
                        onSaveLibrary({ progressChapter: next });
                      }}
                    >
                      −
                    </button>
                    <span className="stepper-val">
                      Ch. {libraryEntry.progressChapter ?? 0}
                      {selected.latestChapter != null && selected.latestChapter > 0
                        ? ` / ${selected.latestChapter}`
                        : ""}
                    </span>
                    <button
                      type="button"
                      className="stepper-btn"
                      disabled={librarySaving}
                      aria-label="Increase chapter progress"
                      onClick={() => {
                        const cur = libraryEntry.progressChapter ?? 0;
                        const next = Math.floor(cur) + 1;
                        onSaveLibrary({
                          progressChapter: next,
                          status:
                            libraryEntry.status === "plan_to_read"
                              ? "reading"
                              : libraryEntry.status,
                        });
                      }}
                    >
                      +
                    </button>
                  </div>

                  <button
                    type="button"
                    className={libraryEntry.isFavorite ? "fav-toggle-btn active" : "fav-toggle-btn"}
                    disabled={librarySaving}
                    aria-pressed={libraryEntry.isFavorite}
                    aria-label={labels.libraryFilterFav}
                    title={labels.libraryFilterFav}
                    onClick={() => onSaveLibrary({ isFavorite: !libraryEntry.isFavorite })}
                  >
                    {libraryEntry.isFavorite ? "★" : "☆"}
                  </button>
                </div>
              )}
            </div>
          </div>

          {selected.tags && selected.tags.length > 0 && (
            <div className="detail-sheet-tags">
              {(showAllTags ? selected.tags : selected.tags.slice(0, 8)).map((tag) => (
                <span key={tag} className="tag-pill">
                  {formatTagLabel(tag)}
                </span>
              ))}
              {selected.tags.length > 8 && (
                <button
                  type="button"
                  className="tag-pill tag-pill-more"
                  onClick={() => setShowAllTags((v) => !v)}
                >
                  {showAllTags ? "−" : `+${selected.tags.length - 8}`}
                </button>
              )}
            </div>
          )}
        </header>

        <nav className="detail-sheet-tabs" role="tablist" aria-label="Detail sections">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "overview"}
            className={activeTab === "overview" ? "sheet-tab active" : "sheet-tab"}
            onClick={() => setActiveTab("overview")}
          >
            {labels.tabOverview}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "chapters"}
            className={activeTab === "chapters" ? "sheet-tab active" : "sheet-tab"}
            onClick={() => setActiveTab("chapters")}
          >
            {labels.tabChapters}
            {chapters.length > 0 && <span className="sheet-tab-count">{chapters.length}</span>}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "discussions"}
            className={activeTab === "discussions" ? "sheet-tab active" : "sheet-tab"}
            onClick={() => setActiveTab("discussions")}
          >
            {labels.tabDiscussions}
            {(comments.length > 0 || selected.commentCount > 0) && (
              <span className="sheet-tab-count">
                {Math.max(comments.length, selected.commentCount)}
              </span>
            )}
          </button>
        </nav>

        <div className="detail-sheet-body">
          {activeTab === "overview" && (
            <div className="sheet-section-stack">
              {(() => {
                const paras = cleanSynopsisParagraphs(selected.synopsis);
                if (paras.length === 0) return null;
                return (
                  <div className="detail-synopsis">
                    {paras.map((para, idx) => (
                      <p key={idx}>{para}</p>
                    ))}
                  </div>
                );
              })()}

              {(distinctAliases.length > 0 ||
                trackerListings.length > 0 ||
                officialLinks.length > 0) && (
                <div className="detail-meta-grid">
                  {distinctAliases.length > 0 && (
                    <div className="detail-meta-block">
                      <span className="detail-meta-label">{labels.aliasesHeading}</span>
                      <div className="alias-list">
                        {(showAllAliases ? distinctAliases : distinctAliases.slice(0, 8)).map(
                          (a) => (
                            <span key={a.title} className="alias-chip">
                              {a.title}
                            </span>
                          ),
                        )}
                        {distinctAliases.length > 8 && (
                          <button
                            type="button"
                            className="chip"
                            onClick={() => setShowAllAliases((v) => !v)}
                          >
                            {showAllAliases ? "−" : `+${distinctAliases.length - 8}`}
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {trackerListings.length > 0 && (
                    <div className="detail-meta-block">
                      <span className="detail-meta-label">{labels.trackersHeading}</span>
                      <div className="tracker-list">
                        {trackerListings.map((tr) => {
                          const href = tr.url || defaultTrackerUrl(tr.tracker, tr.remoteId);
                          const showTitle =
                            tr.listedTitle &&
                            tr.listedTitle.trim().toLowerCase() !==
                              selected.canonicalTitle.trim().toLowerCase();
                          const inner = (
                            <>
                              <span className="tracker-badge-name">
                                {formatTrackerLabel(tr.tracker)}
                              </span>
                              <span className="tracker-badge-title">
                                {showTitle ? tr.listedTitle : `#${tr.remoteId}`}
                              </span>
                            </>
                          );
                          return href ? (
                            <a
                              key={`${tr.tracker}:${tr.remoteId}`}
                              className="tracker-badge"
                              href={href}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              {inner} ↗
                            </a>
                          ) : (
                            <span key={`${tr.tracker}:${tr.remoteId}`} className="tracker-badge">
                              {inner}
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {officialLinks.length > 0 && (
                    <div className="detail-meta-block">
                      <span className="detail-meta-label">{labels.officialLinksHeading}</span>
                      <div className="tracker-list">
                        {officialLinks.map((lk) => (
                          <a
                            key={`${lk.site}:${lk.url}`}
                            className="tracker-badge"
                            href={lk.url}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            <span className="tracker-badge-name">{lk.site}</span>
                            {lk.lang && <span className="tracker-badge-title">{lk.lang}</span>} ↗
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {(() => {
                const totalScores = scoreDistribution.reduce((a, b) => a + b, 0);
                const maxBucket = Math.max(1, ...scoreDistribution);
                if (totalScores === 0) return null;
                return (
                  <div className="sheet-card">
                    <h3>{labels.scoreDistHeading}</h3>
                    <div className="score-dist-list">
                      {[5, 4, 3, 2, 1].map((starNum) => {
                        const count = scoreDistribution[starNum - 1];
                        const pct = Math.round((count / totalScores) * 100);
                        const barWidth =
                          count > 0 ? Math.max(6, Math.round((count / maxBucket) * 100)) : 0;
                        return (
                          <div key={starNum} className="score-dist-row">
                            <span className="score-dist-label">{starNum}★</span>
                            <div className="score-dist-track" aria-hidden="true">
                              <div className="score-dist-fill" style={{ width: `${barWidth}%` }} />
                            </div>
                            <span className="score-dist-val">
                              {count} <span className="score-dist-pct">({pct}%)</span>
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              <div className="sheet-card">
                <h3>{labels.rateHeading}</h3>
                {readOnly ? (
                  <p className="muted">{labels.previewReadOnly}</p>
                ) : token ? (
                  <form className="stack" onSubmit={onRateSubmit}>
                    <div className="star-row">
                      <Rating
                        className="uisdk-rating"
                        value={stars}
                        max={5}
                        previewOnHover
                        onValueChange={(next) => {
                          if (next != null) setStars(next);
                        }}
                      >
                        <RatingItem
                          className={(s) =>
                            s.fill > 0 || s.highlighted ? "star-btn active" : "star-btn"
                          }
                        >
                          ★
                        </RatingItem>
                      </Rating>
                      <span className="meta">{stars} / 5</span>
                    </div>
                    <textarea
                      className="input"
                      rows={2}
                      value={reviewText}
                      onChange={(e) => setReviewText(e.target.value)}
                      placeholder={labels.reviewPlaceholder}
                    />
                    <div>
                      <button className="btn-primary btn-sm" type="submit">
                        {labels.saveRating}
                      </button>
                    </div>
                  </form>
                ) : (
                  <p className="muted" style={{ margin: 0 }}>
                    {labels.signInPrompt}
                  </p>
                )}
              </div>

              {reviews.length > 0 && (
                <div>
                  <h3 className="sheet-subhead">{labels.reviewsHeading}</h3>
                  <ul className="comment-list">
                    {reviews.map((r, i) => (
                      <li key={`${r.authorHandle}-${i}`} className="comment-card">
                        <div className="comment-head">
                          <strong>{r.authorHandle}</strong>
                          <span className="pill gold-pill">{"★".repeat(r.stars)}</span>
                        </div>
                        <p>
                          <InlineSpoilerText text={r.review} />
                        </p>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {similarWorks.length > 0 && (
                <div>
                  <h3 className="sheet-subhead">{labels.similarWorksHeading}</h3>
                  <div className="similar-grid">
                    {similarWorks.slice(0, 6).map((sim) => (
                      <WorkLink
                        key={sim.workId}
                        workId={sim.workId}
                        className="similar-card"
                        onOpen={() => onSelectWork(sim)}
                      >
                        <div className="similar-cover-wrap">
                          <WorkCover
                            className="similar-cover"
                            title={sim.canonicalTitle}
                            coverUrl={sim.coverUrl}
                            apiBase={apiBase}
                            eager
                          />
                          {sim.ratingCount > 0 && (
                            <span className="similar-rating">★ {sim.averageRating.toFixed(1)}</span>
                          )}
                        </div>
                        <span className="similar-title">{sim.canonicalTitle}</span>
                      </WorkLink>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === "chapters" && (
            <div className="sheet-section-stack">
              <div className="section-head wrap-head" style={{ marginBottom: 0 }}>
                <p className="meta" style={{ margin: 0 }}>
                  {labels.chaptersNotice}
                </p>
                <div className="inline-form">
                  {chapters.length > 3 && (
                    <input
                      className="input-sm"
                      type="search"
                      value={chapterQuery}
                      onChange={(e) => setChapterQuery(e.target.value)}
                      placeholder={labels.chaptersSearchPlaceholder}
                    />
                  )}
                  {chapters.length > 1 && (
                    <button
                      type="button"
                      className="chip"
                      onClick={() => setChapterSort((s) => (s === "desc" ? "asc" : "desc"))}
                    >
                      {chapterSort === "desc"
                        ? labels.chaptersSortNewest
                        : labels.chaptersSortOldest}
                    </button>
                  )}
                </div>
              </div>

              {filteredChapters.length === 0 ? (
                <p className="muted">{labels.chaptersEmpty}</p>
              ) : (
                <ul className="chapter-index-list">
                  {filteredChapters.map((ch) => {
                    const isSelected = chapterFilter.trim() === String(ch.chapterNumber);
                    const dateText = formatChapterDate(ch.publishedAtMs);
                    return (
                      <li key={ch.chapterNumber}>
                        <button
                          type="button"
                          className={isSelected ? "chapter-index-row active" : "chapter-index-row"}
                          onClick={() => handleSelectChapter(ch.chapterNumber)}
                        >
                          <div className="chapter-row-main">
                            <span className="chapter-num-mono">Ch. {ch.chapterNumber}</span>
                            {ch.volumeNumber != null && (
                              <span className="pill">Vol. {ch.volumeNumber}</span>
                            )}
                            <span
                              className={
                                ch.chapterTitle ? "chapter-title-text" : "chapter-title-text muted"
                              }
                            >
                              {ch.chapterTitle || `Chapter ${ch.chapterNumber}`}
                            </span>
                          </div>
                          <div className="chapter-meta-right">
                            {dateText && <span className="meta">{dateText}</span>}
                            {ch.commentCount > 0 && (
                              <span
                                className="pill"
                                style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
                              >
                                <svg
                                  width="11"
                                  height="11"
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="2.1"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  aria-hidden="true"
                                >
                                  <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                                </svg>
                                {ch.commentCount}
                              </span>
                            )}
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}

          {activeTab === "discussions" && (
            <div className="sheet-section-stack">
              <div className="section-head wrap-head" style={{ marginBottom: 0 }}>
                <div className="inline-form">
                  <div
                    className="segmented-control compact-seg"
                    role="tablist"
                    aria-label="Sort discussions"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={commentSort === "new"}
                      className={commentSort === "new" ? "seg-btn active" : "seg-btn"}
                      onClick={() => setCommentSort("new")}
                    >
                      {labels.commentSortNew}
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={commentSort === "top"}
                      className={commentSort === "top" ? "seg-btn active" : "seg-btn"}
                      onClick={() => setCommentSort("top")}
                    >
                      {labels.commentSortTop}
                    </button>
                  </div>
                  {chapterFilter.trim() && (
                    <button
                      type="button"
                      className="chip active"
                      onClick={() => setChapterFilter("")}
                    >
                      Ch. {chapterFilter.trim()} ×
                    </button>
                  )}
                </div>
                <input
                  className="input-sm"
                  type="text"
                  value={chapterFilter}
                  onChange={(e) => setChapterFilter(e.target.value)}
                  placeholder={labels.chapterFilterPlaceholder}
                />
              </div>

              {!readOnly && token ? (
                <form className="stack" onSubmit={onCommentSubmit}>
                  <textarea
                    className="input"
                    rows={2}
                    value={commentBody}
                    onChange={(e) => setCommentBody(e.target.value)}
                    placeholder={labels.commentPlaceholder}
                    required
                  />
                  <span className="meta" style={{ fontSize: "0.75rem" }}>
                    {labels.inlineSpoilerHint}
                  </span>
                  <div className="inline-form">
                    <input
                      className="input-sm"
                      type="number"
                      step="0.1"
                      value={commentChapter}
                      onChange={(e) => setCommentChapter(e.target.value)}
                      placeholder={labels.chapterNumPlaceholder}
                    />
                    <label className="checkbox-label">
                      <input
                        type="checkbox"
                        checked={commentSpoiler}
                        onChange={(e) => setCommentSpoiler(e.target.checked)}
                      />
                      {labels.spoilerLabel}
                    </label>
                    <button className="btn-primary btn-sm" type="submit">
                      {labels.postComment}
                    </button>
                  </div>
                </form>
              ) : (
                <p className="muted" style={{ margin: 0 }}>
                  {readOnly ? labels.previewReadOnly : labels.signInPrompt}
                </p>
              )}

              {comments.length === 0 ? (
                <p className="muted">—</p>
              ) : (
                <ul className="comment-list">
                  {comments.map((c) => {
                    const isHidden = c.isSpoiler && !revealed[c.id];
                    const likes = c.likeCount ?? 0;
                    return (
                      <li key={c.id} className="comment-card">
                        <div className="comment-head">
                          <div className="inline-form" style={{ gap: 6 }}>
                            <strong>{c.authorHandle}</strong>
                            {c.chapterNumber != null && (
                              <span className="pill">Ch. {c.chapterNumber}</span>
                            )}
                          </div>
                          <button
                            type="button"
                            className={c.viewerLiked ? "upvote-btn active" : "upvote-btn"}
                            disabled={readOnly || !token}
                            onClick={() => onVoteComment(c.id)}
                            title={readOnly || !token ? labels.signInPrompt : "Upvote"}
                            aria-pressed={Boolean(c.viewerLiked)}
                          >
                            <svg
                              width="12"
                              height="12"
                              viewBox="0 0 24 24"
                              fill={c.viewerLiked ? "currentColor" : "none"}
                              stroke="currentColor"
                              strokeWidth="2.2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              aria-hidden="true"
                            >
                              <path d="M12 4l-7 8h4v8h6v-8h4z" />
                            </svg>
                            <span>{likes}</span>
                          </button>
                        </div>
                        {isHidden ? (
                          <button
                            type="button"
                            className="spoiler-btn"
                            onClick={() => onReveal(c.id)}
                          >
                            {labels.spoilerBtn}
                          </button>
                        ) : (
                          <p>
                            <InlineSpoilerText text={c.body} />
                          </p>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
