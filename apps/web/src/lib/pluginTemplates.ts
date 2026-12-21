export type PluginTemplateKey =
  | "mangathemesia"
  | "madara"
  | "heancms"
  | "iken"
  | "mangabox"
  | "wpcomics"
  | "liliana"
  | "foolslide"
  | "fmreader"
  | "custom";

export interface PluginTemplateMeta {
  key: PluginTemplateKey;
  label: string;
  kind: "declarative_html" | "declarative_json";
  summaryId: string;
  summaryEn: string;
}

export const PLUGIN_TEMPLATES: readonly PluginTemplateMeta[] = [
  {
    key: "mangathemesia",
    label: "MangaThemesia / MangaStream",
    kind: "declarative_html",
    summaryId: "Paling populer di situs Indonesia & internasional (WP-MangaStream + ts_reader).",
    summaryEn: "Most common WordPress MangaStream / Themesia layout with ts_reader JSON pages.",
  },
  {
    key: "madara",
    label: "Madara (WP-Manga)",
    kind: "declarative_html",
    summaryId: "Tema WordPress Madara dengan dukungan POST /ajax/chapters/.",
    summaryEn: "Classic WordPress Madara theme with optional POST /ajax/chapters/ endpoint.",
  },
  {
    key: "heancms",
    label: "HeanCMS (JSON API)",
    kind: "declarative_json",
    summaryId: "Situs modern berbasis REST JSON API (HeanCMS).",
    summaryEn: "Modern REST JSON API format (HeanCMS).",
  },
  {
    key: "iken",
    label: "Iken (JSON API)",
    kind: "declarative_json",
    summaryId: "Keluarga API Iken yang kompatibel dengan format HeanCMS.",
    summaryEn: "Iken API family compatible with HeanCMS JSON structure.",
  },
  {
    key: "mangabox",
    label: "MangaBox",
    kind: "declarative_html",
    summaryId: "Layout HTML MangaBox dengan header Referer otomatis.",
    summaryEn: "MangaBox HTML layout with automatic Referer header.",
  },
  {
    key: "wpcomics",
    label: "WPComics",
    kind: "declarative_html",
    summaryId: "Layout WPComics dengan atribut lazy-load data-original.",
    summaryEn: "WPComics layout using data-original lazy-loaded images.",
  },
  {
    key: "liliana",
    label: "Liliana",
    kind: "declarative_html",
    summaryId: "Layout HTML Liliana dengan halaman daftar & chapter standar.",
    summaryEn: "Liliana HTML catalog and chapter list layout.",
  },
  {
    key: "foolslide",
    label: "FoolSlide",
    kind: "declarative_html",
    summaryId: "Layout reader HTML klasik FoolSlide (/directory & /latest).",
    summaryEn: "Classic FoolSlide HTML reader layout (/directory and /latest).",
  },
  {
    key: "fmreader",
    label: "FMReader",
    kind: "declarative_html",
    summaryId: "Layout FMReader (manga-list.html).",
    summaryEn: "FMReader layout (manga-list.html).",
  },
  {
    key: "custom",
    label: "Custom CSS Selectors",
    kind: "declarative_html",
    summaryId: "Atur URL template & CSS selector secara manual untuk situs khusus.",
    summaryEn: "Manually customize URL templates & CSS selectors for any static HTML site.",
  },
];

export interface CustomSelectorConfig {
  popularUrlTemplate: string;
  latestUrlTemplate: string;
  searchUrlTemplate: string;
  searchItem: string;
  searchTitle: string;
  searchUrl: string;
  searchCover: string;
  searchCoverAttr: string;
  searchNextPage: string;
  chapterItem: string;
  chapterName: string;
  chapterUrl: string;
  pageImage: string;
  pageImageAttr: string;
}

export type PluginAuthType = "none" | "webview_cookie" | "bearer_token" | "basic_auth";

export interface PluginAuthConfig {
  type: PluginAuthType;
  loginUrl?: string;
  headerName?: string;
}

export interface PluginBuilderInput {
  template: PluginTemplateKey;
  name: string;
  baseUrl: string;
  lang: string;
  version: string;
  pluginId?: string;
  isNsfw: boolean;
  extraHosts: string[];
  mangaUrlDirectory?: string;
  mangaSubString?: string;
  useAjaxChapters?: boolean;
  apiUrl?: string;
  custom?: CustomSelectorConfig;
  auth?: PluginAuthConfig;
}

const SCHEMA_URL =
  "https://raw.githubusercontent.com/glc-works/komikumo-plugin-repo-template/main/schemas/msync-src.schema.json";

export function extractRootHost(rawUrl: string): string {
  const parsed = new URL(String(rawUrl || "").trim());
  if (parsed.protocol !== "https:") {
    throw new Error(`Base URL must start with https:// (got ${parsed.protocol})`);
  }
  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  const parts = host.split(".");
  if (parts.length > 2 && parts[0] === "www") {
    return parts.slice(1).join(".");
  }
  return host;
}

export function slugifyPluginId(lang: string, name: string): string {
  const cleanLang =
    String(lang || "all")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "") || "all";
  const slug = String(name || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const raw = `${cleanLang}.${slug || "source"}`;
  return raw.slice(0, 64).replace(/[.-]+$/, "");
}

function buildAllowedHosts(baseUrl: string, extraHosts: string[] = []): string[] {
  const host = extractRootHost(baseUrl);
  const fullHost = new URL(baseUrl).hostname.toLowerCase().replace(/\.$/, "");
  const set = new Set<string>([host, fullHost]);
  for (const h of extraHosts) {
    const clean = String(h || "")
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/\/.*$/, "")
      .replace(/\.$/, "");
    if (clean) set.add(clean);
  }
  return [...set];
}

function buildOptionalAuthBlock(
  auth: PluginAuthConfig | undefined,
  cleanBase: string,
): Record<string, unknown> | undefined {
  if (!auth || auth.type === "none") return undefined;
  const out: Record<string, unknown> = { type: auth.type };
  const rawLogin = String(auth.loginUrl || "").trim();
  if (rawLogin) {
    const parsed = new URL(rawLogin);
    if (parsed.protocol !== "https:") {
      throw new Error("Login URL must start with https://");
    }
    out.loginUrl = parsed.toString();
  } else if (auth.type === "webview_cookie") {
    out.loginUrl = `${cleanBase}/login`;
  }
  const rawHeader = String(auth.headerName || "").trim();
  if (auth.type === "bearer_token" && rawHeader) {
    out.headerName = rawHeader;
  }
  return out;
}

export function buildPluginBundle(input: PluginBuilderInput): Record<string, unknown> {
  const cleanName = String(input.name || "").trim();
  if (!cleanName) {
    throw new Error("Site name is required");
  }
  const cleanBase = String(input.baseUrl || "")
    .trim()
    .replace(/\/+$/, "");
  if (!cleanBase) {
    throw new Error("Base URL is required");
  }
  extractRootHost(cleanBase);

  const lang =
    String(input.lang || "en")
      .trim()
      .toLowerCase() || "en";
  const version = String(input.version || "1.0.0").trim() || "1.0.0";
  const pluginId = (input.pluginId || "").trim() || slugifyPluginId(lang, cleanName);
  const authBlock = buildOptionalAuthBlock(input.auth, cleanBase);
  const authExtraHosts: string[] = [];
  if (typeof authBlock?.loginUrl === "string") {
    authExtraHosts.push(new URL(authBlock.loginUrl).hostname.toLowerCase());
  }

  const baseManifest = (extra: string[] = []) => ({
    pluginId,
    name: cleanName,
    lang,
    version,
    abiVersion: 1,
    isNsfw: Boolean(input.isNsfw),
    allowedHosts: buildAllowedHosts(cleanBase, [...input.extraHosts, ...authExtraHosts, ...extra]),
    maxRequestsPerMinute: 30,
    ...(authBlock ? { auth: authBlock } : {}),
  });

  switch (input.template) {
    case "mangathemesia": {
      const dir = "/" + String(input.mangaUrlDirectory || "/manga").replace(/^\/+|\/+$/g, "");
      return {
        $schema: SCHEMA_URL,
        kind: "declarative_html",
        manifest: baseManifest(),
        baseUrl: cleanBase,
        popularUrlTemplate: `${cleanBase}${dir}/?order=popular&page={page}`,
        latestUrlTemplate: `${cleanBase}${dir}/?order=update&page={page}`,
        searchUrlTemplate: `${cleanBase}/?s={query}&paged={page}`,
        headers: { Referer: `${cleanBase}/` },
        search: {
          item: ".bs .bsx, .utao .uta, .listupd .bsx",
          title: ".tt, .luf h4, a[title]",
          url: "a[href]",
          cover: "img",
          coverAttr: "data-src",
          nextPage: "a.r, a.next.page-numbers, .hpage a.r",
        },
        chapters: {
          item: "#chapterlist li, .eplister li",
          name: ".chapternum, .eph-num a, a",
          url: "a[href]",
        },
        pages: {
          image: "#readerarea img",
          imageAttr: "data-src",
          scriptJsonExtractor: "ts_reader",
        },
      };
    }

    case "madara": {
      const sub = String(input.mangaSubString || "manga").replace(/^\/+|\/+$/g, "");
      const bundle: Record<string, unknown> = {
        $schema: SCHEMA_URL,
        kind: "declarative_html",
        manifest: baseManifest(),
        baseUrl: cleanBase,
        popularUrlTemplate: `${cleanBase}/${sub}/page/{page}/?m_orderby=views`,
        latestUrlTemplate: `${cleanBase}/${sub}/page/{page}/?m_orderby=latest`,
        searchUrlTemplate: `${cleanBase}/page/{page}/?s={query}&post_type=wp-manga`,
        headers: { Referer: `${cleanBase}/` },
        search: {
          item: ".page-item-detail, .c-tabs-item__content",
          title: ".post-title a, .post-title h3 a, .post-title h4 a",
          url: ".post-title a, .post-title h3 a, .post-title h4 a",
          cover: "img",
          coverAttr: "data-src",
          nextPage: "a.nextpostslink, .nav-previous a",
        },
        chapters: {
          item: "li.wp-manga-chapter",
          name: "a",
          url: "a",
        },
        pages: {
          image: ".reading-content img, .page-break img",
          imageAttr: "data-src",
        },
      };
      if (input.useAjaxChapters !== false) {
        bundle.chaptersMethod = "POST";
        bundle.chaptersSuffix = "ajax/chapters/";
      }
      return bundle;
    }

    case "heancms":
    case "iken": {
      const cleanApi = String(
        input.apiUrl?.trim() || `https://api.${extractRootHost(cleanBase)}`,
      ).replace(/\/+$/, "");
      const apiHost = extractRootHost(cleanApi);
      return {
        $schema: SCHEMA_URL,
        kind: "declarative_json",
        manifest: baseManifest([apiHost]),
        baseUrl: cleanBase,
        responseFormat: "heancms",
        popularUrlTemplate: `${cleanApi}/query?page={page}&perPage=20&orderBy=total_views&series_type=Comic`,
        latestUrlTemplate: `${cleanApi}/query?page={page}&perPage=20&orderBy=latest&series_type=Comic`,
        searchUrlTemplate: `${cleanApi}/query?query_string={query}&page={page}&perPage=20&orderBy=total_views&series_type=Comic`,
        chaptersUrlTemplate: `${cleanApi}/series/{mangaId}`,
        pagesUrlTemplate: `${cleanApi}/chapter/{chapterId}`,
        headers: { Referer: `${cleanBase}/`, Origin: cleanBase },
      };
    }

    case "mangabox":
      return {
        $schema: SCHEMA_URL,
        kind: "declarative_html",
        manifest: baseManifest(),
        baseUrl: cleanBase,
        popularUrlTemplate: `${cleanBase}/genre-all/{page}?type=topview`,
        latestUrlTemplate: `${cleanBase}/genre-all/{page}?type=latest`,
        searchUrlTemplate: `${cleanBase}/search/story/{query}?page={page}`,
        headers: { Referer: `${cleanBase}/` },
        search: {
          item: ".panel-search-story .search-story-item, .list-truyen-item-wrap, .content-genres-item",
          title: "h3 a, .story-name, a.genres-item-name",
          url: "h3 a, a.item-img, a.genres-item-img",
          cover: "img",
          coverAttr: "src",
          nextPage: "a.page-blue.page-last, a.page_select + a",
        },
        chapters: {
          item: ".row-content-chapter li, .chapter-list .row",
          name: "a",
          url: "a",
        },
        pages: {
          image: ".container-chapter-reader img, #vungdoc img",
          imageAttr: "src",
        },
      };

    case "wpcomics":
      return {
        $schema: SCHEMA_URL,
        kind: "declarative_html",
        manifest: baseManifest(),
        baseUrl: cleanBase,
        popularUrlTemplate: `${cleanBase}/hot?page={page}`,
        latestUrlTemplate: `${cleanBase}/?page={page}`,
        searchUrlTemplate: `${cleanBase}/find-story?keyword={query}&page={page}`,
        headers: { Referer: `${cleanBase}/` },
        search: {
          item: "div.items div.item, .list-comic .item",
          title: "h3 a, .jtip",
          url: "h3 a, a.jtip",
          cover: "img",
          coverAttr: "data-original",
          nextPage: "a.next-page, li.active + li a",
        },
        chapters: {
          item: "div.list-chapter li.row, #nt_listchapter li.row",
          name: "a",
          url: "a",
        },
        pages: {
          image: "div.reading-detail img, .page-chapter img",
          imageAttr: "data-original",
        },
      };

    case "liliana":
      return {
        $schema: SCHEMA_URL,
        kind: "declarative_html",
        manifest: baseManifest(),
        baseUrl: cleanBase,
        popularUrlTemplate: `${cleanBase}/manga-list?sort=views&page={page}`,
        latestUrlTemplate: `${cleanBase}/manga-list?sort=latest-updated&page={page}`,
        searchUrlTemplate: `${cleanBase}/search?keyword={query}&page={page}`,
        headers: { Referer: `${cleanBase}/` },
        search: {
          item: ".item-summary, .manga-item, .list-manga-bycate .item",
          title: "h3 a, .manga-title a",
          url: "h3 a, .manga-title a",
          cover: "img",
          coverAttr: "data-src",
          nextPage: "a[rel=next], .pagination a.next",
        },
        chapters: {
          item: "ul.list-chapters li, .chapter-list li",
          name: "a",
          url: "a",
        },
        pages: {
          image: ".chapter-content img, .reading-box img",
          imageAttr: "data-src",
        },
      };

    case "foolslide":
      return {
        $schema: SCHEMA_URL,
        kind: "declarative_html",
        manifest: baseManifest(),
        baseUrl: cleanBase,
        popularUrlTemplate: `${cleanBase}/directory/{page}/`,
        latestUrlTemplate: `${cleanBase}/latest/{page}/`,
        searchUrlTemplate: `${cleanBase}/search/?search={query}`,
        headers: { Referer: `${cleanBase}/` },
        search: {
          item: "div.group, div.list div.group",
          title: "div.title a",
          url: "div.title a",
          cover: "img.preview",
          coverAttr: "src",
          nextPage: "div.next a",
        },
        chapters: {
          item: "div.list div.element",
          name: "div.title a",
          url: "div.title a",
        },
        pages: {
          image: "#page img.open, .inner img",
          imageAttr: "src",
        },
      };

    case "fmreader":
      return {
        $schema: SCHEMA_URL,
        kind: "declarative_html",
        manifest: baseManifest(),
        baseUrl: cleanBase,
        popularUrlTemplate: `${cleanBase}/manga-list.html?listType=pagination&page={page}&sort=views&sort_type=DESC`,
        latestUrlTemplate: `${cleanBase}/manga-list.html?listType=pagination&page={page}&sort=last_update&sort_type=DESC`,
        searchUrlTemplate: `${cleanBase}/manga-list.html?name={query}&page={page}`,
        headers: { Referer: `${cleanBase}/` },
        search: {
          item: ".thumb-item-flow, .media",
          title: ".series-title a, h3 a",
          url: ".series-title a, h3 a",
          cover: "img",
          coverAttr: "data-src",
          nextPage: "a.page-link[rel=next], li.active + li a",
        },
        chapters: {
          item: "ul.list-chapters a, .list-chapters li",
          name: ".chapter-name, a",
          url: "a",
        },
        pages: {
          image: "img.chapter-img, .chapter-content img",
          imageAttr: "data-src",
        },
      };

    case "custom": {
      const c = input.custom;
      return {
        $schema: SCHEMA_URL,
        kind: "declarative_html",
        manifest: baseManifest(),
        baseUrl: cleanBase,
        popularUrlTemplate: (c?.popularUrlTemplate || `${cleanBase}/popular?page={page}`).replace(
          /\{baseUrl\}/g,
          cleanBase,
        ),
        latestUrlTemplate: (c?.latestUrlTemplate || `${cleanBase}/latest?page={page}`).replace(
          /\{baseUrl\}/g,
          cleanBase,
        ),
        searchUrlTemplate: (
          c?.searchUrlTemplate || `${cleanBase}/search?q={query}&page={page}`
        ).replace(/\{baseUrl\}/g, cleanBase),
        headers: { Referer: `${cleanBase}/` },
        search: {
          item: c?.searchItem || ".manga-card",
          title: c?.searchTitle || ".title",
          url: c?.searchUrl || "a[href]",
          cover: c?.searchCover || "img",
          coverAttr: c?.searchCoverAttr || "src",
          nextPage: c?.searchNextPage || "a.next",
        },
        chapters: {
          item: c?.chapterItem || ".chapter-list li",
          name: c?.chapterName || "a",
          url: c?.chapterUrl || "a[href]",
        },
        pages: {
          image: c?.pageImage || ".reader img",
          imageAttr: c?.pageImageAttr || "src",
        },
      };
    }
  }
}

export function buildRepoCliCommand(input: PluginBuilderInput): string {
  if (input.template === "custom") {
    const id = (input.pluginId || "").trim() || slugifyPluginId(input.lang, input.name || "source");
    return `# Save downloaded ${id}.msync-src.json into plugins/ then run:\nnpm run build:repo`;
  }
  const args = [
    `--template=${input.template}`,
    `--name="${String(input.name || "My Source").replace(/"/g, '\\"')}"`,
    `--base-url="${String(input.baseUrl || "https://example.org")
      .trim()
      .replace(/\/+$/, "")}"`,
    `--lang=${String(input.lang || "en")
      .trim()
      .toLowerCase()}`,
  ];
  if (input.isNsfw) args.push("--nsfw");
  if (input.extraHosts.length > 0) {
    args.push(`--extra-hosts=${input.extraHosts.join(",")}`);
  }
  if (
    input.template === "mangathemesia" &&
    input.mangaUrlDirectory &&
    input.mangaUrlDirectory !== "/manga"
  ) {
    args.push(`--manga-dir=${input.mangaUrlDirectory}`);
  }
  if ((input.template === "heancms" || input.template === "iken") && input.apiUrl?.trim()) {
    args.push(`--api-url=${input.apiUrl.trim()}`);
  }
  return `npm run add:plugin -- ${args.join(" ")}`;
}
