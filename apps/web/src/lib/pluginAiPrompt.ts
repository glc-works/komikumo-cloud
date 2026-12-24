import type { Lang } from "./i18n.ts";
import { PLUGIN_TEMPLATES, slugifyPluginId, type PluginTemplateKey } from "./pluginTemplates.ts";

export interface SiteInspectionResult {
  baseUrl: string;
  detectedTemplate: PluginTemplateKey;
  confidence: "high" | "medium" | "low";
  siteName: string;
  lang: string;
  mangaUrlDirectory?: string;
  mangaSubString?: string;
  useAjaxChapters?: boolean;
  apiUrl?: string;
  extraHosts: string[];
  botChallenge: boolean;
  httpStatus: number;
  signals: string[];
  source: "server" | "fallback";
  fallbackReason?: "rate_limited" | "timeout" | "upstream_error" | "network_error";
}

export interface AiPluginValidationOk {
  ok: true;
  bundle: Record<string, unknown>;
  jsonText: string;
  pluginId: string;
  name: string;
  lang: string;
  kind: "declarative_html" | "declarative_json";
  allowedHosts: string[];
}

export interface AiPluginValidationErr {
  ok: false;
  error: string;
  fixPrompt: string;
}

export type AiPluginValidationResult = AiPluginValidationOk | AiPluginValidationErr;

const VALID_TEMPLATES = new Set<string>(PLUGIN_TEMPLATES.map((t) => t.key));
const INSPECT_TIMEOUT_MS = 12_000;

export function normalizeUserSiteUrl(
  raw: string,
  lang: Lang = "en",
): {
  baseUrl: string;
  fullUrl: string;
  path: string;
  host: string;
} {
  const isId = lang === "id";
  const trimmed = String(raw || "").trim();
  if (!trimmed) {
    throw new Error(
      isId ? "Masukkan URL situs terlebih dahulu." : "Please enter a website URL first.",
    );
  }
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new Error(
      isId
        ? "URL situs tidak valid (mis. komikcontoh.id)."
        : "Invalid website URL (e.g. example-comics.org).",
    );
  }
  if (parsed.protocol !== "https:") {
    throw new Error(
      isId ? "URL situs harus menggunakan https://" : "Website URL must use https://",
    );
  }
  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (!host.includes(".") || isBlockedPrivateHost(host)) {
    throw new Error(
      isId
        ? "Masukkan domain publik yang valid (mis. komikcontoh.id)"
        : "Enter a valid public domain (e.g. example-comics.org)",
    );
  }
  return {
    baseUrl: `https://${host}`,
    fullUrl: parsed.toString(),
    path: parsed.pathname || "/",
    host,
  };
}

function isBlockedPrivateHost(host: string): boolean {
  const clean = host
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "");
  if (!clean) return true;
  if (
    clean === "localhost" ||
    clean.endsWith(".localhost") ||
    clean.endsWith(".local") ||
    clean.endsWith(".internal") ||
    clean.endsWith(".arpa")
  ) {
    return true;
  }
  // Reject bare IPv4/IPv6 literals in allowedHosts/URLs
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(clean) || clean.includes(":")) {
    return true;
  }
  if (
    !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(clean)
  ) {
    return true;
  }
  return false;
}

function prettifyHost(host: string): string {
  const clean = host.replace(/^www\./, "");
  const stem = clean.split(".")[0] || clean;
  return stem
    .split(/[-_]+/)
    .filter(Boolean)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(" ");
}

function inferPathDirectory(pathname: string): string | undefined {
  const first = pathname.replace(/^\/+/, "").split("/")[0]?.toLowerCase() || "";
  if (
    ["manga", "komik", "series", "comic", "comics", "manhwa", "manhua", "webtoon"].includes(first)
  ) {
    return `/${first}`;
  }
  return undefined;
}

function inferLangFromHost(host: string): string {
  if (host.endsWith(".id") || host.includes("komik") || host.includes("baca")) return "id";
  if (host.endsWith(".jp")) return "ja";
  if (host.endsWith(".kr")) return "ko";
  return "en";
}

export function buildLocalFallbackInspection(
  rawUrl: string,
  lang: Lang = "en",
  fallbackReason?: SiteInspectionResult["fallbackReason"],
): SiteInspectionResult {
  const { baseUrl, path, host } = normalizeUserSiteUrl(rawUrl, lang);
  const dir = inferPathDirectory(path);
  const inferredLang = inferLangFromHost(host);
  return {
    baseUrl,
    detectedTemplate: dir ? "mangathemesia" : "custom",
    confidence: "low",
    siteName: prettifyHost(host),
    lang: inferredLang,
    mangaUrlDirectory: dir || "/manga",
    mangaSubString: (dir || "/manga").replace(/^\/+/, ""),
    extraHosts: [],
    botChallenge: false,
    httpStatus: 0,
    signals: dir ? [`path:${dir}`] : [],
    source: "fallback",
    fallbackReason,
  };
}

export async function inspectSiteForPlugin(
  apiBase: string,
  rawUrl: string,
  lang: Lang = "en",
): Promise<SiteInspectionResult> {
  const { fullUrl } = normalizeUserSiteUrl(rawUrl, lang);
  const cleanApiBase = apiBase.replace(/\/+$/, "");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), INSPECT_TIMEOUT_MS);

  try {
    const res = await fetch(`${cleanApiBase}/v1/plugins/inspect-site`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ url: fullUrl }),
      signal: controller.signal,
    });
    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!res.ok) {
      if (res.status === 400 && data && typeof data.error === "string") {
        throw new Error(data.error);
      }
      const reason: SiteInspectionResult["fallbackReason"] =
        res.status === 429 ? "rate_limited" : "upstream_error";
      return buildLocalFallbackInspection(fullUrl, lang, reason);
    }
    if (!data || typeof data.baseUrl !== "string") {
      return buildLocalFallbackInspection(fullUrl, lang, "upstream_error");
    }
    const rawTemplate = String(data.detectedTemplate || "custom");
    const detectedTemplate: PluginTemplateKey = VALID_TEMPLATES.has(rawTemplate)
      ? (rawTemplate as PluginTemplateKey)
      : "custom";
    const confidence =
      data.confidence === "high" || data.confidence === "medium" || data.confidence === "low"
        ? data.confidence
        : "low";
    return {
      baseUrl: data.baseUrl,
      detectedTemplate,
      confidence,
      siteName:
        typeof data.siteName === "string" && data.siteName.trim()
          ? data.siteName.trim()
          : buildLocalFallbackInspection(fullUrl, lang).siteName,
      lang:
        typeof data.lang === "string" && data.lang.trim() ? data.lang.trim().toLowerCase() : "en",
      mangaUrlDirectory:
        typeof data.mangaUrlDirectory === "string" ? data.mangaUrlDirectory : undefined,
      mangaSubString: typeof data.mangaSubString === "string" ? data.mangaSubString : undefined,
      useAjaxChapters: typeof data.useAjaxChapters === "boolean" ? data.useAjaxChapters : undefined,
      apiUrl: typeof data.apiUrl === "string" ? data.apiUrl : undefined,
      extraHosts: Array.isArray(data.extraHosts)
        ? data.extraHosts.filter((x): x is string => typeof x === "string")
        : [],
      botChallenge: Boolean(data.botChallenge),
      httpStatus: typeof data.httpStatus === "number" ? data.httpStatus : 200,
      signals: Array.isArray(data.signals)
        ? data.signals.filter((x): x is string => typeof x === "string")
        : [],
      source: "server",
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      return buildLocalFallbackInspection(fullUrl, lang, "timeout");
    }
    if (err instanceof Error && err.name === "AbortError") {
      return buildLocalFallbackInspection(fullUrl, lang, "timeout");
    }
    if (err instanceof Error && /https:\/\/|private|local|invalid|required/i.test(err.message)) {
      throw err;
    }
    return buildLocalFallbackInspection(fullUrl, lang, "network_error");
  } finally {
    clearTimeout(timer);
  }
}

export interface BuildAiPromptOptions {
  lang: Lang;
  targetUrl: string;
  siteName?: string;
  sourceLang?: string;
  detectedTemplate?: PluginTemplateKey;
  botChallenge?: boolean;
  htmlSample?: string;
}

export function buildPluginAiPrompt(opts: BuildAiPromptOptions): string {
  const isId = opts.lang === "id";
  const cleanUrl = opts.targetUrl.trim() || "https://example.org";
  const nameHint = opts.siteName?.trim() || "";
  const langHint = opts.sourceLang?.trim() || (isId ? "id" : "en");
  const sample = (opts.htmlSample || "").trim().slice(0, 6000);

  const schemaExample = JSON.stringify(
    {
      $schema:
        "https://raw.githubusercontent.com/glc-works/komikumo-plugin-repo-template/main/schemas/msync-src.schema.json",
      kind: "declarative_html",
      manifest: {
        pluginId: `${langHint}.nama-situs`,
        name: nameHint || "Nama Situs",
        lang: langHint,
        version: "1.0.0",
        abiVersion: 1,
        isNsfw: false,
        allowedHosts: ["example.org", "cdn.example.org"],
        maxRequestsPerMinute: 30,
      },
      baseUrl: cleanUrl.replace(/\/+$/, ""),
      popularUrlTemplate: "{baseUrl}/manga/?order=popular&page={page}",
      latestUrlTemplate: "{baseUrl}/manga/?order=update&page={page}",
      searchUrlTemplate: "{baseUrl}/?s={query}&paged={page}",
      headers: { Referer: "{baseUrl}/" },
      search: {
        item: ".listupd .bsx",
        title: ".tt",
        url: "a[href]",
        cover: "img",
        coverAttr: "data-src",
        nextPage: "a.next",
      },
      chapters: {
        item: "#chapterlist li",
        name: ".chapternum",
        url: "a[href]",
      },
      pages: {
        image: "#readerarea img",
        imageAttr: "data-src",
      },
    },
    null,
    2,
  );

  const lines: string[] = [];
  if (isId) {
    lines.push(
      `Buatkan file plugin Komikumo (.msync-src.json) yang valid untuk situs komik berikut: ${cleanUrl}`,
    );
    if (nameHint) lines.push(`Nama sumber: ${nameHint} | Bahasa: ${langHint}`);
    if (opts.detectedTemplate && opts.detectedTemplate !== "custom") {
      lines.push(`Petunjuk deteksi awal: kemungkinan memakai layout ${opts.detectedTemplate}.`);
    }
    if (opts.botChallenge) {
      lines.push(
        `Catatan: situs memiliki proteksi anti-bot, jadi periksa struktur HTML/API publik atau gunakan informasi HTML di bawah ini.`,
      );
    }
    lines.push("");
    lines.push("Aturan wajib:");
    lines.push(
      "1. Balas HANYA dengan satu blok JSON valid (tanpa penjelasan panjang di luar JSON).",
    );
    lines.push(
      '2. Gunakan kind: "declarative_html" (atau "declarative_json" dengan responseFormat: "heancms" jika situs memakai JSON REST API).',
    );
    lines.push(
      "3. Semua URL wajib https://. Masukkan domain utama dan seluruh host CDN gambar ke manifest.allowedHosts.",
    );
    lines.push(
      '4. Jika situs memakai WordPress Madara dengan AJAX chapter, tambahkan "chaptersMethod": "POST" dan "chaptersSuffix": "ajax/chapters/". Jika memakai ts_reader (MangaThemesia), tambahkan "scriptJsonExtractor": "ts_reader" di dalam pages.',
    );
    lines.push(
      "5. Periksa atribut gambar lazy-load (data-src, data-lazy-src, data-original, atau src) dan isi ke coverAttr & imageAttr.",
    );
  } else {
    lines.push(
      `Create a valid Komikumo portable source plugin (.msync-src.json) for this comic site: ${cleanUrl}`,
    );
    if (nameHint) lines.push(`Source name: ${nameHint} | Language: ${langHint}`);
    if (opts.detectedTemplate && opts.detectedTemplate !== "custom") {
      lines.push(`Initial detection hint: likely uses ${opts.detectedTemplate} layout.`);
    }
    if (opts.botChallenge) {
      lines.push(
        `Note: the site returned an anti-bot challenge, so rely on public structure knowledge or the HTML snippet below.`,
      );
    }
    lines.push("");
    lines.push("Strict requirements:");
    lines.push("1. Reply ONLY with a single valid JSON block (no extra prose outside JSON).");
    lines.push(
      '2. Use kind: "declarative_html" (or "declarative_json" with responseFormat: "heancms" for REST JSON API sites).',
    );
    lines.push(
      "3. All URLs must use https://. Include the primary domain and every image CDN hostname in manifest.allowedHosts.",
    );
    lines.push(
      '4. For WordPress Madara AJAX chapters, include "chaptersMethod": "POST" and "chaptersSuffix": "ajax/chapters/". For MangaThemesia ts_reader pages, include "scriptJsonExtractor": "ts_reader" inside pages.',
    );
    lines.push(
      "5. Check lazy-loaded image attributes (data-src, data-lazy-src, data-original, or src) and set coverAttr & imageAttr accordingly.",
    );
  }

  lines.push("");
  lines.push(isId ? "Skema JSON target:" : "Target JSON schema:");
  lines.push("```json");
  lines.push(schemaExample);
  lines.push("```");

  if (sample) {
    lines.push("");
    lines.push(isId ? "Potongan HTML dari halaman situs:" : "HTML snippet from the target site:");
    lines.push("```html");
    lines.push(sample);
    lines.push("```");
  }

  return lines.join("\n");
}

function extractJsonStringFromAiOutput(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced && fenced[1]) {
    return fenced[1].trim();
  }
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

export function parseAndValidateAiPluginJson(
  rawText: string,
  lang: Lang = "id",
): AiPluginValidationResult {
  const isId = lang === "id";
  const makeErr = (error: string): AiPluginValidationErr => ({
    ok: false,
    error,
    fixPrompt: isId
      ? `JSON plugin sebelumnya memiliki masalah: ${error}. Perbaiki dan balas HANYA dengan satu blok JSON .msync-src.json yang valid.`
      : `The previous plugin JSON has an issue: ${error}. Fix it and reply ONLY with one valid .msync-src.json JSON block.`,
  });

  if (!rawText.trim()) {
    return makeErr(
      isId ? "Tempel JSON hasil AI terlebih dahulu." : "Paste the AI-generated JSON first.",
    );
  }

  const candidate = extractJsonStringFromAiOutput(rawText);
  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate);
  } catch (err) {
    return makeErr(
      isId
        ? `Format JSON tidak valid (${err instanceof Error ? err.message : "parse error"})`
        : `Invalid JSON syntax (${err instanceof Error ? err.message : "parse error"})`,
    );
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return makeErr(isId ? "Akar JSON harus berupa objek {...}." : "Root JSON must be an object.");
  }

  const obj = { ...(parsed as Record<string, unknown>) };
  const kind = obj.kind;
  if (kind !== "declarative_html" && kind !== "declarative_json") {
    return makeErr(
      isId
        ? 'Field "kind" wajib bernilai "declarative_html" atau "declarative_json".'
        : 'Field "kind" must be "declarative_html" or "declarative_json".',
    );
  }

  const manifestRaw = obj.manifest;
  if (!manifestRaw || typeof manifestRaw !== "object" || Array.isArray(manifestRaw)) {
    return makeErr(isId ? 'Objek "manifest" wajib ada.' : 'Field "manifest" object is required.');
  }
  const manifest = { ...(manifestRaw as Record<string, unknown>) };
  const name = typeof manifest.name === "string" ? manifest.name.trim() : "";
  if (!name) {
    return makeErr(isId ? 'Field "manifest.name" wajib diisi.' : '"manifest.name" is required.');
  }
  const sourceLang =
    typeof manifest.lang === "string" && manifest.lang.trim()
      ? manifest.lang.trim().toLowerCase()
      : "en";
  const pluginId =
    typeof manifest.pluginId === "string" && manifest.pluginId.trim()
      ? manifest.pluginId.trim()
      : slugifyPluginId(sourceLang, name);

  const baseUrlRaw = typeof obj.baseUrl === "string" ? obj.baseUrl.trim().replace(/\/+$/, "") : "";
  let baseHost = "";
  try {
    const u = new URL(baseUrlRaw);
    if (u.protocol !== "https:") {
      return makeErr(
        isId
          ? 'Field "baseUrl" wajib menggunakan https://.'
          : '"baseUrl" must start with https://.',
      );
    }
    baseHost = u.hostname.toLowerCase().replace(/\.$/, "");
    if (isBlockedPrivateHost(baseHost)) {
      return makeErr(
        isId
          ? 'Field "baseUrl" harus memakai domain publik yang valid (bukan localhost atau IP privat).'
          : '"baseUrl" must use a valid public domain (not localhost or an IP literal).',
      );
    }
  } catch {
    return makeErr(
      isId
        ? 'Field "baseUrl" harus berupa URL https:// yang valid.'
        : '"baseUrl" must be a valid https:// URL.',
    );
  }

  const hostsSet = new Set<string>([baseHost, baseHost.replace(/^www\./, "")]);
  if (Array.isArray(manifest.allowedHosts)) {
    for (const h of manifest.allowedHosts) {
      if (typeof h === "string" && h.trim()) {
        const cleaned = h
          .trim()
          .toLowerCase()
          .replace(/^https?:\/\//, "")
          .replace(/\/.*$/, "")
          .replace(/\.$/, "");
        if (isBlockedPrivateHost(cleaned)) {
          return makeErr(
            isId
              ? `Host tidak valid di manifest.allowedHosts: "${h.trim()}". Gunakan domain publik saja.`
              : `Invalid host in manifest.allowedHosts: "${h.trim()}". Use public domains only.`,
          );
        }
        hostsSet.add(cleaned);
      }
    }
  }
  const allowedHosts = [...hostsSet];

  const isNonEmptyString = (val: unknown): val is string =>
    typeof val === "string" && val.trim().length > 0;
  const isValidTemplateUrl = (val: unknown): boolean =>
    isNonEmptyString(val) &&
    (val.trim().startsWith("https://") || val.trim().startsWith("{baseUrl}"));

  if (kind === "declarative_html") {
    const search = obj.search as Record<string, unknown> | undefined;
    const chapters = obj.chapters as Record<string, unknown> | undefined;
    const pages = obj.pages as Record<string, unknown> | undefined;
    if (
      !isNonEmptyString(search?.item) ||
      !isNonEmptyString(search?.title) ||
      !isNonEmptyString(search?.url) ||
      !isNonEmptyString(chapters?.item) ||
      !isNonEmptyString(chapters?.name) ||
      !isNonEmptyString(chapters?.url) ||
      !isNonEmptyString(pages?.image)
    ) {
      return makeErr(
        isId
          ? 'Plugin HTML wajib memiliki selector non-kosong untuk "search.{item,title,url}", "chapters.{item,name,url}", dan "pages.image".'
          : 'HTML plugin requires non-empty selectors for "search.{item,title,url}", "chapters.{item,name,url}", and "pages.image".',
      );
    }
    if (
      (obj.popularUrlTemplate !== undefined && !isValidTemplateUrl(obj.popularUrlTemplate)) ||
      (obj.searchUrlTemplate !== undefined && !isValidTemplateUrl(obj.searchUrlTemplate))
    ) {
      return makeErr(
        isId
          ? 'Template URL ("popularUrlTemplate"/"searchUrlTemplate") wajib dimulai dengan https:// atau {baseUrl}.'
          : 'URL templates ("popularUrlTemplate"/"searchUrlTemplate") must start with https:// or {baseUrl}.',
      );
    }
  } else {
    const hasPopular = isNonEmptyString(obj.popularUrlTemplate);
    const hasSearch = isNonEmptyString(obj.searchUrlTemplate);
    if (!hasPopular && !hasSearch) {
      return makeErr(
        isId
          ? 'Plugin JSON API wajib memiliki "popularUrlTemplate" atau "searchUrlTemplate".'
          : 'JSON API plugin requires "popularUrlTemplate" or "searchUrlTemplate".',
      );
    }
    if (
      (hasPopular && !isValidTemplateUrl(obj.popularUrlTemplate)) ||
      (hasSearch && !isValidTemplateUrl(obj.searchUrlTemplate))
    ) {
      return makeErr(
        isId
          ? "Template URL JSON API wajib dimulai dengan https:// atau {baseUrl}."
          : "JSON API URL templates must start with https:// or {baseUrl}.",
      );
    }
  }

  manifest.pluginId = pluginId;
  manifest.name = name;
  manifest.lang = sourceLang;
  manifest.abiVersion = 1;
  manifest.version =
    typeof manifest.version === "string" && manifest.version.trim()
      ? manifest.version.trim()
      : "1.0.0";
  manifest.allowedHosts = allowedHosts;
  if (typeof manifest.maxRequestsPerMinute !== "number") {
    manifest.maxRequestsPerMinute = 30;
  }
  obj.manifest = manifest;
  obj.baseUrl = baseUrlRaw;

  return {
    ok: true,
    bundle: obj,
    jsonText: JSON.stringify(obj, null, 2),
    pluginId,
    name,
    lang: sourceLang,
    kind,
    allowedHosts,
  };
}
