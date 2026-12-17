import { useEffect, useMemo, useState } from "react";
import {
  clearSession,
  completeOidcCallbackIfPresent,
  getStoredToken,
  isOidcConfigured,
  setStoredToken,
  startOidcLogin,
} from "./oidc";
import {
  CommunityDetail,
  type CommentRecord,
  type ReviewRecord,
  type WorkChapterMetadata,
  type WorkMetadataDetails,
  type WorkSummary,
} from "./components/CommunityDetail";
import { DownloadPage } from "./components/DownloadPage";
import { DocsPage } from "./components/DocsPage";
import { FaqPage } from "./components/FaqPage";
import { ChangelogsPage } from "./components/ChangelogsPage";
import { PluginBuilderPage } from "./components/PluginBuilderPage";
import { CreatorsPage } from "./components/CreatorsPage";
import { SupportPage } from "./components/SupportPage";
import { WorkCover } from "./components/WorkCover";
import { CommandPalette } from "./components/CommandPalette";
import { parseRoute, routeToPath, type PageRoute } from "./lib/routing";
import {
  FALLBACK_STABLE_FEED,
  fetchReleaseFeed,
  MIHON_SYNC_REPO,
  type ReleaseFeed,
  WEB_READER_URL,
} from "./lib/releases";
import {
  SHOWCASE_CHAPTERS,
  SHOWCASE_COMMENTS,
  SHOWCASE_REVIEWS,
  SHOWCASE_WORKS,
} from "./lib/showcase";
import { I18N, type Lang } from "./lib/i18n";

interface CatalogStats {
  workCount: number;
  ratingCount: number;
  commentCount: number;
  storageBackend: string;
}

type ThemeMode = "light" | "dark";

const API_BASE =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, "") ||
  "http://localhost:8080";

function readInitialLang(): Lang {
  try {
    const saved = localStorage.getItem("msync_hub_lang");
    if (saved === "id" || saved === "en") return saved;
  } catch {
    // ignore storage restrictions
  }
  return "id";
}

function readInitialTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem("msync_hub_theme");
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    // ignore storage restrictions
  }
  return "dark";
}

function readInitialIntroDismissed(): boolean {
  try {
    return localStorage.getItem("msync_hub_intro_dismissed") === "1";
  } catch {
    return false;
  }
}

export function App() {
  const initialRoute = useMemo(
    () => parseRoute(window.location.pathname, window.location.hash),
    [],
  );

  const [page, setPage] = useState<PageRoute>(initialRoute.page);
  const [routeWorkId, setRouteWorkId] = useState<string | null>(initialRoute.workId);
  const [creatorSlug, setCreatorSlug] = useState<string | null>(initialRoute.creatorSlug ?? null);
  const [lang, setLang] = useState<Lang>(readInitialLang);
  const [theme, setTheme] = useState<ThemeMode>(readInitialTheme);

  const [token, setToken] = useState<string>(() => getStoredToken());
  const [devTokenInput, setDevTokenInput] = useState("");
  const [stats, setStats] = useState<CatalogStats | null>(null);
  const [apiOffline, setApiOffline] = useState(false);

  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState<"rating" | "comments" | "updated">("rating");
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [tagFilter, setTagFilter] = useState<string>("");
  const [works, setWorks] = useState<WorkSummary[]>([]);
  const [selected, setSelected] = useState<WorkSummary | null>(null);
  const [reviews, setReviews] = useState<ReviewRecord[]>([]);
  const [comments, setComments] = useState<CommentRecord[]>([]);
  const [chapters, setChapters] = useState<WorkChapterMetadata[]>([]);
  const [workDetails, setWorkDetails] = useState<WorkMetadataDetails | null>(null);
  const [chapterFilter, setChapterFilter] = useState("");
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [stars, setStars] = useState<number>(5);
  const [reviewText, setReviewText] = useState("");
  const [commentBody, setCommentBody] = useState("");
  const [commentChapter, setCommentChapter] = useState("");
  const [commentSpoiler, setCommentSpoiler] = useState(false);

  const [releaseChannel, setReleaseChannel] = useState<"stable" | "nightly">("stable");
  const [releaseFeed, setReleaseFeed] = useState<ReleaseFeed>(FALLBACK_STABLE_FEED);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [introDismissed, setIntroDismissed] = useState<boolean>(readInitialIntroDismissed);

  function dismissIntro() {
    setIntroDismissed(true);
    try {
      localStorage.setItem("msync_hub_intro_dismissed", "1");
    } catch {
      // ignore storage restrictions
    }
  }

  const t = I18N[lang];

  useEffect(() => {
    if (!mobileNavOpen) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") setMobileNavOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileNavOpen]);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    document.documentElement.setAttribute("lang", lang);
    try {
      localStorage.setItem("msync_hub_theme", theme);
      localStorage.setItem("msync_hub_lang", lang);
    } catch {
      // ignore storage errors
    }
  }, [theme, lang]);

  useEffect(() => {
    const onPopState = () => {
      const parsed = parseRoute(window.location.pathname, window.location.hash);
      setPage(parsed.page);
      setRouteWorkId(parsed.workId);
      setCreatorSlug(parsed.creatorSlug ?? null);
      setMobileNavOpen(false);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    if (initialRoute.hash) {
      const el = document.getElementById(initialRoute.hash);
      if (el) el.scrollIntoView({ behavior: "smooth" });
    }
  }, [page, initialRoute.hash]);

  function navigate(
    nextPage: PageRoute,
    nextWorkId: string | null = null,
    nextCreatorSlug: string | null = null,
  ) {
    const nextPath = routeToPath(nextPage, nextWorkId, nextCreatorSlug);
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, "", nextPath);
    }
    setPage(nextPage);
    setRouteWorkId(nextWorkId);
    setCreatorSlug(nextCreatorSlug);
    setMobileNavOpen(false);
    if (nextPage !== "community") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  // Load live GitHub release feed (falls back cleanly to FALLBACK_STABLE_FEED)
  useEffect(() => {
    const controller = new AbortController();
    fetchReleaseFeed(releaseChannel, controller.signal)
      .then((feed) => setReleaseFeed(feed))
      .catch(() => {
        if (releaseChannel === "stable") setReleaseFeed(FALLBACK_STABLE_FEED);
      });
    return () => controller.abort();
  }, [releaseChannel]);

  const authHeaders = useMemo<Record<string, string>>(() => {
    const h: Record<string, string> = {};
    if (token) h.Authorization = `Bearer ${token}`;
    return h;
  }, [token]);

  useEffect(() => {
    completeOidcCallbackIfPresent()
      .then((newToken) => {
        if (newToken) {
          setToken(newToken);
          const restored = parseRoute(window.location.pathname, window.location.hash);
          setPage(restored.page);
          setRouteWorkId(restored.workId);
          setCreatorSlug(restored.creatorSlug ?? null);
        }
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "OIDC callback failed");
      });
  }, []);

  const refreshStats = (signal?: AbortSignal) => {
    fetch(`${API_BASE}/v1/stats`, { signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: CatalogStats | null) => {
        if (data) setStats(data);
      })
      .catch(() => {});
  };

  const WORKS_PAGE_SIZE = 60;
  const [hasMoreWorks, setHasMoreWorks] = useState(false);
  const [loadingMoreWorks, setLoadingMoreWorks] = useState(false);

  const refreshWorks = (
    searchQuery = query,
    signal?: AbortSignal,
    opts?: { status?: string; tag?: string; sort?: "rating" | "comments" | "updated" },
  ) => {
    const activeStatus = opts?.status ?? statusFilter;
    const activeTag = opts?.tag ?? tagFilter;
    const activeSort = opts?.sort ?? sortBy;
    const params = new URLSearchParams();
    params.set("limit", String(WORKS_PAGE_SIZE));
    params.set("offset", "0");
    if (searchQuery.trim()) params.set("q", searchQuery.trim());
    if (activeStatus) params.set("status", activeStatus);
    if (activeTag) params.set("tag", activeTag);
    if (activeSort) params.set("sort", activeSort);
    const url = `${API_BASE}/v1/works?${params.toString()}`;
    return fetch(url, { headers: authHeaders, signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((data: { works: WorkSummary[] }) => {
        const list = Array.isArray(data.works) ? data.works : [];
        setWorks(list);
        setHasMoreWorks(list.length >= WORKS_PAGE_SIZE);
        setApiOffline(false);
        setError(null);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setApiOffline(true);
      });
  };

  const loadMoreWorks = async () => {
    if (loadingMoreWorks || !hasMoreWorks) return;
    setLoadingMoreWorks(true);
    try {
      const params = new URLSearchParams();
      params.set("limit", String(WORKS_PAGE_SIZE));
      params.set("offset", String(works.length));
      if (query.trim()) params.set("q", query.trim());
      if (statusFilter) params.set("status", statusFilter);
      if (tagFilter) params.set("tag", tagFilter);
      if (sortBy) params.set("sort", sortBy);
      const resp = await fetch(`${API_BASE}/v1/works?${params.toString()}`, {
        headers: authHeaders,
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = (await resp.json()) as { works: WorkSummary[] };
      const incoming = Array.isArray(data.works) ? data.works : [];
      const seen = new Set(works.map((w) => w.workId));
      const fresh = incoming.filter((w) => !seen.has(w.workId));
      if (fresh.length === 0) {
        setHasMoreWorks(false);
      } else {
        setWorks((prev) => [...prev, ...fresh]);
        setHasMoreWorks(incoming.length >= WORKS_PAGE_SIZE);
      }
    } catch {
      setHasMoreWorks(false);
    } finally {
      setLoadingMoreWorks(false);
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    refreshStats(controller.signal);
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void refreshWorks(query, controller.signal);
    }, 120);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, statusFilter, tagFilter, sortBy, token]);

  const hasActiveFilters = Boolean(query.trim() || statusFilter || tagFilter);
  const showingShowcase = apiOffline || (works.length === 0 && !hasActiveFilters);

  const visibleWorks = useMemo<WorkSummary[]>(() => {
    if (!showingShowcase) return works;
    const q = query.trim().toLowerCase();
    return SHOWCASE_WORKS.filter((w) => {
      if (statusFilter && (w.status || "").toLowerCase() !== statusFilter) return false;
      if (tagFilter && !w.tags.some((tg) => tg.toLowerCase() === tagFilter.toLowerCase())) return false;
      if (!q) return true;
      return (
        w.canonicalTitle.toLowerCase().includes(q) ||
        w.author.toLowerCase().includes(q) ||
        w.tags.some((tag) => tag.toLowerCase().includes(q))
      );
    });
  }, [showingShowcase, works, query, statusFilter, tagFilter]);

  const sortedWorks = useMemo(() => {
    const copy = [...visibleWorks];
    if (sortBy === "comments") {
      copy.sort((a, b) => b.commentCount - a.commentCount || b.averageRating - a.averageRating);
    } else if (sortBy === "updated") {
      copy.sort(
        (a, b) =>
          (b.latestChapter ?? -1) - (a.latestChapter ?? -1) ||
          (b.chapterCount ?? 0) - (a.chapterCount ?? 0),
      );
    } else {
      copy.sort((a, b) => b.averageRating - a.averageRating || b.ratingCount - a.ratingCount);
    }
    return copy;
  }, [visibleWorks, sortBy]);

  // Keep selected work in sync with deep link (/work/:workId) — default to pure grid view
  useEffect(() => {
    if (!routeWorkId) {
      setSelected(null);
      return;
    }
    const found = sortedWorks.find((w) => w.workId === routeWorkId);
    if (found) {
      setSelected(found);
    }
  }, [sortedWorks, routeWorkId]);

  const loadWorkDetails = (work: WorkSummary, chFilter = chapterFilter, signal?: AbortSignal) => {
    if (work.isPreview || apiOffline) {
      const sampleReviews = SHOWCASE_REVIEWS[work.workId] || [];
      const sampleComments = (SHOWCASE_COMMENTS[work.workId] || []).filter((c) => {
        if (!chFilter.trim()) return true;
        return String(c.chapterNumber ?? "") === chFilter.trim();
      });
      const sampleChapters = SHOWCASE_CHAPTERS[work.workId] || [];
      setReviews(sampleReviews);
      setComments(sampleComments);
      setChapters(sampleChapters);
      setWorkDetails(null);
      return;
    }

    const safeId = encodeURIComponent(work.workId);
    const chParam = chFilter.trim() ? `?chapter=${encodeURIComponent(chFilter.trim())}` : "";
    fetch(`${API_BASE}/v1/works/${safeId}/comments${chParam}`, { signal })
      .then((r) => (r.ok ? r.json() : { comments: [] }))
      .then((data: { comments: CommentRecord[] }) => setComments(data.comments))
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setComments([]);
      });

    fetch(`${API_BASE}/v1/works/${safeId}/reviews`, { signal })
      .then((r) => (r.ok ? r.json() : { reviews: [] }))
      .then((data: { reviews: ReviewRecord[] }) => setReviews(data.reviews))
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setReviews([]);
      });

    fetch(`${API_BASE}/v1/works/${safeId}/chapters`, { signal })
      .then((r) => (r.ok ? r.json() : { chapters: [] }))
      .then((data: { chapters: WorkChapterMetadata[] }) =>
        setChapters(Array.isArray(data.chapters) ? data.chapters : []),
      )
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setChapters([]);
      });

    fetch(`${API_BASE}/v1/works/${safeId}/details`, { signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: WorkMetadataDetails | null) => {
        if (data && data.workId === work.workId) {
          setWorkDetails({
            workId: data.workId,
            aliases: Array.isArray(data.aliases) ? data.aliases : [],
            trackerListings: Array.isArray(data.trackerListings) ? data.trackerListings : [],
            officialLinks: Array.isArray(data.officialLinks) ? data.officialLinks : [],
          });
        } else {
          setWorkDetails(null);
        }
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setWorkDetails(null);
      });
  };

  useEffect(() => {
    if (!selected) {
      setComments([]);
      setReviews([]);
      setChapters([]);
      setWorkDetails(null);
      return;
    }
    if (selected.userRating) {
      setStars(selected.userRating);
    }
    const controller = new AbortController();
    loadWorkDetails(selected, chapterFilter, controller.signal);
    return () => controller.abort();
  }, [selected, chapterFilter, apiOffline]);

  async function handleRateSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selected || !token || selected.isPreview) return;
    try {
      const safeId = encodeURIComponent(selected.workId);
      const res = await fetch(`${API_BASE}/v1/works/${safeId}/rating`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", ...authHeaders },
        body: JSON.stringify({
          stars,
          review: reviewText.trim() || null,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const updated = (await res.json()) as WorkSummary;
      setSelected(updated);
      setReviewText("");
      setStatusMsg(`Saved ★ ${stars}`);
      await refreshWorks(query);
      loadWorkDetails(updated, chapterFilter);
      refreshStats();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save rating");
    }
  }

  async function handleCommentSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selected || !token || !commentBody.trim() || selected.isPreview) return;
    const parsedCh = commentChapter.trim() ? Number(commentChapter.trim()) : null;
    try {
      const safeId = encodeURIComponent(selected.workId);
      const res = await fetch(`${API_BASE}/v1/works/${safeId}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders },
        body: JSON.stringify({
          body: commentBody.trim(),
          chapterNumber: parsedCh != null && Number.isFinite(parsedCh) ? parsedCh : null,
          isSpoiler: commentSpoiler,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setCommentBody("");
      setCommentChapter("");
      setCommentSpoiler(false);
      setStatusMsg("Comment posted");
      await refreshWorks(query);
      loadWorkDetails(selected, chapterFilter);
      refreshStats();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to post comment");
    }
  }

  const navItems = [
    ["community", t.navCommunity],
    ["creators", t.navCreators],
    ["download", t.navDownload],
    ["plugin-builder", t.navPluginBuilder],
    ["docs", t.navDocs],
    ["faq", t.navFaq],
    ["changelogs", t.navChangelogs],
  ] as const;

  return (
    <div className="site-root">
      <header className="site-header">
        <div className="header-inner">
          <a
            href="/"
            className="brand"
            onClick={(e) => {
              e.preventDefault();
              navigate("community", null);
            }}
          >
            <img src="/favicon.svg" alt="" className="brand-icon" />
            <div>
              <div className="brand-title">MSync</div>
              <div className="brand-sub">{t.brandSub}</div>
            </div>
          </a>

          <nav className="main-nav" aria-label="Primary Navigation">
            {navItems.map(([key, label]) => (
              <a
                key={key}
                href={routeToPath(key)}
                className={page === key ? "nav-link active" : "nav-link"}
                onClick={(e) => {
                  e.preventDefault();
                  navigate(key);
                }}
              >
                {label}
              </a>
            ))}
            <a
              className="nav-link reader-pill"
              href={WEB_READER_URL}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t.navWebReader}
            </a>
          </nav>

          <div className="header-actions">
            <CommandPalette
              lang={lang}
              theme={theme}
              works={sortedWorks}
              onNavigate={(target, workId) => navigate(target, workId ?? null)}
              onToggleTheme={() => setTheme((prev) => (prev === "light" ? "dark" : "light"))}
              onToggleLang={() => setLang((prev) => (prev === "id" ? "en" : "id"))}
            />
            <button
              type="button"
              className="btn-ghost btn-sm header-desktop-util"
              onClick={() => setLang((prev) => (prev === "id" ? "en" : "id"))}
              title="Switch language"
            >
              {lang.toUpperCase()}
            </button>
            <button
              type="button"
              className="btn-ghost btn-sm header-desktop-util"
              onClick={() => setTheme((prev) => (prev === "light" ? "dark" : "light"))}
              aria-label="Toggle theme"
            >
              {theme === "light" ? "☾" : "☀"}
            </button>
            {token ? (
              <button
                type="button"
                className="btn-ghost btn-sm header-auth-btn"
                onClick={() => {
                  clearSession();
                  setToken("");
                }}
              >
                {t.signedIn} · {t.signOut}
              </button>
            ) : isOidcConfigured() ? (
              <button
                type="button"
                className="btn-primary btn-sm header-auth-btn"
                onClick={() => void startOidcLogin()}
              >
                {t.signIn}
              </button>
            ) : null}
            <button
              type="button"
              className="btn-ghost btn-sm mobile-menu-btn"
              aria-label={mobileNavOpen ? "Tutup menu navigasi" : "Buka menu navigasi"}
              aria-expanded={mobileNavOpen}
              aria-controls="mobile-nav-drawer"
              onClick={() => setMobileNavOpen((prev) => !prev)}
            >
              {mobileNavOpen ? (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <line x1="6" y1="6" x2="18" y2="18" />
                  <line x1="18" y1="6" x2="6" y2="18" />
                </svg>
              ) : (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <line x1="4" y1="7" x2="20" y2="7" />
                  <line x1="4" y1="12" x2="20" y2="12" />
                  <line x1="4" y1="17" x2="20" y2="17" />
                </svg>
              )}
            </button>
          </div>
        </div>

        {mobileNavOpen && (
          <>
            <div
              className="mobile-nav-backdrop"
              aria-hidden="true"
              onClick={() => setMobileNavOpen(false)}
            />
            <nav id="mobile-nav-drawer" className="mobile-nav-drawer" aria-label="Mobile Navigation">
              <div className="mobile-nav-grid">
                {navItems.map(([key, label]) => (
                  <a
                    key={key}
                    href={routeToPath(key)}
                    className={page === key ? "mobile-nav-link active" : "mobile-nav-link"}
                    onClick={(e) => {
                      e.preventDefault();
                      navigate(key);
                    }}
                  >
                    {label}
                  </a>
                ))}
                <a
                  className="mobile-nav-link mobile-nav-reader"
                  href={WEB_READER_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setMobileNavOpen(false)}
                >
                  {t.navWebReader}
                </a>
              </div>
              <div className="mobile-nav-footer">
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  onClick={() => setLang((prev) => (prev === "id" ? "en" : "id"))}
                >
                  {lang === "id" ? "Bahasa: ID" : "Language: EN"}
                </button>
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  onClick={() => setTheme((prev) => (prev === "light" ? "dark" : "light"))}
                >
                  {theme === "light"
                    ? lang === "id"
                      ? "☾ Mode Gelap"
                      : "☾ Dark Mode"
                    : lang === "id"
                      ? "☀ Mode Terang"
                      : "☀ Light Mode"}
                </button>
              </div>
            </nav>
          </>
        )}
      </header>

      <div className="shell">
        {page === "community" && (
          <>
            {!introDismissed && !token && !routeWorkId && (
              <div className="catalog-intro-strip">
                <span className="catalog-intro-copy">{t.introStripText}</span>
                <div className="catalog-intro-actions">
                  <button
                    type="button"
                    className="btn-primary btn-sm"
                    onClick={() => navigate("download")}
                  >
                    {t.introStripDownload}
                  </button>
                  <a
                    className="btn-ghost btn-sm"
                    href={WEB_READER_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {t.introStripWebReader}
                  </a>
                  <button
                    type="button"
                    className="catalog-intro-dismiss"
                    onClick={dismissIntro}
                    aria-label={t.introStripDismiss}
                    title={t.introStripDismiss}
                  >
                    ×
                  </button>
                </div>
              </div>
            )}

            <div className="hub-bar">
              <div className="hub-heading">
                <h1 className="hub-title">{t.worksHeading}</h1>
                {stats && (
                  <span className="hub-count-pill">
                    {stats.workCount} {t.statWorks}
                  </span>
                )}
              </div>

              <div className="hub-bar-right">
                <div className="segmented-control" role="tablist" aria-label="Sort catalog">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={sortBy === "rating"}
                    className={sortBy === "rating" ? "seg-btn active" : "seg-btn"}
                    onClick={() => setSortBy("rating")}
                  >
                    {t.sortRating}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={sortBy === "comments"}
                    className={sortBy === "comments" ? "seg-btn active" : "seg-btn"}
                    onClick={() => setSortBy("comments")}
                  >
                    {t.sortDiscussed}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={sortBy === "updated"}
                    className={sortBy === "updated" ? "seg-btn active" : "seg-btn"}
                    onClick={() => setSortBy("updated")}
                  >
                    {t.sortUpdated}
                  </button>
                </div>

                {import.meta.env.DEV && !token && !isOidcConfigured() && !apiOffline && (
                  <form
                    className="inline-form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      setStoredToken(devTokenInput);
                      setToken(devTokenInput.trim());
                      setDevTokenInput("");
                    }}
                  >
                    <input
                      className="input-sm"
                      type="password"
                      value={devTokenInput}
                      onChange={(e) => setDevTokenInput(e.target.value)}
                      placeholder={t.devTokenPlaceholder}
                    />
                    <button className="btn-primary btn-sm" type="submit">
                      {t.applyToken}
                    </button>
                  </form>
                )}
              </div>
            </div>

            {apiOffline && <div className="notice compact-notice">{t.previewBanner}</div>}
            {error && <div className="notice compact-notice">{error}</div>}
            {statusMsg && <div className="notice compact-notice success">{statusMsg}</div>}

            <div className="catalog-controls">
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
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t.searchPlaceholder}
                />
              </label>

              <div className="filter-rail" role="group" aria-label="Filter status and genre">
                {[
                  { id: "", label: t.filterAll },
                  { id: "ongoing", label: "Ongoing" },
                  { id: "completed", label: "Completed" },
                  { id: "hiatus", label: "Hiatus" },
                ].map((st) => (
                  <button
                    key={`st-${st.id || "all"}`}
                    type="button"
                    className={statusFilter === st.id ? "chip active" : "chip"}
                    onClick={() => setStatusFilter(st.id)}
                  >
                    {st.label}
                  </button>
                ))}
                <span className="filter-rail-divider" aria-hidden="true" />
                {["Action", "Fantasy", "Manhwa", "Adventure", "Romance", "Comedy", "Drama", "Sci-Fi"].map(
                  (tg) => (
                    <button
                      key={`tg-${tg}`}
                      type="button"
                      className={tagFilter.toLowerCase() === tg.toLowerCase() ? "chip active" : "chip"}
                      onClick={() =>
                        setTagFilter((prev) => (prev.toLowerCase() === tg.toLowerCase() ? "" : tg))
                      }
                    >
                      {tg}
                    </button>
                  ),
                )}
                {(statusFilter || tagFilter || query.trim()) && (
                  <button
                    type="button"
                    className="filter-reset-btn"
                    onClick={() => {
                      setQuery("");
                      setStatusFilter("");
                      setTagFilter("");
                    }}
                    aria-label="Reset filters"
                    title="Reset filters"
                  >
                    ✕
                  </button>
                )}
              </div>
            </div>

            <main className="catalog-stage">
              {sortedWorks.length === 0 ? (
                <div className="empty-catalog-state">
                  <p className="muted">{t.emptyWorks}</p>
                </div>
              ) : (
                <>
                  <div className="catalog-grid">
                    {sortedWorks.map((w) => {
                      const chLabel =
                        w.latestChapter != null
                          ? `Ch. ${w.latestChapter}`
                          : w.chapterCount
                            ? `${w.chapterCount} ch`
                            : null;
                      return (
                        <button
                          key={w.workId}
                          type="button"
                          className={
                            selected?.workId === w.workId
                              ? "catalog-card active"
                              : "catalog-card"
                          }
                          onClick={() => {
                            setSelected(w);
                            setChapterFilter("");
                            navigate("community", w.workId);
                          }}
                        >
                          <div className="catalog-cover-wrap">
                            <WorkCover
                              className="catalog-cover"
                              title={w.canonicalTitle}
                              coverUrl={w.coverUrl}
                              apiBase={API_BASE}
                            />
                            <div className="catalog-cover-scrim" aria-hidden="true" />
                            {chLabel && <span className="cover-badge-ch">{chLabel}</span>}
                            {w.ratingCount > 0 && (
                              <span className="cover-badge-rating">
                                ★ {w.averageRating.toFixed(1)}
                              </span>
                            )}
                          </div>
                          <div className="catalog-card-meta">
                            <strong className="catalog-card-title">{w.canonicalTitle}</strong>
                            <div className="catalog-card-sub">
                              <span className="catalog-card-author">
                                {w.author || (w.status ? w.status : "—")}
                              </span>
                              {w.commentCount > 0 && (
                                <span className="catalog-card-comments" aria-label={`${w.commentCount} ${t.statComments}`}>
                                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                                  </svg>
                                  {w.commentCount}
                                </span>
                              )}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {!showingShowcase && hasMoreWorks && (
                    <div className="catalog-load-more">
                      {!hasActiveFilters && stats && stats.workCount > sortedWorks.length && (
                        <span className="meta">
                          {lang === "id"
                            ? `Menampilkan ${sortedWorks.length} dari ${stats.workCount} judul`
                            : `Showing ${sortedWorks.length} of ${stats.workCount} titles`}
                        </span>
                      )}
                      <button
                        type="button"
                        className="btn-secondary"
                        disabled={loadingMoreWorks}
                        onClick={() => void loadMoreWorks()}
                      >
                        {loadingMoreWorks
                          ? lang === "id"
                            ? "Memuat…"
                            : "Loading…"
                          : lang === "id"
                            ? "Muat Lebih Banyak"
                            : "Load More Titles"}
                      </button>
                    </div>
                  )}
                </>
              )}

              <CommunityDetail
                selected={selected}
                onClose={() => {
                  setSelected(null);
                  navigate("community", null);
                }}
                details={workDetails}
                token={token}
                isPreviewMode={apiOffline}
                webReaderUrl={WEB_READER_URL}
                apiBase={API_BASE}
                chapters={chapters}
                stars={stars}
                setStars={setStars}
                reviewText={reviewText}
                setReviewText={setReviewText}
                reviews={reviews}
                comments={comments}
                chapterFilter={chapterFilter}
                setChapterFilter={setChapterFilter}
                commentBody={commentBody}
                setCommentBody={setCommentBody}
                commentChapter={commentChapter}
                setCommentChapter={setCommentChapter}
                commentSpoiler={commentSpoiler}
                setCommentSpoiler={setCommentSpoiler}
                revealed={revealed}
                onReveal={(id) => setRevealed((prev) => ({ ...prev, [id]: true }))}
                onRateSubmit={(e) => void handleRateSubmit(e)}
                onCommentSubmit={(e) => void handleCommentSubmit(e)}
                labels={t}
              />
            </main>
          </>
        )}

        {page === "download" && (
          <DownloadPage
            lang={lang}
            channel={releaseChannel}
            onChannelChange={setReleaseChannel}
            feed={releaseFeed}
            onNavigateDocs={() => navigate("docs")}
          />
        )}

        {page === "creators" && (
          <CreatorsPage
            lang={lang}
            apiBase={API_BASE}
            token={token}
            creatorSlug={creatorSlug}
            onSelectSlug={(slug) => navigate("creators", null, slug)}
            onSignIn={() => void startOidcLogin()}
          />
        )}

        {page === "plugin-builder" && <PluginBuilderPage lang={lang} />}

        {page === "docs" && (
          <DocsPage lang={lang} onNavigateDownload={() => navigate("download")} />
        )}

        {page === "faq" && <FaqPage lang={lang} />}

        {page === "changelogs" && <ChangelogsPage lang={lang} feed={releaseFeed} />}

        {page === "support" && (
          <SupportPage lang={lang} onNavigateCreators={() => navigate("creators")} />
        )}
      </div>

      <footer className="site-footer">
        <div className="footer-inner">
          <p className="muted">{t.footerFork}</p>
          <div className="footer-links">
            <a
              href="/support"
              onClick={(e) => {
                e.preventDefault();
                navigate("support");
              }}
            >
              {lang === "id" ? "Dukung kami" : "Support us"}
            </a>
            <a href={WEB_READER_URL} target="_blank" rel="noopener noreferrer">
              {t.footerReader} ↗
            </a>
            <a
              href={`https://github.com/${MIHON_SYNC_REPO}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              GitHub ↗
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
