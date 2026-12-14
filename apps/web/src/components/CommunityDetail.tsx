import React from "react";

export interface WorkSummary {
  workId: string;
  canonicalTitle: string;
  averageRating: number;
  ratingCount: number;
  commentCount: number;
  userRating?: number | null;
  coverUrl?: string;
  author?: string;
  tags?: string[];
  isPreview?: boolean;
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

interface CommunityDetailProps {
  selected: WorkSummary | null;
  token: string;
  isPreviewMode: boolean;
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
  onPromotePreview?: (title: string, author?: string) => void;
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
    chapterFilterPlaceholder: string;
    commentPlaceholder: string;
    chapterNumPlaceholder: string;
    spoilerLabel: string;
    postComment: string;
    spoilerBtn: string;
  };
}

export function CommunityDetail({
  selected,
  token,
  isPreviewMode,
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
  onPromotePreview,
  labels,
}: CommunityDetailProps) {
  const readOnly = isPreviewMode || Boolean(selected?.isPreview);

  return (
    <section className="panel detail-panel">
      {selected ? (
        <>
          <div className="detail-hero">
            {selected.coverUrl && (
              <img
                className="detail-cover"
                src={selected.coverUrl}
                alt={selected.canonicalTitle}
                loading="lazy"
              />
            )}
            <div className="detail-hero-info">
              <h2>{selected.canonicalTitle}</h2>
              {selected.author && <p className="meta">{selected.author}</p>}
              <p className="meta">
                ★ <strong>{selected.averageRating.toFixed(1)}</strong> ({selected.ratingCount}) ·{" "}
                <code>{selected.workId}</code>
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
            </div>
          </div>

          <div className="divider" />
          <h3>{labels.rateHeading}</h3>
          {readOnly ? (
            <div className="stack">
              {!isPreviewMode && selected.isPreview && onPromotePreview ? (
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => onPromotePreview(selected.canonicalTitle, selected.author)}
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
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    className={n <= stars ? "star-btn active" : "star-btn"}
                    onClick={() => setStars(n)}
                  >
                    ★
                  </button>
                ))}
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
            <h3>{labels.discussionsHeading}</h3>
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
