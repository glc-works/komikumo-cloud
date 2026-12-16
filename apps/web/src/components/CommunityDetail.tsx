import React, { useEffect, useMemo, useState } from "react";
import { Rating, RatingItem } from "@ui-sdk/react/rating";
import { WorkCover } from "./WorkCover";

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
}

export interface MetadataPatchInput {
  author?: string;
  synopsis?: string;
  status?: string;
  releaseYear?: number | null;
  tags?: string[];
}

export interface AddChapterInput {
  chapterNumber: number;
  volumeNumber?: number | null;
  chapterTitle: string;
}

interface CommunityDetailProps {
  selected: WorkSummary | null;
  details?: WorkMetadataDetails | null;
  token: string;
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
  onAddChapter?: (input: AddChapterInput) => Promise<boolean>;
  onUpdateMetadata?: (patch: MetadataPatchInput) => Promise<boolean>;
  onEnrichMetadata?: () => Promise<boolean>;
  onPromotePreview?: (work: WorkSummary) => void;
  labels: {
    worksHeading: string;
    emptyWorks: string;
    rateHeading: string;
    reviewPlaceholder: string;
    saveRating: string;
    signInPrompt: string;
    previewReadOnly: string;
    addToLiveCatalog: string;
    reviewsHeading: string;
    discussionsHeading: string;
    chaptersHeading: string;
    chaptersSearchPlaceholder: string;
    chaptersSortNewest: string;
    chaptersSortOldest: string;
    chaptersEmpty: string;
    chaptersNotice: string;
    addChapterBtn: string;
    addChapterTitlePlaceholder: string;
    addChapterVolPlaceholder: string;
    saveChapterBtn: string;
    editMetadataBtn: string;
    autoFillBtn: string;
    autoFillingBtn: string;
    saveMetadataBtn: string;
    synopsisPlaceholder: string;
    openInMsyncBtn: string;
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
  };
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

export function CommunityDetail({
  selected,
  details,
  token,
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
  onAddChapter,
  onUpdateMetadata,
  onEnrichMetadata,
  onPromotePreview,
  labels,
}: CommunityDetailProps) {
  const readOnly = isPreviewMode || Boolean(selected?.isPreview);

  const [chapterQuery, setChapterQuery] = useState("");
  const [chapterSort, setChapterSort] = useState<"desc" | "asc">("desc");
  const [showAddChapter, setShowAddChapter] = useState(false);
  const [newChNum, setNewChNum] = useState("");
  const [newChVol, setNewChVol] = useState("");
  const [newChTitle, setNewChTitle] = useState("");
  const [savingChapter, setSavingChapter] = useState(false);

  const [showEditMeta, setShowEditMeta] = useState(false);
  const [metaAuthor, setMetaAuthor] = useState("");
  const [metaStatus, setMetaStatus] = useState("");
  const [metaYear, setMetaYear] = useState("");
  const [metaSynopsis, setMetaSynopsis] = useState("");
  const [metaTags, setMetaTags] = useState("");
  const [savingMeta, setSavingMeta] = useState(false);
  const [enriching, setEnriching] = useState(false);
  const [showAllAliases, setShowAllAliases] = useState(false);

  useEffect(() => {
    setChapterQuery("");
    setShowAddChapter(false);
    setShowEditMeta(false);
    setShowAllAliases(false);
    setMetaAuthor(selected?.author || "");
    setMetaStatus(selected?.status || "");
    setMetaYear(selected?.releaseYear ? String(selected.releaseYear) : "");
    setMetaSynopsis(selected?.synopsis || "");
    setMetaTags((selected?.tags || []).join(", "));
  }, [selected?.workId]);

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
      chapterSort === "desc" ? b.chapterNumber - a.chapterNumber : a.chapterNumber - b.chapterNumber,
    );
    return list;
  }, [chapters, chapterQuery, chapterSort]);

  const handleSelectChapter = (chNum: number) => {
    const chStr = String(chNum);
    if (chapterFilter.trim() === chStr) {
      setChapterFilter("");
    } else {
      setChapterFilter(chStr);
      setCommentChapter(chStr);
    }
  };

  const handleSubmitNewChapter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onAddChapter || readOnly) return;
    const num = Number(newChNum.trim());
    if (!Number.isFinite(num) || num < 0) return;
    const vol = newChVol.trim() ? Number(newChVol.trim()) : null;
    setSavingChapter(true);
    try {
      const ok = await onAddChapter({
        chapterNumber: num,
        volumeNumber: vol != null && Number.isFinite(vol) ? vol : null,
        chapterTitle: newChTitle.trim(),
      });
      if (ok) {
        setNewChNum("");
        setNewChVol("");
        setNewChTitle("");
        setShowAddChapter(false);
      }
    } finally {
      setSavingChapter(false);
    }
  };

  const handleSubmitMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpdateMetadata || readOnly || !token) return;
    const yr = metaYear.trim() ? Number(metaYear.trim()) : null;
    const tags = metaTags
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
    setSavingMeta(true);
    try {
      const ok = await onUpdateMetadata({
        author: metaAuthor.trim() || undefined,
        synopsis: metaSynopsis.trim() || undefined,
        status: metaStatus || undefined,
        releaseYear: yr != null && Number.isFinite(yr) ? yr : null,
        tags: tags.length > 0 ? tags : undefined,
      });
      if (ok) {
        setShowEditMeta(false);
      }
    } finally {
      setSavingMeta(false);
    }
  };

  const handleEnrichClick = async () => {
    if (!onEnrichMetadata || readOnly || !token || enriching) return;
    setEnriching(true);
    try {
      await onEnrichMetadata();
    } finally {
      setEnriching(false);
    }
  };

  const msyncSearchUrl = selected
    ? `${webReaderUrl.replace(/\/+$/, "")}/?q=${encodeURIComponent(selected.canonicalTitle)}`
    : webReaderUrl;
  const totalIndexedChapters = Math.max(selected?.chapterCount ?? 0, chapters.length);

  return (
    <section className="panel detail-panel">
      {selected ? (
        <>
          <div className="detail-hero">
            <WorkCover
              className="detail-cover"
              title={selected.canonicalTitle}
              coverUrl={selected.coverUrl}
              apiBase={apiBase}
              decorative={false}
            />
            <div className="detail-hero-info">
              <h2>{selected.canonicalTitle}</h2>
              {selected.author && <p className="meta">{selected.author}</p>}
              <p className="meta">
                ★ <strong>{selected.averageRating.toFixed(1)}</strong> ({selected.ratingCount})
                {selected.status ? ` · ${formatStatusLabel(selected.status)}` : ""}
                {selected.releaseYear ? ` · ${selected.releaseYear}` : ""}
                {totalIndexedChapters > 0 ? ` · ${totalIndexedChapters} ch` : ""}
              </p>
              {selected.tags && selected.tags.length > 0 && (
                <div className="tag-row">
                  {selected.tags.map((tag) => (
                    <span key={tag} className="pill">
                      {tag}
                    </span>
                  ))}
                </div>
              )}
              <div className="detail-actions">
                <a
                  href={msyncSearchUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-secondary btn-sm"
                >
                  {labels.openInMsyncBtn}
                </a>
                {!readOnly && token && onEnrichMetadata && (
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    disabled={enriching}
                    onClick={() => void handleEnrichClick()}
                  >
                    {enriching ? labels.autoFillingBtn : labels.autoFillBtn}
                  </button>
                )}
                {!readOnly && token && onUpdateMetadata && (
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    onClick={() => setShowEditMeta((v) => !v)}
                  >
                    {labels.editMetadataBtn}
                  </button>
                )}
              </div>
            </div>
          </div>

          {selected.synopsis && <p className="detail-synopsis">{selected.synopsis}</p>}

          {(distinctAliases.length > 0 || trackerListings.length > 0 || officialLinks.length > 0) && (
            <div className="detail-meta-grid">
              {distinctAliases.length > 0 && (
                <div className="detail-meta-block">
                  <span className="detail-meta-label">{labels.aliasesHeading}</span>
                  <div className="alias-list">
                    {(showAllAliases ? distinctAliases : distinctAliases.slice(0, 8)).map((a) => (
                      <span key={a.title} className="alias-chip">
                        {a.title}
                      </span>
                    ))}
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

          {showEditMeta && !readOnly && token && (
            <form className="inline-editor stack" onSubmit={(e) => void handleSubmitMeta(e)}>
              <div className="inline-form">
                <input
                  className="input-sm"
                  value={metaAuthor}
                  onChange={(e) => setMetaAuthor(e.target.value)}
                  placeholder="Author / Artist"
                />
                <select
                  className="input-sm"
                  value={metaStatus}
                  onChange={(e) => setMetaStatus(e.target.value)}
                >
                  <option value="">Status…</option>
                  <option value="ongoing">Ongoing</option>
                  <option value="completed">Completed</option>
                  <option value="hiatus">Hiatus</option>
                  <option value="cancelled">Cancelled</option>
                </select>
                <input
                  className="input-sm"
                  type="number"
                  min={1900}
                  max={2100}
                  value={metaYear}
                  onChange={(e) => setMetaYear(e.target.value)}
                  placeholder="Year"
                  style={{ width: "88px" }}
                />
              </div>
              <input
                className="input"
                value={metaTags}
                onChange={(e) => setMetaTags(e.target.value)}
                placeholder="Tags (comma separated, e.g. Action, Fantasy)"
              />
              <textarea
                className="input"
                rows={3}
                value={metaSynopsis}
                onChange={(e) => setMetaSynopsis(e.target.value)}
                placeholder={labels.synopsisPlaceholder}
              />
              <div className="inline-form">
                <button className="btn-primary btn-sm" type="submit" disabled={savingMeta}>
                  {labels.saveMetadataBtn}
                </button>
              </div>
            </form>
          )}

          <div className="divider" />
          <div className="section-head wrap-head">
            <div>
              <h3>
                {labels.chaptersHeading} ({chapters.length})
              </h3>
              <p className="meta" style={{ margin: "2px 0 0" }}>
                {labels.chaptersNotice}
              </p>
            </div>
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
                  {chapterSort === "desc" ? labels.chaptersSortNewest : labels.chaptersSortOldest}
                </button>
              )}
              {!readOnly && onAddChapter && (
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  onClick={() => setShowAddChapter((v) => !v)}
                >
                  {labels.addChapterBtn}
                </button>
              )}
            </div>
          </div>

          {showAddChapter && !readOnly && (
            <form className="inline-editor inline-form" onSubmit={(e) => void handleSubmitNewChapter(e)}>
              <input
                className="input-sm"
                type="number"
                step="0.1"
                min={0}
                value={newChNum}
                onChange={(e) => setNewChNum(e.target.value)}
                placeholder="Ch. #"
                style={{ width: "86px" }}
                required
              />
              <input
                className="input-sm"
                type="number"
                step="0.5"
                min={0}
                value={newChVol}
                onChange={(e) => setNewChVol(e.target.value)}
                placeholder={labels.addChapterVolPlaceholder}
                style={{ width: "74px" }}
              />
              <input
                className="input-sm"
                type="text"
                value={newChTitle}
                onChange={(e) => setNewChTitle(e.target.value)}
                placeholder={labels.addChapterTitlePlaceholder}
                style={{ flex: "1 1 180px" }}
              />
              <button className="btn-primary btn-sm" type="submit" disabled={savingChapter}>
                {labels.saveChapterBtn}
              </button>
            </form>
          )}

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
                        <span className={ch.chapterTitle ? "chapter-title-text" : "chapter-title-text muted"}>
                          {ch.chapterTitle || `Chapter ${ch.chapterNumber}`}
                        </span>
                      </div>
                      <div className="chapter-meta-right">
                        {dateText && <span className="meta">{dateText}</span>}
                        {ch.commentCount > 0 && (
                          <span className="pill">💬 {ch.commentCount}</span>
                        )}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="divider" />
          <h3>{labels.rateHeading}</h3>
          {readOnly ? (
            <div className="stack">
              {!isPreviewMode && selected.isPreview && onPromotePreview ? (
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => onPromotePreview(selected)}
                >
                  {labels.addToLiveCatalog}
                </button>
              ) : (
                <p className="muted">{labels.previewReadOnly}</p>
              )}
            </div>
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
              <button className="btn-primary" type="submit">
                {labels.saveRating}
              </button>
            </form>
          ) : (
            <p className="muted">{labels.signInPrompt}</p>
          )}

          {reviews.length > 0 && (
            <>
              <div className="divider" />
              <h3>{labels.reviewsHeading}</h3>
              <ul className="comment-list">
                {reviews.map((r, i) => (
                  <li key={`${r.authorHandle}-${i}`} className="comment-card">
                    <div className="comment-head">
                      <strong>{r.authorHandle}</strong>
                      <span className="pill gold-pill">{"★".repeat(r.stars)}</span>
                    </div>
                    <p>{r.review}</p>
                  </li>
                ))}
              </ul>
            </>
          )}

          <div className="divider" />
          <div className="section-head wrap-head">
            <div className="inline-form">
              <h3>{labels.discussionsHeading}</h3>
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

          {!readOnly && token && (
            <form className="stack" onSubmit={onCommentSubmit}>
              <textarea
                className="input"
                rows={2}
                value={commentBody}
                onChange={(e) => setCommentBody(e.target.value)}
                placeholder={labels.commentPlaceholder}
                required
              />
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
                <button className="btn-primary" type="submit">
                  {labels.postComment}
                </button>
              </div>
            </form>
          )}

          {comments.length === 0 ? (
            <p className="muted">—</p>
          ) : (
            <ul className="comment-list">
              {comments.map((c) => {
                const isHidden = c.isSpoiler && !revealed[c.id];
                return (
                  <li key={c.id} className="comment-card">
                    <div className="comment-head">
                      <strong>{c.authorHandle}</strong>
                      {c.chapterNumber != null && (
                        <span className="pill">Ch. {c.chapterNumber}</span>
                      )}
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
                      <p>{c.body}</p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      ) : (
        <p className="muted">{labels.emptyWorks}</p>
      )}
    </section>
  );
}
