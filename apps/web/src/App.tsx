import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { GluiAttribution, GluiProvider } from "@glc-works/glui";
import {
  clearSession,
  completeOidcCallbackIfPresent,
  decodeJwtProfile,
  fetchOidcUserProfile,
  getStoredToken,
  getStoredUserProfile,
  isOidcConfigured,
  type OidcUserProfile,
  setStoredToken,
  setStoredUserProfile,
  startOidcLogin,
  type StartOidcLoginOptions,
} from "./oidc";
import { AccountMenu } from "./components/AccountMenu";
import { komikumoGluiDirection, komikumoGluiLocale, komikumoGluiMessages } from "./lib/glui";
import type {
  CommentRecord,
  ReviewRecord,
  WorkChapterMetadata,
  WorkMetadataDetails,
  WorkSummary,
} from "./components/CommunityDetail";
import type { UserLibraryEntry } from "./components/LibraryPage";
import { formatReadingStatus, type ReadingStatus } from "./lib/readingStatus";
import { fetchWork, isSameWork, readEmbeddedWork } from "./lib/routeWork";
import type { ListVisibility, MyListsResponse, UserListSummary } from "./components/ListsPage";
import { TopRankingsSection, type GenreCount } from "./components/TopRankingsSection";
import { UiSelect } from "./components/UiSelect";
import { WorkCover } from "./components/WorkCover";
import { WorkLink } from "./components/WorkLink";
import { CommandPalette } from "./components/CommandPalette";

const CommunityDetail = lazy(() =>
  import("./components/CommunityDetail").then((m) => ({ default: m.CommunityDetail })),
);
const AdminPage = lazy(() =>
  import("./components/AdminPage").then((m) => ({ default: m.AdminPage })),
);
const DownloadPage = lazy(() =>
  import("./components/DownloadPage").then((m) => ({ default: m.DownloadPage })),
);
const LibraryPage = lazy(() =>
  import("./components/LibraryPage").then((m) => ({ default: m.LibraryPage })),
);
const ListsPage = lazy(() =>
  import("./components/ListsPage").then((m) => ({ default: m.ListsPage })),
);
const DocsPage = lazy(() => import("./components/DocsPage").then((m) => ({ default: m.DocsPage })));
const FaqPage = lazy(() => import("./components/FaqPage").then((m) => ({ default: m.FaqPage })));
const ChangelogsPage = lazy(() =>
  import("./components/ChangelogsPage").then((m) => ({ default: m.ChangelogsPage })),
);
const PluginBuilderPage = lazy(() =>
  import("./components/PluginBuilderPage").then((m) => ({ default: m.PluginBuilderPage })),
);
const CreatorsPage = lazy(() =>
  import("./components/CreatorsPage").then((m) => ({ default: m.CreatorsPage })),
);
const PrivacyPage = lazy(() =>
  import("./components/PrivacyPage").then((m) => ({ default: m.PrivacyPage })),
);
const SupportPage = lazy(() =>
  import("./components/SupportPage").then((m) => ({ default: m.SupportPage })),
);
import type { HelpTopicId } from "./lib/helpTopics";
import { formatTagLabel } from "./lib/formatTag";
import { cleanSynopsisPreview } from "./lib/formatSynopsis";
import {
  GENRE_SUBGENRES,
  getSearchKeywordsForTag,
  normalizeTagKey,
  resolveSubGenres,
} from "./lib/genreTaxonomy";
import { parseRoute, routeToPath, type PageRoute } from "./lib/routing";
import {
  FALLBACK_MSYNC_RELEASES,
  FALLBACK_NIGHTLY_FEED,
  FALLBACK_STABLE_FEED,
  fetchMsyncReleases,
  fetchReleaseFeed,
  MIHON_SYNC_REPO,
  type MsyncReleaseSummary,
  type ReleaseFeed,
  WEB_READER_URL,
} from "./lib/releases";
import {
  SHOWCASE_CHAPTERS,
  SHOWCASE_COMMENTS,
  SHOWCASE_REVIEWS,
  SHOWCASE_WORKS,
} from "./lib/showcase";
import { I18N, SUPPORTED_LANGUAGES, getNextLang, normalizeLang, type Lang } from "./lib/i18n";
import { countedPath, countPage } from "./lib/analytics";
import { applyDocumentSeo, buildRouteSeo } from "./lib/seo";
import komikumoLogoPrimary from "./assets/brand/komikumo-latin-horizontal-primary.svg";
import komikumoLogoReverse from "./assets/brand/komikumo-latin-horizontal-reverse.svg";
import kumoWaveMascot from "./assets/brand/kumo-wave.svg";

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
    if (saved) return normalizeLang(saved, "id");
  } catch {
    // ignore storage restrictions
  }
  const navLang = typeof navigator !== "undefined" ? navigator.language : "";
  return normalizeLang(navLang, "id");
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
  const [listSlug, setListSlug] = useState<string | null>(initialRoute.listSlug ?? null);
  const [activeList, setActiveList] = useState<UserListSummary | null>(null);
  const [docTopic, setDocTopic] = useState<HelpTopicId | null>(null);
  const [lang, setLang] = useState<Lang>(readInitialLang);
  const [theme, setTheme] = useState<ThemeMode>(readInitialTheme);

  const [token, setToken] = useState<string>(() => getStoredToken());
  const [userProfile, setUserProfile] = useState<OidcUserProfile | null>(() =>
    getStoredUserProfile(),
  );
  const [devTokenInput, setDevTokenInput] = useState("");
  const [stats, setStats] = useState<CatalogStats | null>(null);
  const [apiOffline, setApiOffline] = useState(false);

  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState<"trending" | "rating" | "comments" | "updated">("rating");
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [formatFilter, setFormatFilter] = useState<"" | "manga" | "manhwa" | "manhua">("");
  const [yearEra, setYearEra] = useState<"" | "2020s" | "2010s" | "classic">("");
  const [tagFilter, setTagFilter] = useState<string>("");
  const [subTagFilter, setSubTagFilter] = useState<string>("");
  const [works, setWorks] = useState<WorkSummary[]>([]);
  const [trendingShelf, setTrendingShelf] = useState<WorkSummary[]>([]);
  const [updatedShelf, setUpdatedShelf] = useState<WorkSummary[]>([]);
  const [genres, setGenres] = useState<GenreCount[]>([]);
  const [liveSubGenres, setLiveSubGenres] = useState<GenreCount[]>([]);
  const [hoveredCard, setHoveredCard] = useState<{ key: string; side: "left" | "right" } | null>(
    null,
  );
  const [selected, setSelected] = useState<WorkSummary | null>(() =>
    initialRoute.workId ? readEmbeddedWork() : null,
  );
  // Route ID whose work is on screen for good. A merged work answers under a new ID, so IDs can differ.
  const loadedRouteWorkIdRef = useRef<string | null>(
    selected && !token ? initialRoute.workId : null,
  );
  // The embedded, shelf and "similar" copies have no personal rating, so signed-in readers see them
  // only until the API answers.
  const publicCopyRouteIdRef = useRef<string | null>(
    selected && token ? initialRoute.workId : null,
  );
  const headIsFromServerRef = useRef(true);
  const [workLinkFailed, setWorkLinkFailed] = useState(false);
  const [reviews, setReviews] = useState<ReviewRecord[]>([]);
  const [comments, setComments] = useState<CommentRecord[]>([]);
  const [commentSort, setCommentSort] = useState<"new" | "top">("new");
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
  const [stableFeed, setStableFeed] = useState<ReleaseFeed>(FALLBACK_STABLE_FEED);
  const [msyncReleases, setMsyncReleases] = useState<MsyncReleaseSummary>(FALLBACK_MSYNC_RELEASES);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [introDismissed, setIntroDismissed] = useState<boolean>(readInitialIntroDismissed);

  const [libraryEntries, setLibraryEntries] = useState<UserLibraryEntry[]>([]);
  const [myLists, setMyLists] = useState<MyListsResponse>({ owned: [], following: [] });
  const [libraryRefreshTick, setLibraryRefreshTick] = useState(0);
  const [libraryLoading, setLibraryLoading] = useState(false);
  const [librarySavingWorkId, setLibrarySavingWorkId] = useState<string | null>(null);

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
    document.documentElement.setAttribute("dir", lang === "ar" ? "rtl" : "ltr");
    const themeColorMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (themeColorMeta) {
      themeColorMeta.content = theme === "light" ? "#fff8e8" : "#202124";
    }
    try {
      localStorage.setItem("msync_hub_theme", theme);
      localStorage.setItem("msync_hub_lang", lang);
    } catch {
      // ignore storage errors
    }
  }, [theme, lang]);

  useEffect(() => {
    // Until the work loads, keep the head the edge worker sent instead of claiming to be the homepage.
    if (page === "community" && routeWorkId && !selected && headIsFromServerRef.current) return;
    headIsFromServerRef.current = false;
    const seo = buildRouteSeo({
      page,
      lang,
      creatorSlug,
      listSlug,
      activeList: activeList
        ? {
            slug: activeList.slug,
            title: activeList.title,
            description: activeList.description,
            ownerHandle: activeList.ownerHandle,
            visibility: activeList.visibility,
            isNsfw: activeList.isNsfw,
            coverUrl: activeList.previewCovers[0] ?? null,
          }
        : null,
      selectedWork: selected
        ? {
            workId: selected.workId,
            title: selected.canonicalTitle,
            author: selected.author,
            synopsis: selected.synopsis,
            coverUrl: selected.coverUrl,
            genres: selected.tags,
            avgRating: selected.averageRating,
            ratingCount: selected.ratingCount,
            noindex: selected.noindex,
          }
        : null,
    });
    applyDocumentSeo(seo);
  }, [page, lang, routeWorkId, creatorSlug, listSlug, activeList, selected]);

  useEffect(() => {
    countPage(countedPath(page, { work: Boolean(routeWorkId), list: Boolean(listSlug) }));
  }, [page, routeWorkId, creatorSlug, listSlug]);

  useEffect(() => {
    const onPopState = () => {
      const parsed = parseRoute(window.location.pathname, window.location.hash);
      setPage(parsed.page);
      setRouteWorkId(parsed.workId);
      setCreatorSlug(parsed.creatorSlug ?? null);
      setListSlug(parsed.listSlug ?? null);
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
    nextListSlug: string | null = null,
  ) {
    const nextPath = routeToPath(nextPage, nextWorkId, nextCreatorSlug, nextListSlug);
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, "", nextPath);
    }
    setPage(nextPage);
    setRouteWorkId(nextWorkId);
    setCreatorSlug(nextCreatorSlug);
    setListSlug(nextListSlug);
    setMobileNavOpen(false);
    if (nextPage !== "community") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  // Load live GitHub release feed via CORS-enabled API (switches immediately to channel fallback)
  useEffect(() => {
    const fallback = releaseChannel === "nightly" ? FALLBACK_NIGHTLY_FEED : FALLBACK_STABLE_FEED;
    setReleaseFeed(fallback);
    const controller = new AbortController();
    fetchReleaseFeed(releaseChannel, controller.signal)
      .then((feed) => {
        setReleaseFeed(feed);
        if (releaseChannel === "stable") setStableFeed(feed);
      })
      .catch(() => {
        setReleaseFeed(fallback);
        if (releaseChannel === "stable") setStableFeed(fallback);
      });
    return () => controller.abort();
  }, [releaseChannel]);

  useEffect(() => {
    const controller = new AbortController();
    fetchMsyncReleases(controller.signal)
      .then((summary) => setMsyncReleases(summary))
      .catch(() => {
        // keep FALLBACK_MSYNC_RELEASES
      });
    return () => controller.abort();
  }, []);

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
          setUserProfile(getStoredUserProfile() || decodeJwtProfile(newToken));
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

  useEffect(() => {
    if (!token) {
      setUserProfile(null);
      return;
    }
    const cached = getStoredUserProfile() || decodeJwtProfile(token);
    if (cached) {
      setUserProfile(cached);
    }
    const controller = new AbortController();
    fetchOidcUserProfile(token, controller.signal)
      .then((fetched) => {
        if (fetched) {
          setUserProfile(fetched);
          setStoredUserProfile(fetched);
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [token]);

  function handleSignIn(options?: StartOidcLoginOptions) {
    void startOidcLogin(options).catch((err: unknown) => {
      setError(err instanceof Error ? err.message : "Sign-in failed");
    });
  }

  function handleSignOut() {
    clearSession();
    setToken("");
    setUserProfile(null);
  }

  function handleSwitchAccount() {
    clearSession();
    setToken("");
    setUserProfile(null);
    handleSignIn({ prompt: "login" });
  }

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
  const [worksInitialized, setWorksInitialized] = useState(false);
  const [worksRefetching, setWorksRefetching] = useState(false);
  const worksCacheRef = useRef<Map<string, { ts: number; works: WorkSummary[] }>>(new Map());
  const subGenresCacheRef = useRef<Map<string, GenreCount[]>>(new Map());
  const prevQueryRef = useRef<string>(query);

  function appendYearEraParams(params: URLSearchParams, era: "" | "2020s" | "2010s" | "classic") {
    if (era === "2020s") {
      params.set("yearMin", "2020");
    } else if (era === "2010s") {
      params.set("yearMin", "2010");
      params.set("yearMax", "2019");
    } else if (era === "classic") {
      params.set("yearMax", "2009");
    }
  }

  function matchesFormatLocal(
    tags: string[] | undefined,
    fmt: "" | "manga" | "manhwa" | "manhua",
  ): boolean {
    if (!fmt) return true;
    const lowered = (tags || []).map((tg) => tg.trim().toLowerCase());
    const isManhwa = lowered.some(
      (t) =>
        t === "manhwa" ||
        t === "webtoon" ||
        t === "webtoons" ||
        t === "korean" ||
        t === "long strip" ||
        t === "long-strip",
    );
    const isManhua = lowered.some((t) => t === "manhua" || t === "chinese");
    if (fmt === "manhwa") return isManhwa;
    if (fmt === "manhua") return isManhua;
    return !isManhwa && !isManhua;
  }

  function matchesYearEraLocal(
    year: number | null | undefined,
    era: "" | "2020s" | "2010s" | "classic",
  ): boolean {
    if (!era) return true;
    if (year == null) return false;
    if (era === "2020s") return year >= 2020;
    if (era === "2010s") return year >= 2010 && year <= 2019;
    return year <= 2009;
  }

  const refreshWorks = (
    searchQuery = query,
    signal?: AbortSignal,
    opts?: {
      status?: string;
      format?: "" | "manga" | "manhwa" | "manhua";
      year?: "" | "2020s" | "2010s" | "classic";
      tag?: string;
      subtag?: string;
      sort?: "trending" | "rating" | "comments" | "updated";
      bypassCache?: boolean;
    },
  ) => {
    const activeStatus = opts?.status ?? statusFilter;
    const activeFormat = opts?.format ?? formatFilter;
    const activeYear = opts?.year ?? yearEra;
    const activeTag = opts?.tag ?? tagFilter;
    const activeSubTag = opts?.subtag ?? subTagFilter;
    const activeSort = opts?.sort ?? sortBy;
    const params = new URLSearchParams();
    params.set("limit", String(WORKS_PAGE_SIZE));
    params.set("offset", "0");
    if (searchQuery.trim()) params.set("q", searchQuery.trim());
    if (activeStatus) params.set("status", activeStatus);
    if (activeFormat) params.set("format", activeFormat);
    appendYearEraParams(params, activeYear);
    if (activeTag) params.set("tag", activeTag);
    if (activeSubTag) params.set("subtag", activeSubTag);
    if (activeSort) params.set("sort", activeSort);
    const cacheKey = `${params.toString()}|${token ? "auth" : "anon"}`;
    const cached = !opts?.bypassCache ? worksCacheRef.current.get(cacheKey) : undefined;
    if (cached && Date.now() - cached.ts < 60_000) {
      setWorks(cached.works);
      setHasMoreWorks(cached.works.length >= WORKS_PAGE_SIZE);
      setWorksInitialized(true);
      setWorksRefetching(false);
      setApiOffline(false);
      setError(null);
      return Promise.resolve();
    }

    setWorksRefetching(true);
    const url = `${API_BASE}/v1/works?${params.toString()}`;
    return fetch(url, { headers: authHeaders, signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((data: { works: WorkSummary[] }) => {
        const list = Array.isArray(data.works) ? data.works : [];
        worksCacheRef.current.set(cacheKey, { ts: Date.now(), works: list });
        setWorks(list);
        setHasMoreWorks(list.length >= WORKS_PAGE_SIZE);
        setWorksInitialized(true);
        setWorksRefetching(false);
        setApiOffline(false);
        setError(null);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setWorksInitialized(true);
        setWorksRefetching(false);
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
      if (formatFilter) params.set("format", formatFilter);
      appendYearEraParams(params, yearEra);
      if (tagFilter) params.set("tag", tagFilter);
      if (subTagFilter) params.set("subtag", subTagFilter);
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
    fetch(`${API_BASE}/v1/works?sort=trending&limit=6`, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : { works: [] }))
      .then((d: { works: WorkSummary[] }) =>
        setTrendingShelf(Array.isArray(d.works) ? d.works : []),
      )
      .catch(() => setTrendingShelf([]));
    fetch(`${API_BASE}/v1/works?sort=updated&limit=18`, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : { works: [] }))
      .then((d: { works: WorkSummary[] }) => setUpdatedShelf(Array.isArray(d.works) ? d.works : []))
      .catch(() => setUpdatedShelf([]));
    fetch(`${API_BASE}/v1/genres?limit=40`, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : { genres: [] }))
      .then((d: { genres?: GenreCount[] }) => setGenres(Array.isArray(d.genres) ? d.genres : []))
      .catch(() => setGenres([]));
    return () => controller.abort();
  }, []);

  const distinctUpdatedShelf = useMemo(() => {
    const trendingIds = new Set(trendingShelf.slice(0, 6).map((w) => w.workId));
    const fresh = updatedShelf.filter((w) => !trendingIds.has(w.workId));
    return (fresh.length >= 4 ? fresh : updatedShelf).slice(0, 6);
  }, [trendingShelf, updatedShelf]);

  const effectiveGenres = useMemo<GenreCount[]>(() => {
    const counts = new Map<string, number>();
    if (genres.length > 0) {
      for (const g of genres) {
        const k = normalizeTagKey(g.tag);
        if (k && g.count > 0) counts.set(k, (counts.get(k) || 0) + g.count);
      }
    } else if (apiOffline || works.length > 0) {
      const source = works.length > 0 ? works : SHOWCASE_WORKS;
      const skip = new Set([
        "manga",
        "manhwa",
        "manhua",
        "webtoon",
        "webtoons",
        "korean",
        "chinese",
      ]);
      for (const w of source) {
        for (const t of w.tags || []) {
          const k = normalizeTagKey(t);
          if (!k || skip.has(k)) continue;
          counts.set(k, (counts.get(k) || 0) + 1);
        }
      }
    }
    return Array.from(counts.entries())
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
  }, [genres, works, apiOffline]);

  // Only surface genres that actually have works so dropdown picks never hit 0-result dead ends.
  const searchableGenreOptions = useMemo<GenreCount[]>(() => {
    if (effectiveGenres.length > 0) {
      return effectiveGenres;
    }
    return Object.keys(GENRE_SUBGENRES)
      .map((tag) => ({ tag, count: 0 }))
      .sort((a, b) => a.tag.localeCompare(b.tag));
  }, [effectiveGenres]);

  useEffect(() => {
    if (!tagFilter) {
      setLiveSubGenres([]);
      setSubTagFilter("");
      return;
    }
    if (apiOffline) {
      setLiveSubGenres([]);
      return;
    }
    const cached = subGenresCacheRef.current.get(tagFilter);
    if (cached) {
      setLiveSubGenres(cached);
      return;
    }
    const controller = new AbortController();
    fetch(`${API_BASE}/v1/genres?parent=${encodeURIComponent(tagFilter)}&limit=24`, {
      signal: controller.signal,
    })
      .then((r) => (r.ok ? r.json() : { genres: [] }))
      .then((d: { genres?: GenreCount[] }) => {
        const list = Array.isArray(d.genres) ? d.genres : [];
        subGenresCacheRef.current.set(tagFilter, list);
        setLiveSubGenres(list);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setLiveSubGenres([]);
      });
    return () => controller.abort();
  }, [tagFilter, apiOffline]);

  const activeSubGenres = useMemo(
    () => resolveSubGenres(tagFilter, liveSubGenres),
    [tagFilter, liveSubGenres],
  );

  useEffect(() => {
    const controller = new AbortController();
    const queryChanged = prevQueryRef.current !== query;
    prevQueryRef.current = query;
    if (queryChanged) {
      const timer = window.setTimeout(() => {
        void refreshWorks(query, controller.signal);
      }, 180);
      return () => {
        window.clearTimeout(timer);
        controller.abort();
      };
    }
    void refreshWorks(query, controller.signal);
    return () => controller.abort();
  }, [query, statusFilter, formatFilter, yearEra, tagFilter, subTagFilter, sortBy, token]);

  const hasActiveFilters = Boolean(
    query.trim() || statusFilter || formatFilter || yearEra || tagFilter || subTagFilter,
  );
  const showingShowcase = apiOffline;

  const visibleWorks = useMemo<WorkSummary[]>(() => {
    if (!showingShowcase) return works;
    const q = query.trim().toLowerCase();
    const tagKey = normalizeTagKey(tagFilter);
    const subKey = normalizeTagKey(subTagFilter);
    return SHOWCASE_WORKS.filter((w) => {
      if (statusFilter && (w.status || "").toLowerCase() !== statusFilter) return false;
      if (!matchesFormatLocal(w.tags, formatFilter)) return false;
      if (!matchesYearEraLocal(w.releaseYear, yearEra)) return false;
      const wKeys = (w.tags || []).map(normalizeTagKey);
      if (tagKey && !wKeys.includes(tagKey)) return false;
      if (subKey && !wKeys.includes(subKey)) return false;
      if (!q) return true;
      return (
        w.canonicalTitle.toLowerCase().includes(q) ||
        w.author.toLowerCase().includes(q) ||
        w.tags.some((tag) => tag.toLowerCase().includes(q))
      );
    });
  }, [showingShowcase, works, query, statusFilter, formatFilter, yearEra, tagFilter, subTagFilter]);

  const sortedWorks = useMemo(() => {
    const copy = [...visibleWorks];
    if (sortBy === "comments") {
      copy.sort((a, b) => b.commentCount - a.commentCount || b.averageRating - a.averageRating);
    } else if (sortBy === "trending") {
      copy.sort(
        (a, b) =>
          b.commentCount * 3 + b.ratingCount * 2 - (a.commentCount * 3 + a.ratingCount * 2) ||
          b.averageRating - a.averageRating,
      );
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

  const fallbackSimilarWorks = useMemo<WorkSummary[]>(() => {
    if (!selected || !selected.tags || selected.tags.length === 0) return [];
    const target = new Set(selected.tags.map((tg) => tg.trim().toLowerCase()));
    const pool = showingShowcase ? SHOWCASE_WORKS : works;
    return pool
      .filter((w) => w.workId !== selected.workId)
      .map((w) => ({
        work: w,
        overlap: (w.tags || []).filter((tg) => target.has(tg.trim().toLowerCase())).length,
      }))
      .filter((item) => item.overlap > 0)
      .sort(
        (a, b) =>
          b.overlap - a.overlap ||
          b.work.averageRating - a.work.averageRating ||
          b.work.ratingCount - a.work.ratingCount,
      )
      .slice(0, 6)
      .map((item) => item.work);
  }, [selected, showingShowcase, works]);

  // Keep selected work in sync with deep link (/work/:workId) — default to pure grid view
  useEffect(() => {
    if (!routeWorkId) {
      loadedRouteWorkIdRef.current = null;
      publicCopyRouteIdRef.current = null;
      setSelected(null);
      return;
    }
    const inCatalog = sortedWorks.find((w) => w.workId === routeWorkId);
    const onShelf =
      loadedRouteWorkIdRef.current === routeWorkId || publicCopyRouteIdRef.current === routeWorkId
        ? undefined
        : trendingShelf.find((w) => w.workId === routeWorkId) ||
          updatedShelf.find((w) => w.workId === routeWorkId);
    const found = inCatalog || onShelf;
    if (found) {
      const isPublicCopy = Boolean(token) && found === onShelf;
      loadedRouteWorkIdRef.current = isPublicCopy ? null : routeWorkId;
      publicCopyRouteIdRef.current = isPublicCopy ? routeWorkId : null;
      setSelected((current) => {
        // Catalog copies don't say whether the page is kept out of search, so carry that over.
        const next =
          current?.workId === found.workId && current.noindex ? { ...found, noindex: true } : found;
        return isSameWork(current, next) ? current : next;
      });
    }
  }, [sortedWorks, trendingShelf, updatedShelf, routeWorkId]);

  // The catalog only holds its first page, so a link to any other title loads that title itself.
  useEffect(() => {
    setWorkLinkFailed(false);
    if (!routeWorkId || loadedRouteWorkIdRef.current === routeWorkId) return;
    if (selected?.workId === routeWorkId) {
      if (!token) {
        loadedRouteWorkIdRef.current = routeWorkId;
        return;
      }
      publicCopyRouteIdRef.current = routeWorkId;
    }
    const showsPublicCopy = publicCopyRouteIdRef.current === routeWorkId;
    if (!showsPublicCopy) {
      publicCopyRouteIdRef.current = null;
      // Back or forward from another title: never show that title under this address.
      setSelected(null);
    }
    const controller = new AbortController();
    fetchWork(API_BASE, routeWorkId, {
      headers: authHeaders,
      signal: controller.signal,
      // A rating saved a moment ago must not be hidden by the browser's copy.
      cache: token ? "no-cache" : "default",
    })
      .catch(() => null)
      .then((work) => {
        if (controller.signal.aborted || loadedRouteWorkIdRef.current === routeWorkId) return;
        if (!work) {
          setWorkLinkFailed(!showsPublicCopy);
          return;
        }
        loadedRouteWorkIdRef.current = routeWorkId;
        publicCopyRouteIdRef.current = null;
        setWorkLinkFailed(false);
        setSelected(work);
      });
    return () => controller.abort();
    // `selected` is only read when the address changes. Depending on it would cancel the request above.
  }, [routeWorkId, authHeaders]);

  const loadWorkDetails = (
    work: WorkSummary,
    chFilter = chapterFilter,
    cSort = commentSort,
    signal?: AbortSignal,
  ) => {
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
    const commentParams = new URLSearchParams();
    if (chFilter.trim()) commentParams.set("chapter", chFilter.trim());
    if (cSort === "top") commentParams.set("sort", "top");
    const qs = commentParams.toString() ? `?${commentParams.toString()}` : "";
    fetch(`${API_BASE}/v1/works/${safeId}/comments${qs}`, { headers: authHeaders, signal })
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

    fetch(`${API_BASE}/v1/works/${safeId}/details`, { headers: authHeaders, signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: WorkMetadataDetails | null) => {
        if (data && data.workId === work.workId) {
          setWorkDetails({
            workId: data.workId,
            aliases: Array.isArray(data.aliases) ? data.aliases : [],
            trackerListings: Array.isArray(data.trackerListings) ? data.trackerListings : [],
            officialLinks: Array.isArray(data.officialLinks) ? data.officialLinks : [],
            scoreDistribution: Array.isArray(data.scoreDistribution)
              ? data.scoreDistribution
              : undefined,
            similarWorks: Array.isArray(data.similarWorks) ? data.similarWorks : [],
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
    loadWorkDetails(selected, chapterFilter, commentSort, controller.signal);
    return () => controller.abort();
  }, [selected, chapterFilter, commentSort, apiOffline, token]);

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
      // A slower answer to the page's own request would bring the old rating back.
      if (updated.workId === routeWorkId) loadedRouteWorkIdRef.current = routeWorkId;
      setSelected({ ...updated, noindex: selected.noindex });
      setReviewText("");
      setStatusMsg(`Saved ★ ${stars}`);
      worksCacheRef.current.clear();
      await refreshWorks(query, undefined, { bypassCache: true });
      loadWorkDetails(updated, chapterFilter, commentSort);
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
      worksCacheRef.current.clear();
      await refreshWorks(query, undefined, { bypassCache: true });
      loadWorkDetails(selected, chapterFilter, commentSort);
      refreshStats();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to post comment");
    }
  }

  async function handleVoteComment(commentId: string) {
    if (!selected || !token || selected.isPreview) return;
    try {
      const safeId = encodeURIComponent(selected.workId);
      const safeCid = encodeURIComponent(commentId);
      const res = await fetch(`${API_BASE}/v1/works/${safeId}/comments/${safeCid}/vote`, {
        method: "POST",
        headers: authHeaders,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const vote = (await res.json()) as { commentId: string; liked: boolean; likeCount: number };
      setComments((prev) =>
        prev.map((c) =>
          c.id === vote.commentId
            ? { ...c, viewerLiked: vote.liked, likeCount: vote.likeCount }
            : c,
        ),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to vote");
    }
  }

  const libraryMap = useMemo(() => {
    const map = new Map<string, UserLibraryEntry>();
    for (const entry of libraryEntries) {
      map.set(entry.work.workId, entry);
    }
    return map;
  }, [libraryEntries]);

  function renderCardStatusDot(workId: string) {
    const entry = libraryMap.get(workId);
    if (!entry) return null;
    const label = formatReadingStatus(entry.status, t);
    const chSuffix = entry.progressChapter != null ? ` · Ch. ${entry.progressChapter}` : "";
    return (
      <span
        className={`card-status-dot status-${entry.status}`}
        title={`${label}${chSuffix}`}
        aria-label={`${label}${chSuffix}`}
      />
    );
  }

  useEffect(() => {
    if (!token || apiOffline) {
      setLibraryEntries([]);
      setMyLists({ owned: [], following: [] });
      setLibraryLoading(false);
      return;
    }
    const controller = new AbortController();
    setLibraryLoading(true);
    Promise.all([
      fetch(`${API_BASE}/v1/me/library`, {
        headers: authHeaders,
        signal: controller.signal,
      })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetch(`${API_BASE}/v1/me/lists`, {
        headers: authHeaders,
        signal: controller.signal,
      })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ])
      .then(
        ([libData, listsData]: [
          { entries?: UserLibraryEntry[] } | null,
          MyListsResponse | null,
        ]) => {
          if (libData && Array.isArray(libData.entries)) {
            setLibraryEntries(libData.entries);
          }
          if (listsData && Array.isArray(listsData.owned)) {
            setMyLists({
              owned: listsData.owned,
              following: Array.isArray(listsData.following) ? listsData.following : [],
            });
          }
        },
      )
      .finally(() => {
        setLibraryLoading(false);
      });
    return () => controller.abort();
  }, [token, apiOffline, authHeaders, libraryRefreshTick]);

  async function handleUpdateMyList(
    listId: string,
    patch: { visibility?: ListVisibility; isNsfw?: boolean },
  ) {
    if (!token || apiOffline) return;
    try {
      const res = await fetch(`${API_BASE}/v1/me/lists/${encodeURIComponent(listId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...authHeaders },
        body: JSON.stringify(patch),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const updated = (await res.json()) as UserListSummary;
      setMyLists((prev) => ({
        ...prev,
        owned: prev.owned.map((l) => (l.listId === updated.listId ? updated : l)),
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update list");
    }
  }

  async function handleSaveLibrary(
    workId: string,
    payload: { status?: ReadingStatus; progressChapter?: number; isFavorite?: boolean },
  ) {
    if (!token || apiOffline) return;
    setLibrarySavingWorkId(workId);
    try {
      const safeId = encodeURIComponent(workId);
      const res = await fetch(`${API_BASE}/v1/me/library/${safeId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", ...authHeaders },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const saved = (await res.json()) as UserLibraryEntry;
      setLibraryEntries((prev) => {
        const rest = prev.filter((e) => e.work.workId !== saved.work.workId);
        return [saved, ...rest];
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update library");
    } finally {
      setLibrarySavingWorkId((cur) => (cur === workId ? null : cur));
    }
  }

  async function handleRemoveLibrary(workId: string) {
    if (!token || apiOffline) return;
    setLibrarySavingWorkId(workId);
    try {
      const safeId = encodeURIComponent(workId);
      const res = await fetch(`${API_BASE}/v1/me/library/${safeId}`, {
        method: "DELETE",
        headers: authHeaders,
      });
      if (!res.ok && res.status !== 404) throw new Error(`HTTP ${res.status}`);
      setLibraryEntries((prev) => prev.filter((e) => e.work.workId !== workId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to remove from library");
    } finally {
      setLibrarySavingWorkId((cur) => (cur === workId ? null : cur));
    }
  }

  const navItems = [
    ["community", t.navCommunity],
    ["lists", t.navLists],
    ["library", t.navLibrary],
    ["creators", t.navCreators],
    ["download", t.navDownload],
    ["plugin-builder", t.navPluginBuilder],
    ["docs", t.navDocs],
    ["faq", t.navFaq],
    ["changelogs", t.navChangelogs],
  ] as const;

  return (
    <GluiProvider
      theme={theme}
      locale={komikumoGluiLocale(lang)}
      dir={komikumoGluiDirection(lang)}
      messages={komikumoGluiMessages(lang)}
      wrapContainer={false}
    >
      <div className="site-root">
        <header className="site-header">
          <div className="header-inner">
            <a
              href="/"
              className="brand"
              aria-label="Komikumo"
              onClick={(e) => {
                e.preventDefault();
                navigate("community", null);
              }}
            >
              <img
                src={theme === "light" ? komikumoLogoPrimary : komikumoLogoReverse}
                alt="Komikumo"
                className="brand-wordmark"
              />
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
                  {key === "library" && token && libraryEntries.length > 0 && (
                    <span className="nav-badge">{libraryEntries.length}</span>
                  )}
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
                onNavigateDoc={(topic) => {
                  setDocTopic(topic);
                  navigate("docs", null);
                  window.history.replaceState(null, "", `/docs#${topic}`);
                }}
                onToggleTheme={() => setTheme((prev) => (prev === "light" ? "dark" : "light"))}
                onToggleLang={() => setLang((prev) => getNextLang(prev))}
                onSelectLang={(next) => setLang(next)}
              />
              <select
                className="lang-select header-desktop-util"
                value={lang}
                onChange={(e) => setLang(normalizeLang(e.target.value, "en"))}
                aria-label="Language"
                title="Switch language"
              >
                {SUPPORTED_LANGUAGES.map((item) => (
                  <option key={item.code} value={item.code}>
                    {item.shortLabel}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn-ghost btn-sm header-desktop-util"
                onClick={() => setTheme((prev) => (prev === "light" ? "dark" : "light"))}
                aria-label="Toggle theme"
                title={theme === "light" ? t.darkMode : t.lightMode}
              >
                {theme === "light" ? (
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                  </svg>
                ) : (
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <circle cx="12" cy="12" r="4" />
                    <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
                  </svg>
                )}
              </button>
              <AccountMenu
                lang={lang}
                token={token}
                userProfile={userProfile}
                oidcConfigured={isOidcConfigured()}
                onSignIn={handleSignIn}
                onSignOut={handleSignOut}
                onSwitchAccount={handleSwitchAccount}
                onOpenLibrary={() => navigate("library", null)}
              />
              <button
                type="button"
                className="btn-ghost btn-sm mobile-menu-btn"
                aria-label={mobileNavOpen ? "Tutup menu navigasi" : "Buka menu navigasi"}
                aria-expanded={mobileNavOpen}
                aria-controls="mobile-nav-drawer"
                onClick={() => setMobileNavOpen((prev) => !prev)}
              >
                {mobileNavOpen ? (
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                  >
                    <line x1="6" y1="6" x2="18" y2="18" />
                    <line x1="18" y1="6" x2="6" y2="18" />
                  </svg>
                ) : (
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                  >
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
              <nav
                id="mobile-nav-drawer"
                className="mobile-nav-drawer"
                aria-label="Mobile Navigation"
              >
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
                  <select
                    className="lang-select"
                    value={lang}
                    onChange={(e) => setLang(normalizeLang(e.target.value, "en"))}
                    aria-label="Language"
                  >
                    {SUPPORTED_LANGUAGES.map((item) => (
                      <option key={item.code} value={item.code}>
                        {item.nativeLabel}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    onClick={() => setTheme((prev) => (prev === "light" ? "dark" : "light"))}
                  >
                    {theme === "light" ? t.darkMode : t.lightMode}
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
                  <img src={kumoWaveMascot} alt="" className="kumo-intro-mascot" />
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
                  {hasActiveFilters && worksInitialized ? (
                    <span className="hub-count-pill is-filtered">
                      {sortedWorks.length}
                      {hasMoreWorks ? "+" : ""} {t.resultsLabel}
                    </span>
                  ) : stats ? (
                    <span className="hub-count-pill">
                      {stats.workCount} {t.statWorks}
                    </span>
                  ) : null}
                </div>

                <div className="hub-bar-right">
                  <div className="segmented-control" role="tablist" aria-label="Sort catalog">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={sortBy === "trending"}
                      className={sortBy === "trending" ? "seg-btn active" : "seg-btn"}
                      onClick={() => setSortBy("trending")}
                    >
                      {t.sortTrending}
                    </button>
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
              {workLinkFailed && !selected && (
                <div className="notice compact-notice" role="alert">
                  {t.workLinkFailed}
                </div>
              )}
              {error && <div className="notice compact-notice">{error}</div>}
              {statusMsg && <div className="notice compact-notice success">{statusMsg}</div>}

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
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder={t.searchPlaceholder}
                    />
                  </label>

                  <div
                    className={
                      tagFilter && activeSubGenres.length > 0
                        ? "filter-select-group has-subgenre"
                        : "filter-select-group"
                    }
                  >
                    <UiSelect
                      searchable
                      ariaLabel={t.genreAll}
                      searchPlaceholder={t.genreSearchPlaceholder}
                      emptyText={t.genreEmpty}
                      value={normalizeTagKey(tagFilter)}
                      active={Boolean(tagFilter)}
                      onChange={(v) => {
                        setTagFilter(v);
                        setSubTagFilter("");
                      }}
                      options={[
                        { value: "", label: t.genreAll },
                        ...searchableGenreOptions.map((g) => ({
                          value: g.tag,
                          label: formatTagLabel(g.tag),
                          meta: g.count > 0 ? String(g.count) : undefined,
                          keywords: getSearchKeywordsForTag(g.tag),
                        })),
                      ]}
                    />

                    {tagFilter && activeSubGenres.length > 0 && (
                      <UiSelect
                        searchable
                        ariaLabel={t.subGenreAll}
                        searchPlaceholder={t.subGenreSearchPlaceholder}
                        emptyText={t.subGenreEmpty}
                        value={normalizeTagKey(subTagFilter)}
                        active={Boolean(subTagFilter)}
                        onChange={(v) => setSubTagFilter(v)}
                        options={[
                          {
                            value: "",
                            label: t.subGenreAll,
                          },
                          ...activeSubGenres.map((sg) => ({
                            value: sg.tag,
                            label: formatTagLabel(sg.tag),
                            meta: sg.count > 0 ? String(sg.count) : undefined,
                            keywords: getSearchKeywordsForTag(sg.tag),
                          })),
                        ]}
                      />
                    )}

                    <UiSelect
                      ariaLabel={t.formatAll}
                      value={formatFilter}
                      active={Boolean(formatFilter)}
                      onChange={(v) => setFormatFilter(v as "" | "manga" | "manhwa" | "manhua")}
                      options={[
                        { value: "", label: t.formatAll },
                        { value: "manga", label: t.formatManga },
                        { value: "manhwa", label: t.formatManhwa },
                        { value: "manhua", label: t.formatManhua },
                      ]}
                    />

                    <UiSelect
                      ariaLabel={t.yearAll}
                      value={yearEra}
                      active={Boolean(yearEra)}
                      onChange={(v) => setYearEra(v as "" | "2020s" | "2010s" | "classic")}
                      options={[
                        { value: "", label: t.yearAll },
                        { value: "2020s", label: t.year2020s },
                        { value: "2010s", label: t.year2010s },
                        { value: "classic", label: t.yearClassic },
                      ]}
                    />
                  </div>
                </div>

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
                  {(effectiveGenres.length > 0
                    ? effectiveGenres.slice(0, 8).map((g) => g.tag)
                    : [
                        "action",
                        "fantasy",
                        "adventure",
                        "romance",
                        "comedy",
                        "drama",
                        "murim",
                        "sci fi",
                      ]
                  ).map((tg) => (
                    <button
                      key={`tg-${tg}`}
                      type="button"
                      className={
                        normalizeTagKey(tagFilter) === normalizeTagKey(tg) ? "chip active" : "chip"
                      }
                      onClick={() => {
                        const next = normalizeTagKey(tagFilter) === normalizeTagKey(tg) ? "" : tg;
                        setTagFilter(next);
                        setSubTagFilter("");
                      }}
                    >
                      {formatTagLabel(tg)}
                    </button>
                  ))}
                  {hasActiveFilters && (
                    <button
                      type="button"
                      className="filter-reset-btn"
                      onClick={() => {
                        setQuery("");
                        setStatusFilter("");
                        setFormatFilter("");
                        setYearEra("");
                        setTagFilter("");
                        setSubTagFilter("");
                      }}
                      aria-label="Reset filters"
                      title="Reset filters"
                    >
                      ✕
                    </button>
                  )}
                </div>
              </div>

              {!hasActiveFilters &&
                !showingShowcase &&
                (trendingShelf.length > 0 || updatedShelf.length > 0) && (
                  <div className="discovery-shelves">
                    {trendingShelf.length > 0 && (
                      <section className="discovery-shelf">
                        <div className="shelf-head">
                          <h2 className="shelf-title">{t.shelfTrending}</h2>
                          <button
                            type="button"
                            className="shelf-more-btn"
                            onClick={() => {
                              setSortBy("trending");
                              document
                                .getElementById("catalog-all-grid")
                                ?.scrollIntoView({ behavior: "smooth" });
                            }}
                          >
                            {t.shelfSeeAll}
                          </button>
                        </div>
                        <div className="shelf-row">
                          {trendingShelf.slice(0, 6).map((w) => {
                            const cardKey = `tr-${w.workId}`;
                            const chLabel =
                              w.latestChapter != null
                                ? `Ch. ${w.latestChapter}`
                                : w.chapterCount
                                  ? `${w.chapterCount} ch`
                                  : null;
                            const hoverSide =
                              hoveredCard?.key === cardKey ? hoveredCard.side : null;
                            return (
                              <div
                                key={cardKey}
                                className="catalog-card-shell"
                                onMouseEnter={(e) => {
                                  const rect = e.currentTarget.getBoundingClientRect();
                                  setHoveredCard({
                                    key: cardKey,
                                    side: rect.right + 286 > window.innerWidth ? "left" : "right",
                                  });
                                }}
                                onMouseLeave={() =>
                                  setHoveredCard((prev) => (prev?.key === cardKey ? null : prev))
                                }
                              >
                                <WorkLink
                                  workId={w.workId}
                                  className={
                                    selected?.workId === w.workId
                                      ? "catalog-card active"
                                      : "catalog-card"
                                  }
                                  onOpen={() => {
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
                                      eager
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
                                    <strong className="catalog-card-title">
                                      {renderCardStatusDot(w.workId)}
                                      {w.canonicalTitle}
                                    </strong>
                                    <div className="catalog-card-sub">
                                      <span className="catalog-card-author">
                                        {w.author || (w.status ? w.status : "—")}
                                      </span>
                                      {w.commentCount > 0 && (
                                        <span className="catalog-card-comments">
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
                                          {w.commentCount}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </WorkLink>
                                {hoverSide && (
                                  <div
                                    className={`card-hover-popover side-${hoverSide}`}
                                    role="tooltip"
                                  >
                                    <div className="hover-pop-top">
                                      <span className="hover-pop-meta">
                                        {[w.status, w.releaseYear].filter(Boolean).join(" · ") ||
                                          "Catalog"}
                                      </span>
                                      {w.ratingCount > 0 && (
                                        <span className="hover-pop-rating">
                                          ★ {w.averageRating.toFixed(1)}
                                        </span>
                                      )}
                                    </div>
                                    <strong className="hover-pop-title">{w.canonicalTitle}</strong>
                                    {w.author && (
                                      <span className="hover-pop-author">{w.author}</span>
                                    )}
                                    {w.synopsis && (
                                      <p className="hover-pop-synopsis">
                                        {cleanSynopsisPreview(w.synopsis)}
                                      </p>
                                    )}
                                    {w.tags && w.tags.length > 0 && (
                                      <div className="hover-pop-tags">
                                        {w.tags.slice(0, 3).map((tg) => (
                                          <span key={tg} className="hover-pop-tag">
                                            {formatTagLabel(tg)}
                                          </span>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </section>
                    )}

                    <TopRankingsSection
                      lang={lang}
                      apiBase={API_BASE}
                      authHeaders={authHeaders}
                      apiOffline={apiOffline}
                      genres={effectiveGenres}
                      fallbackWorks={visibleWorks}
                      selectedWorkId={selected?.workId ?? null}
                      renderStatusDot={renderCardStatusDot}
                      onSelectWork={(w) => {
                        setSelected(w);
                        setChapterFilter("");
                        navigate("community", w.workId);
                      }}
                      onBrowseGenre={(tag, subTag, fmt) => {
                        if (tag) setTagFilter(tag);
                        setSubTagFilter(subTag || "");
                        if (fmt) setFormatFilter(fmt);
                        document
                          .getElementById("catalog-all-grid")
                          ?.scrollIntoView({ behavior: "smooth" });
                      }}
                      labels={t}
                    />

                    {distinctUpdatedShelf.length > 0 && (
                      <section className="discovery-shelf">
                        <div className="shelf-head">
                          <h2 className="shelf-title">{t.shelfUpdated}</h2>
                          <button
                            type="button"
                            className="shelf-more-btn"
                            onClick={() => {
                              setSortBy("updated");
                              document
                                .getElementById("catalog-all-grid")
                                ?.scrollIntoView({ behavior: "smooth" });
                            }}
                          >
                            {t.shelfSeeAll}
                          </button>
                        </div>
                        <div className="shelf-row">
                          {distinctUpdatedShelf.map((w) => {
                            const cardKey = `up-${w.workId}`;
                            const chLabel =
                              w.latestChapter != null
                                ? `Ch. ${w.latestChapter}`
                                : w.chapterCount
                                  ? `${w.chapterCount} ch`
                                  : null;
                            const hoverSide =
                              hoveredCard?.key === cardKey ? hoveredCard.side : null;
                            return (
                              <div
                                key={cardKey}
                                className="catalog-card-shell"
                                onMouseEnter={(e) => {
                                  const rect = e.currentTarget.getBoundingClientRect();
                                  setHoveredCard({
                                    key: cardKey,
                                    side: rect.right + 286 > window.innerWidth ? "left" : "right",
                                  });
                                }}
                                onMouseLeave={() =>
                                  setHoveredCard((prev) => (prev?.key === cardKey ? null : prev))
                                }
                              >
                                <WorkLink
                                  workId={w.workId}
                                  className={
                                    selected?.workId === w.workId
                                      ? "catalog-card active"
                                      : "catalog-card"
                                  }
                                  onOpen={() => {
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
                                      eager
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
                                    <strong className="catalog-card-title">
                                      {renderCardStatusDot(w.workId)}
                                      {w.canonicalTitle}
                                    </strong>
                                    <div className="catalog-card-sub">
                                      <span className="catalog-card-author">
                                        {w.author || (w.status ? w.status : "—")}
                                      </span>
                                      {w.commentCount > 0 && (
                                        <span className="catalog-card-comments">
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
                                          {w.commentCount}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </WorkLink>
                                {hoverSide && (
                                  <div
                                    className={`card-hover-popover side-${hoverSide}`}
                                    role="tooltip"
                                  >
                                    <div className="hover-pop-top">
                                      <span className="hover-pop-meta">
                                        {[w.status, w.releaseYear].filter(Boolean).join(" · ") ||
                                          "Catalog"}
                                      </span>
                                      {w.ratingCount > 0 && (
                                        <span className="hover-pop-rating">
                                          ★ {w.averageRating.toFixed(1)}
                                        </span>
                                      )}
                                    </div>
                                    <strong className="hover-pop-title">{w.canonicalTitle}</strong>
                                    {w.author && (
                                      <span className="hover-pop-author">{w.author}</span>
                                    )}
                                    {w.synopsis && (
                                      <p className="hover-pop-synopsis">
                                        {cleanSynopsisPreview(w.synopsis)}
                                      </p>
                                    )}
                                    {w.tags && w.tags.length > 0 && (
                                      <div className="hover-pop-tags">
                                        {w.tags.slice(0, 3).map((tg) => (
                                          <span key={tg} className="hover-pop-tag">
                                            {formatTagLabel(tg)}
                                          </span>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </section>
                    )}
                  </div>
                )}

              <main id="catalog-all-grid" className="catalog-stage">
                {!worksInitialized && !apiOffline ? (
                  <div className="catalog-grid" aria-busy="true" aria-label={t.loadingCatalog}>
                    {Array.from({ length: 12 }).map((_, idx) => (
                      <div key={`csk-${idx}`} className="catalog-card-shell" aria-hidden="true">
                        <div className="catalog-card catalog-skeleton-card">
                          <div className="catalog-cover-wrap skeleton-block" />
                          <div className="catalog-card-meta">
                            <div className="skeleton-line skeleton-line-title" />
                            <div className="skeleton-line skeleton-line-sub" />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : sortedWorks.length === 0 ? (
                  <div className="empty-catalog-state">
                    <p className="muted">{t.emptyWorks}</p>
                  </div>
                ) : (
                  <>
                    <div
                      className={worksRefetching ? "catalog-grid is-refetching" : "catalog-grid"}
                    >
                      {sortedWorks.map((w, idx) => {
                        const cardKey = `grid-${w.workId}`;
                        const chLabel =
                          w.latestChapter != null
                            ? `Ch. ${w.latestChapter}`
                            : w.chapterCount
                              ? `${w.chapterCount} ch`
                              : null;
                        const hoverSide = hoveredCard?.key === cardKey ? hoveredCard.side : null;
                        return (
                          <div
                            key={cardKey}
                            className="catalog-card-shell"
                            onMouseEnter={(e) => {
                              const rect = e.currentTarget.getBoundingClientRect();
                              setHoveredCard({
                                key: cardKey,
                                side: rect.right + 286 > window.innerWidth ? "left" : "right",
                              });
                            }}
                            onMouseLeave={() =>
                              setHoveredCard((prev) => (prev?.key === cardKey ? null : prev))
                            }
                          >
                            <WorkLink
                              workId={w.workId}
                              className={
                                selected?.workId === w.workId
                                  ? "catalog-card active"
                                  : "catalog-card"
                              }
                              onOpen={() => {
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
                                  eager={idx < 12}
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
                                <strong className="catalog-card-title">
                                  {renderCardStatusDot(w.workId)}
                                  {w.canonicalTitle}
                                </strong>
                                <div className="catalog-card-sub">
                                  <span className="catalog-card-author">
                                    {w.author || (w.status ? w.status : "—")}
                                  </span>
                                  {w.commentCount > 0 && (
                                    <span
                                      className="catalog-card-comments"
                                      aria-label={`${w.commentCount} ${t.statComments}`}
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
                                      {w.commentCount}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </WorkLink>

                            {hoverSide && (
                              <div
                                className={`card-hover-popover side-${hoverSide}`}
                                role="tooltip"
                              >
                                <div className="hover-pop-top">
                                  <span className="hover-pop-meta">
                                    {[w.status, w.releaseYear].filter(Boolean).join(" · ") ||
                                      "Catalog"}
                                  </span>
                                  {w.ratingCount > 0 && (
                                    <span className="hover-pop-rating">
                                      ★ {w.averageRating.toFixed(1)}
                                    </span>
                                  )}
                                </div>
                                <strong className="hover-pop-title">{w.canonicalTitle}</strong>
                                {w.author && <span className="hover-pop-author">{w.author}</span>}
                                {w.synopsis && (
                                  <p className="hover-pop-synopsis">
                                    {cleanSynopsisPreview(w.synopsis)}
                                  </p>
                                )}
                                {w.tags && w.tags.length > 0 && (
                                  <div className="hover-pop-tags">
                                    {w.tags.slice(0, 3).map((tg) => (
                                      <span key={tg} className="hover-pop-tag">
                                        {formatTagLabel(tg)}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {!showingShowcase && hasMoreWorks && (
                      <div className="catalog-load-more">
                        {!hasActiveFilters && stats && stats.workCount > sortedWorks.length && (
                          <span className="meta">
                            {`${t.showingPrefix} ${sortedWorks.length} ${t.ofSeparator} ${stats.workCount} ${t.statWorks}`}
                          </span>
                        )}
                        <button
                          type="button"
                          className="btn-secondary"
                          disabled={loadingMoreWorks}
                          onClick={() => void loadMoreWorks()}
                        >
                          {loadingMoreWorks ? t.loadingShort : t.loadMoreTitles}
                        </button>
                      </div>
                    )}
                  </>
                )}
              </main>
            </>
          )}

          <Suspense
            fallback={
              <div className="container loading-state" role="status">
                {t.loadingShort}
              </div>
            }
          >
            {page === "lists" && (
              <ListsPage
                lang={lang}
                apiBase={API_BASE}
                webReaderUrl={WEB_READER_URL}
                token={token}
                canSignIn={isOidcConfigured()}
                listSlug={listSlug}
                onSelectListSlug={(slug) => navigate("lists", null, null, slug)}
                onSelectWork={(w) => {
                  setSelected(w);
                  setChapterFilter("");
                }}
                onSignIn={() => void startOidcLogin()}
                onLoadedList={setActiveList}
                onClonedToLibrary={() => setLibraryRefreshTick((v) => v + 1)}
              />
            )}

            {page === "library" && (
              <LibraryPage
                lang={lang}
                token={token}
                canSignIn={isOidcConfigured()}
                apiBase={API_BASE}
                webReaderUrl={WEB_READER_URL}
                entries={libraryEntries}
                loading={libraryLoading}
                savingWorkId={librarySavingWorkId}
                selectedWorkId={selected?.workId ?? null}
                myLists={myLists}
                onSelectWork={(w) => {
                  setSelected(w);
                  setChapterFilter("");
                }}
                onQuickIncrement={(entry) => {
                  const cur = entry.progressChapter ?? 0;
                  void handleSaveLibrary(entry.work.workId, {
                    progressChapter: Math.floor(cur) + 1,
                    status: entry.status === "plan_to_read" ? "reading" : entry.status,
                  });
                }}
                onSignIn={() => void startOidcLogin()}
                onBrowseCatalog={() => navigate("community", null)}
                onOpenList={(slug) => navigate("lists", null, null, slug)}
                onBrowseLists={() => navigate("lists", null, null, null)}
                onUpdateList={handleUpdateMyList}
                labels={t}
              />
            )}

            {page === "admin" && (
              <AdminPage
                key={token}
                lang={lang}
                apiBase={API_BASE}
                token={token}
                canSignIn={isOidcConfigured()}
                onSignIn={() => void startOidcLogin()}
                onOpenWork={(workId) => navigate("community", workId)}
              />
            )}

            {page === "download" && (
              <DownloadPage
                lang={lang}
                channel={releaseChannel}
                onChannelChange={setReleaseChannel}
                feed={releaseFeed}
                stableFeed={stableFeed}
                msyncReleases={msyncReleases}
                onNavigateDocs={() => navigate("docs")}
                onNavigateChangelogs={() => navigate("changelogs")}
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

            {page === "plugin-builder" && <PluginBuilderPage lang={lang} apiBase={API_BASE} />}

            {page === "docs" && (
              <DocsPage
                lang={lang}
                initialTopic={docTopic}
                onNavigateDownload={() => navigate("download")}
                onNavigateFaq={() => navigate("faq")}
              />
            )}

            {page === "faq" && <FaqPage lang={lang} />}

            {page === "changelogs" && <ChangelogsPage lang={lang} feed={releaseFeed} />}

            {page === "support" && (
              <SupportPage lang={lang} onNavigateCreators={() => navigate("creators")} />
            )}

            {page === "privacy" && <PrivacyPage lang={lang} />}
          </Suspense>

          {selected && (
            <Suspense fallback={null}>
              <CommunityDetail
                selected={selected}
                onClose={() => {
                  setSelected(null);
                  if (page === "community" && routeWorkId) {
                    navigate("community", null);
                  }
                }}
                onSelectWork={(nextWork) => {
                  setSelected(nextWork);
                  setChapterFilter("");
                  if (page === "community") {
                    navigate("community", nextWork.workId);
                  }
                }}
                fallbackSimilarWorks={fallbackSimilarWorks}
                details={workDetails}
                token={token}
                canSignIn={isOidcConfigured()}
                onSignIn={() => void startOidcLogin()}
                libraryEntry={libraryMap.get(selected.workId) ?? null}
                librarySaving={librarySavingWorkId === selected.workId}
                onSaveLibrary={(payload) => {
                  void handleSaveLibrary(selected.workId, payload);
                }}
                onRemoveLibrary={() => {
                  void handleRemoveLibrary(selected.workId);
                }}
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
                commentSort={commentSort}
                setCommentSort={setCommentSort}
                onVoteComment={(cid) => void handleVoteComment(cid)}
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
            </Suspense>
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
                {t.footerSupport}
              </a>
              <a
                href="/privacy"
                onClick={(e) => {
                  e.preventDefault();
                  navigate("privacy");
                }}
              >
                {t.footerPrivacy}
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
              <GluiAttribution variant="minimal" />
            </div>
          </div>
        </footer>
      </div>
    </GluiProvider>
  );
}
