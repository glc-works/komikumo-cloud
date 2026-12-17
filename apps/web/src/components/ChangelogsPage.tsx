import type { Lang } from "../lib/i18n";
import { MIHON_SYNC_REPO, type ReleaseFeed } from "../lib/releases";

interface ChangelogsPageProps {
  lang: Lang;
  feed: ReleaseFeed;
}

function formatDate(iso: string, lang: Lang): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(lang === "id" ? "id-ID" : "en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function ChangelogsPage({ lang, feed }: ChangelogsPageProps) {
  const isId = lang === "id";
  const entries =
    feed.recent_releases && feed.recent_releases.length > 0
      ? feed.recent_releases
      : [{ tag_name: feed.tag_name, published_at: feed.published_at, body: feed.body }];

  return (
    <section className="panel">
      <div className="section-head wrap-head">
        <div>
          <p className="kicker">RELEASE HISTORY</p>
          <h2>{isId ? "Catatan Rilis Mihon Sync" : "Mihon Sync Changelogs"}</h2>
        </div>
        <a
          className="btn-ghost"
          href={`https://github.com/${MIHON_SYNC_REPO}/releases`}
          target="_blank"
          rel="noopener noreferrer"
        >
          GitHub Releases ↗
        </a>
      </div>

      <div className="changelog-list">
        {entries.map((rel) => {
          const lines = (rel.body || "")
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean);
          return (
            <article key={rel.tag_name} className="changelog-card">
              <div className="section-head wrap-head">
                <h3>
                  <a
                    href={`https://github.com/${MIHON_SYNC_REPO}/releases/tag/${encodeURIComponent(rel.tag_name)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {rel.tag_name}
                  </a>
                </h3>
                <span className="pill">{formatDate(rel.published_at, lang)}</span>
              </div>
              {lines.length > 0 ? (
                <ul className="changelog-bullets">
                  {lines.slice(0, 14).map((line, i) => (
                    <li key={i}>{line.replace(/^[-*•]\s*/, "")}</li>
                  ))}
                </ul>
              ) : (
                <p className="muted">
                  {isId
                    ? "Lihat detail lengkap di GitHub Releases."
                    : "See full notes on GitHub Releases."}
                </p>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
