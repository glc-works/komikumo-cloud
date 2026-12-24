import { useEffect, useState, type ReactNode } from "react";
import {
  fetchAdmin,
  type AdminChapterSort,
  type AdminOverview,
  type AdminResult,
  type AdminTelemetry,
} from "../lib/adminApi";
import type { Lang } from "../lib/i18n";
import { fetchDownloadSummary, type DownloadChannel, type DownloadSummary } from "../lib/releases";
import { routeToPath } from "../lib/routing";
import { CatalogProposalsSection } from "./CatalogProposalsSection";

const PAGE_SIZE = 25;
const TELEMETRY_RANGES = [7, 30, 90] as const;

type Loadable<T> = { status: "loading" } | { status: "error" } | { status: "ready"; data: T };

interface AdminPageProps {
  lang: Lang;
  apiBase: string;
  token: string;
  canSignIn: boolean;
  onSignIn: () => void;
  onOpenWork: (workId: string) => void;
}

function formatNumber(n: number, lang: Lang): string {
  return n.toLocaleString(lang === "id" ? "id-ID" : "en-US");
}

function formatDate(value: string | number, lang: Lang): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(lang === "id" ? "id-ID" : "en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function Tiles({ items, lang }: { items: Array<[label: string, value: number]>; lang: Lang }) {
  return (
    <dl className="admin-tiles">
      {items.map(([label, value]) => (
        <div key={label} className="admin-tile">
          <dt>{label}</dt>
          <dd>{formatNumber(value, lang)}</dd>
        </div>
      ))}
    </dl>
  );
}

function Gate({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="library-page">
      <div className="library-gate-card">
        <h1 className="library-gate-title">{title}</h1>
        {children}
      </div>
    </main>
  );
}

function DownloadsSection({ lang }: { lang: Lang }) {
  const isId = lang === "id";
  const [state, setState] = useState<Loadable<DownloadSummary>>({ status: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    fetchDownloadSummary(controller.signal)
      .then((data) => setState({ status: "ready", data }))
      .catch(() => {
        if (!controller.signal.aborted) setState({ status: "error" });
      });
    return () => controller.abort();
  }, []);

  const channelLabels: Record<DownloadChannel, string> = {
    stable: isId ? "Android stabil" : "Android stable",
    nightly: "Android nightly",
    experimental: isId ? "Android eksperimental" : "Android experimental",
    desktop: "Desktop",
  };

  return (
    <section className="panel" aria-labelledby="admin-downloads">
      <h2 id="admin-downloads">{isId ? "Unduhan aplikasi" : "App downloads"}</h2>
      <p className="muted">
        {isId
          ? "Jumlah file yang diunduh dari GitHub, bukan jumlah orang. Update berulang dan unduhan bot ikut terhitung."
          : "Files downloaded from GitHub, not people. Repeat updates and bot downloads are counted too."}
      </p>
      {state.status === "loading" && <p className="muted">{isId ? "Memuat…" : "Loading…"}</p>}
      {state.status === "error" && (
        <p className="notice" role="alert">
          {isId
            ? "Data unduhan GitHub belum bisa dimuat. Coba lagi nanti."
            : "GitHub download data could not be loaded. Try again later."}
        </p>
      )}
      {state.status === "ready" && (
        <>
          {state.data.incomplete && (
            <p className="notice" role="alert">
              {isId
                ? "Sebagian data GitHub gagal dimuat, jadi angka ini belum lengkap."
                : "Some GitHub data failed to load, so these numbers are incomplete."}
            </p>
          )}
          <Tiles
            lang={lang}
            items={state.data.channels.map((c) => [channelLabels[c.channel], c.downloads])}
          />
          <div className="table-wrap">
            <table className="info-table">
              <thead>
                <tr>
                  <th scope="col">{isId ? "Rilis terbaru" : "Latest releases"}</th>
                  <th scope="col">{isId ? "Jenis" : "Channel"}</th>
                  <th scope="col">{isId ? "Tanggal" : "Date"}</th>
                  <th scope="col" className="admin-num">
                    {isId ? "Unduhan" : "Downloads"}
                  </th>
                </tr>
              </thead>
              <tbody>
                {state.data.recent.map((r) => (
                  <tr key={`${r.channel}:${r.tag}`}>
                    <td>{r.tag}</td>
                    <td>{channelLabels[r.channel]}</td>
                    <td>{formatDate(r.publishedAt, lang)}</td>
                    <td className="admin-num">{formatNumber(r.downloads, lang)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

function TelemetrySection({
  lang,
  apiBase,
  token,
}: Pick<AdminPageProps, "lang" | "apiBase" | "token">) {
  const isId = lang === "id";
  const [days, setDays] = useState<number>(30);
  const [state, setState] = useState<Loadable<AdminTelemetry>>({ status: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    setState({ status: "loading" });
    fetchAdmin<AdminTelemetry>(
      apiBase,
      "telemetry",
      { days: String(days) },
      token,
      controller.signal,
    )
      .then((res) =>
        setState(res.kind === "ok" ? { status: "ready", data: res.data } : { status: "error" }),
      )
      .catch(() => {
        if (!controller.signal.aborted) setState({ status: "error" });
      });
    return () => controller.abort();
  }, [apiBase, token, days]);

  return (
    <section className="panel" aria-labelledby="admin-telemetry">
      <div className="section-head wrap-head">
        <h2 id="admin-telemetry">{isId ? "Telemetri" : "Telemetry"}</h2>
        <div className="segmented-control" role="group" aria-label={isId ? "Rentang" : "Range"}>
          {TELEMETRY_RANGES.map((range) => (
            <button
              key={range}
              type="button"
              className={days === range ? "seg-btn active" : "seg-btn"}
              aria-pressed={days === range}
              onClick={() => setDays(range)}
            >
              {isId ? `${range} hari` : `${range} days`}
            </button>
          ))}
        </div>
      </div>
      {state.status === "loading" && <p className="muted">{isId ? "Memuat…" : "Loading…"}</p>}
      {state.status === "error" && (
        <p className="notice" role="alert">
          {isId ? "Telemetri belum bisa dimuat." : "Telemetry could not be loaded."}
        </p>
      )}
      {state.status === "ready" && !state.data.configured && (
        <p className="notice">
          {isId
            ? "Umami belum disambungkan ke server, jadi belum ada angka telemetri."
            : "Umami is not connected to the server yet, so there are no telemetry numbers."}
        </p>
      )}
      {state.status === "ready" &&
        state.data.sites.map((site) => (
          <div key={site.label} className="admin-site">
            <h3>{site.label}</h3>
            {site.available ? (
              <>
                <Tiles
                  lang={lang}
                  items={[
                    [isId ? "Pengunjung unik" : "Unique visitors", site.visitors],
                    [isId ? "Kunjungan" : "Visits", site.visits],
                    [isId ? "Halaman dibuka" : "Pageviews", site.pageviews],
                  ]}
                />
                {site.events.length > 0 && (
                  <div className="table-wrap">
                    <table className="info-table">
                      <thead>
                        <tr>
                          <th scope="col">{isId ? "Kejadian" : "Event"}</th>
                          <th scope="col" className="admin-num">
                            {isId ? "Jumlah" : "Count"}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {site.events.map((e) => (
                          <tr key={e.name}>
                            <td>{e.name}</td>
                            <td className="admin-num">{formatNumber(e.count, lang)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            ) : (
              <p className="notice" role="alert">
                {isId
                  ? "Umami tidak bisa dibaca untuk bagian ini."
                  : "Umami could not be read for this site."}
              </p>
            )}
          </div>
        ))}
    </section>
  );
}

export function AdminPage({
  lang,
  apiBase,
  token,
  canSignIn,
  onSignIn,
  onOpenWork,
}: AdminPageProps) {
  const isId = lang === "id";
  const [sort, setSort] = useState<AdminChapterSort>("recent");
  const [offset, setOffset] = useState(0);
  const [reloadTick, setReloadTick] = useState(0);
  // The last result stays on screen while another page loads or fails to load.
  const [result, setResult] = useState<AdminResult<AdminOverview> | null>(null);
  const [status, setStatus] = useState<"loading" | "error" | "ready">("loading");

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    setStatus("loading");
    fetchAdmin<AdminOverview>(
      apiBase,
      "overview",
      { sort, limit: String(PAGE_SIZE), offset: String(offset) },
      token,
      controller.signal,
    )
      .then((next) => {
        setResult(next);
        setStatus("ready");
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus("error");
      });
    return () => controller.abort();
  }, [apiBase, token, sort, offset, reloadTick]);

  const retryButton = (
    <button
      type="button"
      className="btn-secondary btn-sm"
      onClick={() => setReloadTick((n) => n + 1)}
    >
      {isId ? "Coba lagi" : "Try again"}
    </button>
  );

  if (!token || result?.kind === "signed-out") {
    return (
      <Gate title={isId ? "Masuk untuk membuka halaman admin" : "Sign in to open the admin page"}>
        <p className="library-gate-desc">
          {isId
            ? "Halaman ini hanya untuk akun GLC ID yang terdaftar sebagai admin."
            : "This page is only for GLC ID accounts listed as admins."}
        </p>
        {canSignIn && (
          <button type="button" className="btn-primary" onClick={onSignIn}>
            {isId ? "Masuk GLC ID" : "Sign in with GLC ID"}
          </button>
        )}
      </Gate>
    );
  }

  if (result?.kind === "denied") {
    return (
      <Gate title={isId ? "Akun ini belum jadi admin" : "This account is not an admin"}>
        <p className="library-gate-desc">
          {isId
            ? "Kalau kamu pemilik server, tambahkan ID akun ini ke ADMIN_SUBS di Server Hub, lalu deploy ulang."
            : "If you run the server, add this account ID to ADMIN_SUBS in Server Hub, then redeploy."}
        </p>
        <p className="library-gate-desc">
          {isId ? "ID akunmu: " : "Your account ID: "}
          <code>{result.accountId}</code>
        </p>
      </Gate>
    );
  }

  if (!result) {
    return status === "error" ? (
      <Gate title={isId ? "Data admin belum bisa dimuat" : "Admin data could not be loaded"}>
        {retryButton}
      </Gate>
    ) : (
      <main className="library-page">
        <p className="muted">{isId ? "Memuat…" : "Loading…"}</p>
      </main>
    );
  }

  const overview = result.data;
  const lastShown = offset + overview.chapters.length;

  return (
    <main className="page-stack admin-page">
      <h1>Admin Komikumo</h1>

      <section className="panel" aria-labelledby="admin-comments">
        <h2 id="admin-comments">{isId ? "Komentar" : "Comments"}</h2>
        <Tiles
          lang={lang}
          items={[
            [isId ? "Komentar tampil" : "Visible comments", overview.visibleComments],
            [isId ? "Chapter berkomentar" : "Chapters with comments", overview.commentedChapters],
            [isId ? "Judul berkomentar" : "Titles with comments", overview.commentedWorks],
            [isId ? "Orang yang berkomentar" : "People who commented", overview.commenters],
            [
              isId ? "Akun aktif di komunitas" : "Active community accounts",
              overview.activeAccounts,
            ],
            [isId ? "Komentar disembunyikan" : "Hidden comments", overview.hiddenComments],
            [isId ? "Komentar dilaporkan" : "Reported comments", overview.reportedComments],
            [isId ? "Komentar dihapus" : "Deleted comments", overview.deletedComments],
          ]}
        />

        <div className="section-head wrap-head">
          <h3>{isId ? "Chapter yang sudah ada komentarnya" : "Chapters that have comments"}</h3>
          <div className="segmented-control" role="group" aria-label={isId ? "Urutan" : "Sort"}>
            {(["recent", "most"] as const).map((key) => (
              <button
                key={key}
                type="button"
                className={sort === key ? "seg-btn active" : "seg-btn"}
                aria-pressed={sort === key}
                onClick={() => {
                  setSort(key);
                  setOffset(0);
                }}
              >
                {key === "recent"
                  ? isId
                    ? "Terbaru"
                    : "Recent"
                  : isId
                    ? "Terbanyak"
                    : "Most comments"}
              </button>
            ))}
          </div>
        </div>
        {status === "error" && (
          <p className="notice" role="alert">
            {isId ? "Daftar ini gagal diperbarui. " : "This list could not be updated. "}
            {retryButton}
          </p>
        )}
        {overview.commentedChapters === 0 ? (
          <p className="muted">
            {isId ? "Belum ada chapter yang dikomentari." : "No chapter has comments yet."}
          </p>
        ) : (
          <div className="admin-chapters" aria-busy={status !== "ready"}>
            <div className="table-wrap">
              <table className="info-table">
                <thead>
                  <tr>
                    <th scope="col">{isId ? "Judul" : "Title"}</th>
                    <th scope="col">Chapter</th>
                    <th scope="col" className="admin-num">
                      {isId ? "Komentar" : "Comments"}
                    </th>
                    <th scope="col">{isId ? "Terakhir" : "Latest"}</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.chapters.map((row) => (
                    <tr key={`${row.workId}:${row.chapterNumber}`}>
                      <td>
                        <a
                          className="admin-link"
                          href={routeToPath("community", row.workId)}
                          onClick={(e) => {
                            e.preventDefault();
                            onOpenWork(row.workId);
                          }}
                        >
                          {row.title}
                        </a>
                      </td>
                      <td>{row.chapterNumber}</td>
                      <td className="admin-num">
                        {formatNumber(row.commentCount, lang)}
                        {row.hiddenCount > 0 && (
                          <span className="muted">
                            {isId
                              ? ` (+${row.hiddenCount} disembunyikan)`
                              : ` (+${row.hiddenCount} hidden)`}
                          </span>
                        )}
                      </td>
                      <td>{formatDate(row.lastCommentAtMs, lang)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {(overview.commentedChapters > PAGE_SIZE || offset > 0) && (
              <div className="admin-pager">
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  disabled={offset === 0}
                  onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
                >
                  {isId ? "Sebelumnya" : "Previous"}
                </button>
                <span className="muted">
                  {isId
                    ? `${offset + 1} sampai ${lastShown} dari ${overview.commentedChapters}`
                    : `${offset + 1} to ${lastShown} of ${overview.commentedChapters}`}
                </span>
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  disabled={lastShown >= overview.commentedChapters}
                  onClick={() => setOffset(offset + PAGE_SIZE)}
                >
                  {isId ? "Berikutnya" : "Next"}
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      <CatalogProposalsSection lang={lang} apiBase={apiBase} token={token} />
      <DownloadsSection lang={lang} />
      <TelemetrySection lang={lang} apiBase={apiBase} token={token} />
    </main>
  );
}
