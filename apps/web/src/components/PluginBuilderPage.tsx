import { useMemo, useState } from "react";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import type { Lang } from "../lib/i18n";
import {
  buildPluginBundle,
  buildRepoCliCommand,
  PLUGIN_TEMPLATES,
  slugifyPluginId,
  type CustomSelectorConfig,
  type PluginAuthType,
  type PluginTemplateKey,
} from "../lib/pluginTemplates";
import {
  buildPluginAiPrompt,
  inspectSiteForPlugin,
  parseAndValidateAiPluginJson,
  type SiteInspectionResult,
} from "../lib/pluginAiPrompt";
import {
  buildMsyncAddRepoUrl,
  inspectRepoOrBundleJson,
  type InspectedRepo,
} from "../lib/repoInspector";
import { WEB_READER_URL } from "../lib/releases";
import kumoReadingMascot from "../assets/brand/kumo-reading.svg";
import { UiSelect } from "./UiSelect";

interface Props {
  lang: Lang;
  apiBase?: string;
}

const DEFAULT_CUSTOM: CustomSelectorConfig = {
  popularUrlTemplate: "{baseUrl}/popular?page={page}",
  latestUrlTemplate: "{baseUrl}/latest?page={page}",
  searchUrlTemplate: "{baseUrl}/search?q={query}&page={page}",
  searchItem: ".manga-card",
  searchTitle: ".title",
  searchUrl: "a[href]",
  searchCover: "img",
  searchCoverAttr: "data-src",
  searchNextPage: "a.next",
  chapterItem: ".chapter-list li",
  chapterName: "a",
  chapterUrl: "a[href]",
  pageImage: ".reader img",
  pageImageAttr: "data-src",
};

const TEMPLATE_REPO_SAMPLE_URL =
  "https://raw.githubusercontent.com/glc-works/komikumo-plugin-repo-template/main/dist/index.json";

const DEFAULT_API_BASE =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, "") ||
  "https://api.komikumo.com";

function IconDownload() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3v12" />
      <path d="m7 10 5 5 5-5" />
      <path d="M4 19h16" />
    </svg>
  );
}

function IconCopy() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="9" y="9" width="13" height="13" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  );
}

function IconSpark() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3l1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2z" />
    </svg>
  );
}

function IconCheck() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

function downloadJsonFile(pluginId: string, jsonText: string) {
  const blob = new Blob([`${jsonText}\n`], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${pluginId}.msync-src.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function PluginBuilderPage({ lang, apiBase = DEFAULT_API_BASE }: Props) {
  const isId = lang === "id";
  const [activeTab, setActiveTab] = useState<"create" | "explorer">("create");

  // Smart URL auto-detect state
  const [siteUrlInput, setSiteUrlInput] = useState("");
  const [detectLoading, setDetectLoading] = useState(false);
  const [detectError, setDetectError] = useState<string | null>(null);
  const [detection, setDetection] = useState<SiteInspectionResult | null>(null);

  // Builder state (auto-filled by detector, optionally refined manually)
  const [template, setTemplate] = useState<PluginTemplateKey>("mangathemesia");
  const [name, setName] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [sourceLang, setSourceLang] = useState(isId ? "id" : "en");
  const [version, setVersion] = useState("1.0.0");
  const [customPluginId, setCustomPluginId] = useState("");
  const [isNsfw, setIsNsfw] = useState(false);
  const [extraHostsRaw, setExtraHostsRaw] = useState("");
  const [mangaUrlDirectory, setMangaUrlDirectory] = useState("/manga");
  const [mangaSubString, setMangaSubString] = useState("manga");
  const [useAjaxChapters, setUseAjaxChapters] = useState(true);
  const [apiUrl, setApiUrl] = useState("");
  const [authType, setAuthType] = useState<PluginAuthType>("none");
  const [authLoginUrl, setAuthLoginUrl] = useState("");
  const [authHeaderName, setAuthHeaderName] = useState("");
  const [custom, setCustom] = useState<CustomSelectorConfig>(DEFAULT_CUSTOM);

  // AI Prompt Assistant state
  const [htmlSample, setHtmlSample] = useState("");
  const [aiJsonInput, setAiJsonInput] = useState("");
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [copiedFixPrompt, setCopiedFixPrompt] = useState(false);
  const [copiedAiJson, setCopiedAiJson] = useState(false);

  const [copiedJson, setCopiedJson] = useState(false);
  const [copiedCli, setCopiedCli] = useState(false);

  // Client-side Repo Explorer / Audit state
  const [repoUrlInput, setRepoUrlInput] = useState("");
  const [inspectLoading, setInspectLoading] = useState(false);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [inspected, setInspected] = useState<InspectedRepo | null>(null);
  const [explorerQuery, setExplorerQuery] = useState("");
  const [explorerLang, setExplorerLang] = useState("all");
  const [copiedRepoUrl, setCopiedRepoUrl] = useState(false);

  const extraHosts = useMemo(
    () =>
      extraHostsRaw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    [extraHostsRaw],
  );

  const hasConfiguredSite = Boolean(baseUrl.trim() && name.trim());

  const builderInput = useMemo(
    () => ({
      template,
      name: name.trim() || "Komik Sumber",
      baseUrl: baseUrl.trim() || "https://example.org",
      lang: sourceLang,
      version,
      pluginId: customPluginId.trim() || undefined,
      isNsfw,
      extraHosts,
      mangaUrlDirectory,
      mangaSubString,
      useAjaxChapters,
      apiUrl,
      custom,
      auth:
        authType !== "none"
          ? {
              type: authType,
              loginUrl: authLoginUrl.trim() || undefined,
              headerName: authHeaderName.trim() || undefined,
            }
          : undefined,
    }),
    [
      template,
      name,
      baseUrl,
      sourceLang,
      version,
      customPluginId,
      isNsfw,
      extraHosts,
      mangaUrlDirectory,
      mangaSubString,
      useAjaxChapters,
      apiUrl,
      custom,
      authType,
      authLoginUrl,
      authHeaderName,
    ],
  );

  const built = useMemo(() => {
    if (!hasConfiguredSite) {
      return {
        ok: false as const,
        empty: true as const,
        error: "",
        jsonText: "",
        pluginId: "",
      };
    }
    try {
      const bundle = buildPluginBundle(builderInput);
      return {
        ok: true as const,
        empty: false as const,
        jsonText: JSON.stringify(bundle, null, 2),
        pluginId:
          (bundle.manifest as { pluginId?: string } | undefined)?.pluginId ||
          slugifyPluginId(sourceLang, name),
      };
    } catch (err) {
      return {
        ok: false as const,
        empty: false as const,
        error:
          err instanceof Error
            ? err.message
            : isId
              ? "Konfigurasi plugin tidak valid"
              : "Invalid plugin configuration",
        jsonText: "",
        pluginId: slugifyPluginId(sourceLang, name),
      };
    }
  }, [hasConfiguredSite, builderInput, sourceLang, name, isId]);

  const cliCommand = useMemo(() => buildRepoCliCommand(builderInput), [builderInput]);
  const selectedMeta = PLUGIN_TEMPLATES.find((t) => t.key === template) || PLUGIN_TEMPLATES[0];

  const aiPromptText = useMemo(
    () =>
      buildPluginAiPrompt({
        lang,
        targetUrl: siteUrlInput.trim() || baseUrl.trim(),
        siteName: name.trim() || detection?.siteName,
        sourceLang: sourceLang.trim() || detection?.lang,
        detectedTemplate: detection?.detectedTemplate,
        botChallenge: detection?.botChallenge,
        htmlSample,
      }),
    [lang, siteUrlInput, baseUrl, name, sourceLang, detection, htmlSample],
  );

  const aiValidation = useMemo(() => {
    if (!aiJsonInput.trim()) return null;
    return parseAndValidateAiPluginJson(aiJsonInput, lang);
  }, [aiJsonInput, lang]);

  const explorerLanguages = useMemo(() => {
    if (!inspected) return [];
    return Array.from(new Set(inspected.plugins.map((p) => p.lang))).sort();
  }, [inspected]);

  const filteredExploredPlugins = useMemo(() => {
    if (!inspected) return [];
    const q = explorerQuery.trim().toLowerCase();
    return inspected.plugins.filter((p) => {
      if (explorerLang !== "all" && p.lang !== explorerLang) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.pluginId.toLowerCase().includes(q) ||
        p.allowedHosts.some((h) => h.toLowerCase().includes(q))
      );
    });
  }, [inspected, explorerQuery, explorerLang]);

  async function handleAutoDetect(e?: React.FormEvent) {
    if (e) e.preventDefault();
    const raw = siteUrlInput.trim();
    if (!raw) return;
    setDetectError(null);
    setDetectLoading(true);
    try {
      const result = await inspectSiteForPlugin(apiBase, raw, lang);
      setDetection(result);
      setBaseUrl(result.baseUrl);
      setName(result.siteName);
      setSourceLang(result.lang);
      setTemplate(result.detectedTemplate);
      if (result.mangaUrlDirectory) setMangaUrlDirectory(result.mangaUrlDirectory);
      if (result.mangaSubString) setMangaSubString(result.mangaSubString);
      if (typeof result.useAjaxChapters === "boolean") setUseAjaxChapters(result.useAjaxChapters);
      if (result.apiUrl) setApiUrl(result.apiUrl);
      setExtraHostsRaw(result.extraHosts.join(", "));
      setCustomPluginId("");
    } catch (err) {
      setDetection(null);
      setDetectError(
        err instanceof Error
          ? err.message
          : isId
            ? "Masukkan link situs https:// yang valid."
            : "Enter a valid https:// website URL.",
      );
    } finally {
      setDetectLoading(false);
    }
  }

  async function copyText(text: string, onDone: (v: boolean) => void) {
    try {
      await navigator.clipboard.writeText(text);
      setDetectError(null);
      onDone(true);
      window.setTimeout(() => onDone(false), 2000);
    } catch {
      setDetectError(
        isId
          ? "Browser memblokir akses clipboard. Salin teks secara manual dari pratinjau."
          : "Clipboard access was blocked by the browser. Copy the text manually from the preview.",
      );
    }
  }

  async function handleInspectRepoUrl(targetUrl?: string) {
    const cleanUrl = (targetUrl ?? repoUrlInput).trim();
    if (!cleanUrl) return;
    setInspectError(null);
    setInspectLoading(true);
    try {
      const parsed = new URL(cleanUrl);
      if (parsed.protocol !== "https:") {
        throw new Error(
          isId ? "URL repo harus menggunakan https://" : "Repository URL must use https://",
        );
      }
      const res = await fetch(cleanUrl, { headers: { Accept: "application/json" } });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const json: unknown = await res.json();
      const result = inspectRepoOrBundleJson(json, cleanUrl);
      setInspected(result);
      setExplorerQuery("");
      setExplorerLang("all");
    } catch (err) {
      setInspected(null);
      setInspectError(
        err instanceof Error
          ? err.message
          : isId
            ? "Gagal membaca index.json (cek CORS atau format JSON)."
            : "Failed to inspect index.json (check CORS or JSON format).",
      );
    } finally {
      setInspectLoading(false);
    }
  }

  async function handleInspectLocalFile(file: File) {
    setInspectError(null);
    try {
      const text = await file.text();
      const json: unknown = JSON.parse(text);
      const result = inspectRepoOrBundleJson(json);
      setInspected(result);
      setExplorerQuery("");
      setExplorerLang("all");
    } catch (err) {
      setInspected(null);
      setInspectError(
        err instanceof Error
          ? err.message
          : isId
            ? "File JSON plugin tidak valid."
            : "Invalid plugin JSON file.",
      );
    }
  }

  const autoMatchedCleanly = Boolean(
    detection &&
    !detection.botChallenge &&
    detection.detectedTemplate !== "custom" &&
    detection.confidence !== "low",
  );

  return (
    <div className="page-stack">
      <section className="panel pb-hero-panel">
        <div className="pb-header">
          <div className="pb-header-copy">
            <h1>{isId ? "Buat & Pasang Plugin Sumber" : "Create & Inspect Source Plugins"}</h1>
            <p className="muted">
              {isId
                ? "Cukup tempel link situs komik — Komikumo akan mendeteksi strukturnya otomatis. Kalau situsnya pakai layout khusus, salin prompt AI untuk bantu membuatkan pluginnya dalam satu menit."
                : "Just paste a comic site link — Komikumo detects its structure automatically. If a site uses a custom layout, copy the AI prompt to generate a valid plugin in a minute."}
            </p>
          </div>
          <img
            src={kumoReadingMascot}
            alt=""
            className="pb-kumo-mascot"
            width={88}
            height={88}
            aria-hidden="true"
          />
        </div>

        <Tabs
          value={activeTab}
          onValueChange={(next) => {
            if (next === "create" || next === "explorer") setActiveTab(next);
          }}
        >
          <TabsList className="tabs pb-tabs">
            <TabsTab value="create" className={(s) => (s.selected ? "tab active" : "tab")}>
              {isId ? "Buat dari Link & AI" : "Create from Link & AI"}
            </TabsTab>
            <TabsTab value="explorer" className={(s) => (s.selected ? "tab active" : "tab")}>
              {isId ? "Cek & Pasang Repo" : "Inspect & Add Repo"}
            </TabsTab>
          </TabsList>

          <TabsPanel value="create">
            <div className="pb-flow">
              {/* Primary Magic URL Bar */}
              <form className="pb-detect-box" onSubmit={(e) => void handleAutoDetect(e)}>
                <label className="pb-detect-label" htmlFor="plugin-site-url-input">
                  {isId ? "Tempel link situs komik" : "Paste a comic site link"}
                </label>
                <div className="pb-detect-row">
                  <input
                    id="plugin-site-url-input"
                    type="text"
                    inputMode="url"
                    value={siteUrlInput}
                    onChange={(e) => setSiteUrlInput(e.target.value)}
                    placeholder={
                      isId
                        ? "Contoh: https://komikcontoh.id atau tempel link salah satu komiknya"
                        : "e.g. https://comicsite.org or paste any series page link"
                    }
                    autoComplete="off"
                  />
                  <button type="submit" className="btn-primary" disabled={detectLoading}>
                    {detectLoading
                      ? isId
                        ? "Mendeteksi…"
                        : "Detecting…"
                      : isId
                        ? "Deteksi Otomatis"
                        : "Auto-Detect"}
                  </button>
                </div>
                <p className="pb-detect-hint">
                  {isId
                    ? "Tidak perlu tahu jenis CMS atau pilih template. URL tidak disimpan di server."
                    : "No need to know the CMS or pick a template. URLs are never stored on our servers."}
                </p>
                {detectError && (
                  <p className="pb-inline-error" role="alert">
                    {detectError}
                  </p>
                )}
              </form>

              {/* Detection Outcome Card */}
              {detection && (
                <div
                  className={
                    autoMatchedCleanly
                      ? "pb-result-card is-ready"
                      : "pb-result-card is-ai-suggested"
                  }
                >
                  <div className="pb-result-head">
                    <div>
                      <h2 className="pb-result-title">
                        {autoMatchedCleanly
                          ? isId
                            ? `Siap dipakai: ${name} (${selectedMeta.label})`
                            : `Ready to use: ${name} (${selectedMeta.label})`
                          : detection.botChallenge
                            ? isId
                              ? `${name} memakai proteksi anti-bot`
                              : `${name} returned an anti-bot challenge`
                            : detection.source === "fallback"
                              ? detection.fallbackReason === "rate_limited"
                                ? isId
                                  ? "Deteksi otomatis sedang dibatasi sementara (terlalu banyak permintaan)"
                                  : "Auto-detect is temporarily rate-limited"
                                : detection.fallbackReason === "timeout"
                                  ? isId
                                    ? `Waktu deteksi untuk ${name} habis`
                                    : `Site inspection timed out for ${name}`
                                  : isId
                                    ? `Tidak bisa memeriksa ${name} langsung dari server`
                                    : `Couldn't inspect ${name} from the server`
                              : isId
                                ? `Layout ${name} belum dikenali otomatis`
                                : `Couldn't auto-match ${name}'s layout`}
                      </h2>
                      <p className="muted" style={{ margin: "4px 0 0" }}>
                        {autoMatchedCleanly
                          ? isId
                            ? `Terdeteksi otomatis (${baseUrl}, bahasa ${sourceLang.toUpperCase()}${
                                detection.extraHosts.length
                                  ? `, ${detection.extraHosts.length} CDN gambar`
                                  : ""
                              }). Langsung unduh lalu impor ke Komikumo.`
                            : `Auto-detected (${baseUrl}, lang ${sourceLang.toUpperCase()}${
                                detection.extraHosts.length
                                  ? `, ${detection.extraHosts.length} image CDN(s)`
                                  : ""
                              }). Download and import right into Komikumo.`
                          : detection.source === "fallback" &&
                              detection.fallbackReason === "rate_limited"
                            ? isId
                              ? "Tunggu sebentar lalu coba lagi, atau langsung gunakan Prompt AI / Mode Manual di bawah."
                              : "Wait a moment and retry, or use the AI Prompt / Manual Mode below right away."
                            : isId
                              ? "Pakai tombol Salin Prompt AI di bawah agar ChatGPT, Claude, atau Gemini membuatkan pluginnya untukmu, lalu tempel hasilnya di sini."
                              : "Use Copy AI Prompt below so ChatGPT, Claude, or Gemini can build the plugin for you, then paste its JSON right back here."}
                      </p>
                    </div>

                    {autoMatchedCleanly && built.ok && (
                      <div className="pb-actions">
                        <button
                          type="button"
                          className="btn-primary btn-sm"
                          onClick={() => downloadJsonFile(built.pluginId, built.jsonText)}
                        >
                          <IconDownload />
                          <span>{isId ? "Unduh Plugin" : "Download Plugin"}</span>
                        </button>
                        <button
                          type="button"
                          className="btn-secondary btn-sm"
                          onClick={() => void copyText(built.jsonText, setCopiedJson)}
                        >
                          {copiedJson ? <IconCheck /> : <IconCopy />}
                          <span>
                            {copiedJson
                              ? isId
                                ? "Tersalin"
                                : "Copied"
                              : isId
                                ? "Salin JSON"
                                : "Copy JSON"}
                          </span>
                        </button>
                        <a
                          className="btn-ghost btn-sm"
                          href={WEB_READER_URL}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {isId ? "Buka Komikumo ↗" : "Open Komikumo ↗"}
                        </a>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* AI Prompt Helper & Paste-Back Validator */}
              <div className="pb-ai-grid">
                <section className="pb-card" aria-labelledby="pb-ai-prompt-heading">
                  <div className="pb-card-head">
                    <h2 id="pb-ai-prompt-heading" className="pb-card-title">
                      {isId ? "Bantu Buat dengan AI" : "Build with AI Assistant"}
                    </h2>
                  </div>
                  <p className="muted" style={{ margin: 0 }}>
                    {isId
                      ? "Salin prompt siap pakai berisi skema Komikumo, tempel ke ChatGPT, Claude, atau Gemini, lalu bawa pulang JSON hasilnya."
                      : "Copy a schema-ready prompt, paste it into ChatGPT, Claude, or Gemini, and bring the generated JSON back here."}
                  </p>

                  <details className="pb-subtle-details">
                    <summary>
                      {isId
                        ? "Opsional: tempel potongan HTML situs agar selector lebih akurat"
                        : "Optional: paste a snippet of the site's HTML for higher accuracy"}
                    </summary>
                    <div className="pb-advanced-body">
                      <textarea
                        rows={4}
                        value={htmlSample}
                        onChange={(e) => setHtmlSample(e.target.value)}
                        placeholder={
                          isId
                            ? "Tempel potongan HTML daftar komik / daftar chapter (opsional)…"
                            : "Paste a short HTML snippet of the manga list or chapter list (optional)…"
                        }
                      />
                    </div>
                  </details>

                  <div className="pb-actions">
                    <button
                      type="button"
                      className={detection && !autoMatchedCleanly ? "btn-primary" : "btn-secondary"}
                      onClick={() => void copyText(aiPromptText, setCopiedPrompt)}
                    >
                      {copiedPrompt ? <IconCheck /> : <IconSpark />}
                      <span>
                        {copiedPrompt
                          ? isId
                            ? "Prompt AI Tersalin"
                            : "AI Prompt Copied"
                          : isId
                            ? "Salin Prompt untuk AI"
                            : "Copy Prompt for AI"}
                      </span>
                    </button>
                  </div>

                  <details className="pb-subtle-details">
                    <summary>{isId ? "Lihat isi prompt" : "Preview prompt text"}</summary>
                    <pre className="code-block pb-prompt-pre">{aiPromptText}</pre>
                  </details>
                </section>

                <section className="pb-card" aria-labelledby="pb-ai-paste-heading">
                  <div className="pb-card-head">
                    <h2 id="pb-ai-paste-heading" className="pb-card-title">
                      {isId ? "Tempel JSON Hasil AI" : "Paste AI-Generated JSON"}
                    </h2>
                  </div>
                  <p className="muted" style={{ margin: 0 }}>
                    {isId
                      ? "Tempel langsung balasan dari AI (termasuk blok ```json). Kami otomatis memvalidasi format & host-nya."
                      : "Paste the AI reply directly (even wrapped in ```json fences). We validate its schema and allowed hosts automatically."}
                  </p>

                  <textarea
                    rows={5}
                    aria-label={isId ? "Tempel JSON hasil AI" : "Paste AI-generated JSON"}
                    value={aiJsonInput}
                    onChange={(e) => setAiJsonInput(e.target.value)}
                    placeholder='{ "kind": "declarative_html", "manifest": { ... } }'
                  />

                  {aiValidation && aiValidation.ok && (
                    <div className="pb-ai-valid-box">
                      <div className="pb-ai-valid-meta">
                        <strong>{aiValidation.name}</strong>
                        <span className="muted">
                          {aiValidation.pluginId} · {aiValidation.allowedHosts.join(", ")}
                        </span>
                      </div>
                      <div className="pb-actions">
                        <button
                          type="button"
                          className="btn-primary btn-sm"
                          onClick={() =>
                            downloadJsonFile(aiValidation.pluginId, aiValidation.jsonText)
                          }
                        >
                          <IconDownload />
                          <span>{isId ? "Unduh .msync-src.json" : "Download .msync-src.json"}</span>
                        </button>
                        <button
                          type="button"
                          className="btn-secondary btn-sm"
                          onClick={() => void copyText(aiValidation.jsonText, setCopiedAiJson)}
                        >
                          {copiedAiJson ? <IconCheck /> : <IconCopy />}
                          <span>
                            {copiedAiJson
                              ? isId
                                ? "Tersalin"
                                : "Copied"
                              : isId
                                ? "Salin JSON"
                                : "Copy JSON"}
                          </span>
                        </button>
                        <a
                          className="btn-ghost btn-sm"
                          href={WEB_READER_URL}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {isId ? "Buka Komikumo ↗" : "Open Komikumo ↗"}
                        </a>
                      </div>
                    </div>
                  )}

                  {aiValidation && !aiValidation.ok && (
                    <div className="pb-ai-error-box" role="alert">
                      <p style={{ margin: 0 }}>{aiValidation.error}</p>
                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        onClick={() => void copyText(aiValidation.fixPrompt, setCopiedFixPrompt)}
                      >
                        {copiedFixPrompt ? <IconCheck /> : <IconCopy />}
                        <span>
                          {copiedFixPrompt
                            ? isId
                              ? "Prompt Perbaikan Tersalin"
                              : "Fix Prompt Copied"
                            : isId
                              ? "Salin Prompt Perbaikan untuk AI"
                              : "Copy Fix Prompt for AI"}
                        </span>
                      </button>
                    </div>
                  )}
                </section>
              </div>

              {/* Collapsible Power-User Manual Editor & JSON Preview */}
              <details className="pb-advanced pb-manual-drawer">
                <summary>
                  {isId
                    ? "Mode Manual: Ubah template, selector CSS, login situs, atau lihat JSON & CLI"
                    : "Manual Mode: Override template, CSS selectors, site login, or view JSON & CLI"}
                </summary>
                <div className="pb-workspace" style={{ marginTop: "14px" }}>
                  <div className="pb-card">
                    <div className="pb-card-head">
                      <h3 className="pb-card-title">
                        {isId ? "Pengaturan Sumber" : "Source Settings"}
                      </h3>
                      <span className="pill">
                        {selectedMeta.kind === "declarative_json" ? "JSON API" : "HTML"}
                      </span>
                    </div>

                    <label className="pb-field">
                      <span>{isId ? "Template CMS (opsional)" : "CMS Template (optional)"}</span>
                      <UiSelect
                        fullWidth
                        searchable
                        ariaLabel={isId ? "Template CMS" : "CMS Template"}
                        searchPlaceholder={isId ? "Cari CMS…" : "Search CMS…"}
                        emptyText={isId ? "CMS tidak ditemukan." : "No matching CMS."}
                        value={template}
                        onChange={(v) => setTemplate(v as PluginTemplateKey)}
                        options={PLUGIN_TEMPLATES.map((tpl) => ({
                          value: tpl.key,
                          label: tpl.label,
                          meta: tpl.kind === "declarative_json" ? "JSON API" : "HTML",
                        }))}
                      />
                      <small className="muted">
                        {isId ? selectedMeta.summaryId : selectedMeta.summaryEn}
                      </small>
                    </label>

                    <div className="pb-row-split">
                      <label className="pb-field">
                        <span>{isId ? "Nama Sumber" : "Source Name"}</span>
                        <input
                          type="text"
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          placeholder="Komik Contoh"
                        />
                      </label>

                      <label className="pb-field">
                        <span>{isId ? "Bahasa" : "Lang"}</span>
                        <input
                          type="text"
                          value={sourceLang}
                          onChange={(e) => setSourceLang(e.target.value)}
                          placeholder="id / en"
                        />
                      </label>
                    </div>

                    <label className="pb-field">
                      <span>Base URL (HTTPS)</span>
                      <input
                        type="url"
                        value={baseUrl}
                        onChange={(e) => setBaseUrl(e.target.value)}
                        placeholder="https://example.org"
                      />
                    </label>

                    {template === "mangathemesia" && (
                      <label className="pb-field">
                        <span>Manga URL Directory</span>
                        <input
                          type="text"
                          value={mangaUrlDirectory}
                          onChange={(e) => setMangaUrlDirectory(e.target.value)}
                          placeholder="/manga atau /series atau /komik"
                        />
                      </label>
                    )}

                    {template === "madara" && (
                      <div className="pb-subbox">
                        <label className="pb-field">
                          <span>Manga URL Path Segment</span>
                          <input
                            type="text"
                            value={mangaSubString}
                            onChange={(e) => setMangaSubString(e.target.value)}
                            placeholder="manga"
                          />
                        </label>
                        <label className="checkbox-label">
                          <input
                            type="checkbox"
                            checked={useAjaxChapters}
                            onChange={(e) => setUseAjaxChapters(e.target.checked)}
                          />
                          <span>Use POST /ajax/chapters/</span>
                        </label>
                      </div>
                    )}

                    {(template === "heancms" || template === "iken") && (
                      <label className="pb-field">
                        <span>
                          API Base URL (
                          {isId ? "kosongkan untuk api.<domain>" : "blank for api.<domain>"})
                        </span>
                        <input
                          type="url"
                          value={apiUrl}
                          onChange={(e) => setApiUrl(e.target.value)}
                          placeholder="https://api.example.org"
                        />
                      </label>
                    )}

                    {template === "custom" && (
                      <div className="pb-subbox">
                        <strong className="pb-subbox-title">
                          Custom URL Templates &amp; CSS Selectors
                        </strong>
                        <input
                          type="text"
                          value={custom.popularUrlTemplate}
                          onChange={(e) =>
                            setCustom((prev) => ({ ...prev, popularUrlTemplate: e.target.value }))
                          }
                          placeholder="Popular URL template"
                        />
                        <input
                          type="text"
                          value={custom.searchUrlTemplate}
                          onChange={(e) =>
                            setCustom((prev) => ({ ...prev, searchUrlTemplate: e.target.value }))
                          }
                          placeholder="Search URL template ({query}, {page})"
                        />
                        <div className="pb-row-equal">
                          <input
                            type="text"
                            value={custom.searchItem}
                            onChange={(e) =>
                              setCustom((prev) => ({ ...prev, searchItem: e.target.value }))
                            }
                            placeholder="Card (.manga-card)"
                          />
                          <input
                            type="text"
                            value={custom.searchTitle}
                            onChange={(e) =>
                              setCustom((prev) => ({ ...prev, searchTitle: e.target.value }))
                            }
                            placeholder="Title (.title)"
                          />
                          <input
                            type="text"
                            value={custom.chapterItem}
                            onChange={(e) =>
                              setCustom((prev) => ({ ...prev, chapterItem: e.target.value }))
                            }
                            placeholder="Chapter (.chapter-list li)"
                          />
                          <input
                            type="text"
                            value={custom.pageImage}
                            onChange={(e) =>
                              setCustom((prev) => ({ ...prev, pageImage: e.target.value }))
                            }
                            placeholder="Page img (.reader img)"
                          />
                        </div>
                      </div>
                    )}

                    <div className="pb-row-split">
                      <label className="pb-field">
                        <span>Plugin ID ({isId ? "otomatis" : "auto"})</span>
                        <input
                          type="text"
                          value={customPluginId}
                          onChange={(e) => setCustomPluginId(e.target.value)}
                          placeholder={slugifyPluginId(sourceLang, name || "source")}
                        />
                      </label>
                      <label className="pb-field">
                        <span>Version</span>
                        <input
                          type="text"
                          value={version}
                          onChange={(e) => setVersion(e.target.value)}
                          placeholder="1.0.0"
                        />
                      </label>
                    </div>

                    <label className="pb-field">
                      <span>
                        {isId
                          ? "Host CDN Gambar Tambahan (pisah koma)"
                          : "Extra Image CDN Hosts (comma-separated)"}
                      </span>
                      <input
                        type="text"
                        value={extraHostsRaw}
                        onChange={(e) => setExtraHostsRaw(e.target.value)}
                        placeholder="cdn.example.org, img.example.net"
                      />
                    </label>

                    <div className="pb-subbox">
                      <strong className="pb-subbox-title">
                        {isId
                          ? "Login Akun Situs (Opsional, 100% lokal di perangkat)"
                          : "Optional Site Login (Stored locally on device)"}
                      </strong>
                      <UiSelect
                        fullWidth
                        ariaLabel={isId ? "Metode Login Sumber" : "Source Auth Method"}
                        value={authType}
                        onChange={(v) => setAuthType(v as PluginAuthType)}
                        options={[
                          {
                            value: "none",
                            label: isId
                              ? "Tidak perlu login (Publik)"
                              : "No login required (Public)",
                          },
                          {
                            value: "webview_cookie",
                            label: isId ? "Session Cookie / WebView" : "Session Cookie / WebView",
                          },
                          {
                            value: "bearer_token",
                            label: "API Bearer Token / Header Key",
                          },
                          { value: "basic_auth", label: "HTTP Basic Auth" },
                        ]}
                      />
                      {authType !== "none" && (
                        <input
                          type="url"
                          value={authLoginUrl}
                          onChange={(e) => setAuthLoginUrl(e.target.value)}
                          placeholder={`${(baseUrl || "https://example.org").replace(/\/+$/, "")}/login`}
                        />
                      )}
                      {authType === "bearer_token" && (
                        <input
                          type="text"
                          value={authHeaderName}
                          onChange={(e) => setAuthHeaderName(e.target.value)}
                          placeholder="Authorization / X-Api-Key"
                        />
                      )}
                    </div>

                    <label className="checkbox-label">
                      <input
                        type="checkbox"
                        checked={isNsfw}
                        onChange={(e) => setIsNsfw(e.target.checked)}
                      />
                      <span>
                        {isId
                          ? "Konten dewasa (18+ / NSFW — terisolasi ke Private Vault)"
                          : "18+ / NSFW content (isolated to Private Vault profiles)"}
                      </span>
                    </label>
                  </div>

                  <div className="pb-card pb-preview-col">
                    <div className="pb-card-head">
                      <h3 className="pb-card-title">{isId ? "Pratinjau JSON" : "JSON Preview"}</h3>
                      {built.ok && <code className="meta">{built.pluginId}.msync-src.json</code>}
                    </div>

                    {built.empty ? (
                      <p className="muted" style={{ margin: 0 }}>
                        {isId
                          ? "Tempel link situs di atas atau isi Nama Sumber & Base URL untuk melihat hasil JSON."
                          : "Paste a site URL above or enter Source Name & Base URL to preview the bundle JSON."}
                      </p>
                    ) : !built.ok ? (
                      <p className="pb-inline-error">{built.error}</p>
                    ) : (
                      <>
                        <div className="pb-actions">
                          <button
                            type="button"
                            className="btn-primary btn-sm"
                            onClick={() => downloadJsonFile(built.pluginId, built.jsonText)}
                          >
                            <IconDownload />
                            <span>
                              {isId ? "Unduh .msync-src.json" : "Download .msync-src.json"}
                            </span>
                          </button>
                          <button
                            type="button"
                            className="btn-secondary btn-sm"
                            onClick={() => void copyText(built.jsonText, setCopiedJson)}
                          >
                            {copiedJson ? <IconCheck /> : <IconCopy />}
                            <span>
                              {copiedJson
                                ? isId
                                  ? "Tersalin"
                                  : "Copied"
                                : isId
                                  ? "Salin JSON"
                                  : "Copy JSON"}
                            </span>
                          </button>
                        </div>
                        <pre className="code-block pb-code-pre">{built.jsonText}</pre>
                      </>
                    )}

                    <details className="pb-subtle-details">
                      <summary>
                        {isId
                          ? "Perintah CLI untuk Repo GitHub Pages (Ed25519)"
                          : "CLI Command for Signed GitHub Pages Repo (Ed25519)"}
                      </summary>
                      <div className="pb-advanced-body">
                        <code className="code-block pb-cli-code">{cliCommand}</code>
                        <div>
                          <button
                            type="button"
                            className="btn-ghost btn-sm"
                            onClick={() => void copyText(cliCommand, setCopiedCli)}
                          >
                            {copiedCli
                              ? isId
                                ? "Tersalin"
                                : "Copied"
                              : isId
                                ? "Salin Perintah CLI"
                                : "Copy CLI Command"}
                          </button>
                        </div>
                      </div>
                    </details>
                  </div>
                </div>
              </details>

              {/* Concise single-row usage guide (no faux "STEP 1/2/3" card wall) */}
              <div className="pb-footnote">
                <p className="muted" style={{ margin: 0 }}>
                  {isId
                    ? "Cara memasang: unduh file .msync-src.json lalu buka Komikumo (Web, Desktop, atau Android) → Sources → Impor Plugin. Ingin menerbitkan repo komunitas bertanda tangan Ed25519?"
                    : "How to install: download .msync-src.json, open Komikumo (Web, Desktop, or Android) → Sources → Import Plugin. Publishing a signed community repo?"}{" "}
                  <a
                    href="https://github.com/glc-works/komikumo-plugin-repo-template"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-link"
                  >
                    komikumo-plugin-repo-template ↗
                  </a>
                </p>
              </div>
            </div>
          </TabsPanel>

          <TabsPanel value="explorer">
            <div className="pb-explorer">
              <p className="muted" style={{ margin: 0 }}>
                {isId
                  ? "Tempel URL index.json repo komunitas atau buka file .msync-src.json lokal untuk melihat host yang diakses dan tanda tangan Ed25519 sebelum memasangnya di Komikumo."
                  : "Paste a community repo index.json URL or open a local .msync-src.json file to review its allowed hosts and Ed25519 signature before installing in Komikumo."}
              </p>

              <form
                className="pb-explorer-bar"
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleInspectRepoUrl();
                }}
              >
                <input
                  type="url"
                  value={repoUrlInput}
                  onChange={(e) => setRepoUrlInput(e.target.value)}
                  placeholder="https://komunitas.github.io/komikumo-repo/index.json"
                  required
                />
                <button type="submit" className="btn-primary" disabled={inspectLoading}>
                  {inspectLoading
                    ? isId
                      ? "Memeriksa…"
                      : "Inspecting…"
                    : isId
                      ? "Periksa Repo"
                      : "Inspect Repo"}
                </button>
                <label className="btn-secondary file-btn">
                  {isId ? "Buka File .json" : "Open .json File"}
                  <input
                    type="file"
                    accept=".json,application/json"
                    hidden
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleInspectLocalFile(f);
                      e.currentTarget.value = "";
                    }}
                  />
                </label>
              </form>

              <div className="pb-explorer-hints">
                <span className="meta">
                  {isId ? "Contoh format standar:" : "Sample standard format:"}
                </span>
                <button
                  type="button"
                  className="chip"
                  onClick={() => {
                    setRepoUrlInput(TEMPLATE_REPO_SAMPLE_URL);
                    void handleInspectRepoUrl(TEMPLATE_REPO_SAMPLE_URL);
                  }}
                >
                  komikumo-plugin-repo-template/index.json
                </button>
              </div>

              {inspectError && (
                <p className="pb-inline-error" role="alert">
                  {inspectError}
                </p>
              )}

              {inspected && (
                <div className="pb-card">
                  <div className="pb-card-head">
                    <div>
                      <h3 className="pb-card-title">{inspected.repoName}</h3>
                      <p className="meta" style={{ margin: "2px 0 0" }}>
                        {inspected.plugins.length} plugin
                        {inspected.signingKeyHex
                          ? ` · Ed25519 ${inspected.signingKeyHex.slice(0, 12)}…`
                          : ""}
                      </p>
                    </div>
                    <div className="pb-actions">
                      <span className={inspected.hasEd25519Signature ? "pill" : "badge accent"}>
                        {inspected.hasEd25519Signature
                          ? "Ed25519 Signed"
                          : isId
                            ? "Tanpa Tanda Tangan"
                            : "Unsigned"}
                      </span>
                      {inspected.mode === "repo" && inspected.indexUrl && (
                        <>
                          <a
                            className="btn-primary btn-sm"
                            href={buildMsyncAddRepoUrl(
                              WEB_READER_URL,
                              inspected.indexUrl,
                              inspected.signingKeyHex,
                            )}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            {isId ? "Pasang di Komikumo ↗" : "Add to Komikumo ↗"}
                          </a>
                          <button
                            type="button"
                            className="btn-secondary btn-sm"
                            onClick={() =>
                              void copyText(inspected.indexUrl || "", setCopiedRepoUrl)
                            }
                          >
                            {copiedRepoUrl
                              ? isId
                                ? "Tersalin"
                                : "Copied"
                              : isId
                                ? "Salin URL"
                                : "Copy URL"}
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {inspected.plugins.length > 1 && (
                    <div className="inline-form">
                      <input
                        className="input-sm"
                        type="search"
                        value={explorerQuery}
                        onChange={(e) => setExplorerQuery(e.target.value)}
                        placeholder={
                          isId ? "Cari nama plugin atau domain…" : "Filter plugins or host…"
                        }
                        style={{ flex: "1 1 220px" }}
                      />
                      <UiSelect
                        size="sm"
                        ariaLabel={isId ? "Filter bahasa plugin" : "Filter plugin language"}
                        value={explorerLang}
                        active={explorerLang !== "all"}
                        onChange={(v) => setExplorerLang(v)}
                        options={[
                          { value: "all", label: isId ? "Semua Bahasa" : "All Languages" },
                          ...explorerLanguages.map((l) => ({
                            value: l,
                            label: l.toUpperCase(),
                          })),
                        ]}
                      />
                    </div>
                  )}

                  <div className="repo-audit-grid">
                    {filteredExploredPlugins.map((p) => (
                      <article key={p.pluginId} className="repo-plugin-card">
                        <div className="pb-card-head">
                          <strong>{p.name}</strong>
                          <span className="pill">
                            {p.lang.toUpperCase()} · v{p.version}
                          </span>
                        </div>
                        <code className="meta">{p.pluginId}</code>
                        <div className="tag-row">
                          <span className="pill">
                            {p.kind.replace("declarative_", "").toUpperCase()}
                          </span>
                          {p.hasSha256 && <span className="pill">SHA-256</span>}
                          {p.authType && (
                            <span className="pill">{p.authType.replace("_", " ")}</span>
                          )}
                          {p.isNsfw && <span className="badge accent">18+ Vault</span>}
                        </div>
                        {p.allowedHosts.length > 0 && (
                          <div className="repo-hosts">
                            <span className="meta">
                              {isId ? "Host diizinkan:" : "Allowed hosts:"}
                            </span>
                            <div className="tag-row">
                              {p.allowedHosts.map((h) => (
                                <span key={h} className="host-pill">
                                  {h}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                      </article>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </TabsPanel>
        </Tabs>
      </section>
    </div>
  );
}
