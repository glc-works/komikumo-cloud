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
  buildMsyncAddRepoUrl,
  inspectRepoOrBundleJson,
  type InspectedRepo,
} from "../lib/repoInspector";
import { WEB_READER_URL } from "../lib/releases";
import { UiSelect } from "./UiSelect";

interface Props {
  lang: Lang;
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

export function PluginBuilderPage({ lang }: Props) {
  const isId = lang === "id";
  const [activeTab, setActiveTab] = useState<"builder" | "explorer">("builder");

  // Visual Builder state
  const [template, setTemplate] = useState<PluginTemplateKey>("mangathemesia");
  const [name, setName] = useState("Komik Contoh");
  const [baseUrl, setBaseUrl] = useState("https://example.org");
  const [sourceLang, setSourceLang] = useState("id");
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

  const [copiedJson, setCopiedJson] = useState(false);
  const [copiedCli, setCopiedCli] = useState(false);

  // Client-side Repo Explorer / Security Inspector state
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

  const builderInput = useMemo(
    () => ({
      template,
      name,
      baseUrl,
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
    try {
      const bundle = buildPluginBundle(builderInput);
      return {
        ok: true as const,
        jsonText: JSON.stringify(bundle, null, 2),
        pluginId:
          (bundle.manifest as { pluginId?: string } | undefined)?.pluginId ||
          slugifyPluginId(sourceLang, name),
      };
    } catch (err) {
      return {
        ok: false as const,
        error: err instanceof Error ? err.message : "Invalid plugin configuration",
        jsonText: "",
        pluginId: slugifyPluginId(sourceLang, name),
      };
    }
  }, [builderInput, sourceLang, name]);

  const cliCommand = useMemo(() => buildRepoCliCommand(builderInput), [builderInput]);
  const selectedMeta = PLUGIN_TEMPLATES.find((t) => t.key === template) || PLUGIN_TEMPLATES[0];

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

  function handleDownload() {
    if (!built.ok) return;
    const blob = new Blob([`${built.jsonText}\n`], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${built.pluginId}.msync-src.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function handleCopyJson() {
    if (!built.ok) return;
    try {
      await navigator.clipboard.writeText(built.jsonText);
      setCopiedJson(true);
      window.setTimeout(() => setCopiedJson(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  }

  async function handleCopyCli() {
    try {
      await navigator.clipboard.writeText(cliCommand);
      setCopiedCli(true);
      window.setTimeout(() => setCopiedCli(false), 2000);
    } catch {
      // ignore clipboard errors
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

  async function handleCopyRepoUrl() {
    if (!inspected?.indexUrl) return;
    try {
      await navigator.clipboard.writeText(inspected.indexUrl);
      setCopiedRepoUrl(true);
      window.setTimeout(() => setCopiedRepoUrl(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <div className="page-stack">
      <section className="panel">
        <div className="pb-header">
          <div className="pb-header-copy">
            <p className="kicker">NO-CODE PORTABLE PLUGIN STUDIO · BYOR</p>
            <h1>{isId ? "Plugin Studio & Repo Inspector" : "Plugin Studio & Repo Inspector"}</h1>
            <p className="muted">
              {isId
                ? "Buat plugin sumber lintas platform (.msync-src.json) tanpa compile APK, atau audit & pasang repo komunitas pihak ketiga langsung dari browsermu."
                : "Create cross-platform source plugins (.msync-src.json) without compiling APKs, or inspect and install third-party BYOR community repos directly in your browser."}
            </p>
          </div>
          <div className="pb-header-meta">
            <span className="badge teal">
              {isId ? "100% LOKAL DI BROWSER" : "100% CLIENT-SIDE"}
            </span>
          </div>
        </div>

        <Tabs
          value={activeTab}
          onValueChange={(next) => {
            if (next === "builder" || next === "explorer") setActiveTab(next);
          }}
        >
          <TabsList className="tabs pb-tabs">
            <TabsTab value="builder" className={(s) => (s.selected ? "tab active" : "tab")}>
              {isId ? "Visual Builder (.msync-src.json)" : "Visual Builder (.msync-src.json)"}
            </TabsTab>
            <TabsTab value="explorer" className={(s) => (s.selected ? "tab active" : "tab")}>
              {isId ? "Repo Explorer & Audit (BYOR)" : "Repo Explorer & Audit (BYOR)"}
            </TabsTab>
          </TabsList>

          <TabsPanel value="builder">
            <div className="pb-workspace">
              <div className="pb-card">
                <div className="pb-card-head">
                  <h3>{isId ? "1. Konfigurasi Sumber" : "1. Source Configuration"}</h3>
                  <span className="pill">
                    {selectedMeta.kind === "declarative_json" ? "JSON API" : "HTML"}
                  </span>
                </div>

                <label className="pb-field">
                  <span>{isId ? "Keluarga CMS" : "CMS Family"}</span>
                  <UiSelect
                    fullWidth
                    searchable
                    ariaLabel={isId ? "Keluarga CMS" : "CMS Family"}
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
                      placeholder="My Favorite Reader"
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

                <details className="pb-advanced">
                  <summary>
                    {isId
                      ? "Opsi Lanjutan, Login Akun Situs & Host CDN"
                      : "Advanced Options, Source Account Login & CDN Hosts"}
                  </summary>
                  <div className="pb-advanced-body">
                    <div className="pb-row-split">
                      <label className="pb-field">
                        <span>Plugin ID ({isId ? "otomatis jika kosong" : "auto if blank"})</span>
                        <input
                          type="text"
                          value={customPluginId}
                          onChange={(e) => setCustomPluginId(e.target.value)}
                          placeholder={slugifyPluginId(sourceLang, name)}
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
                          ? "Dukungan Login Akun Situs (Lokal di Device)"
                          : "Optional Site Account Login (Stored Locally on Device)"}
                      </strong>
                      <label className="pb-field">
                        <span>{isId ? "Metode Login Sumber" : "Source Auth Method"}</span>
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
                              label: isId
                                ? "Session Cookie / WebView (VIP / Bookmark)"
                                : "Session Cookie / WebView (VIP / Bookmarks)",
                            },
                            {
                              value: "bearer_token",
                              label: "API Bearer Token / Header Key",
                            },
                            { value: "basic_auth", label: "HTTP Basic Auth" },
                          ]}
                        />
                      </label>

                      {authType !== "none" && (
                        <label className="pb-field">
                          <span>Login URL (HTTPS, {isId ? "opsional" : "optional"})</span>
                          <input
                            type="url"
                            value={authLoginUrl}
                            onChange={(e) => setAuthLoginUrl(e.target.value)}
                            placeholder={`${baseUrl.replace(/\/+$/, "")}/login`}
                          />
                        </label>
                      )}

                      {authType === "bearer_token" && (
                        <label className="pb-field">
                          <span>
                            {isId
                              ? "Nama Header (kosongkan = Authorization)"
                              : "Header Name (blank = Authorization)"}
                          </span>
                          <input
                            type="text"
                            value={authHeaderName}
                            onChange={(e) => setAuthHeaderName(e.target.value)}
                            placeholder="Authorization / X-Api-Key"
                          />
                        </label>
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
                          ? "Tandai konten dewasa (18+ / NSFW — terisolasi ke Private Vault)"
                          : "Mark as 18+ / NSFW (isolated to Private Vault profiles)"}
                      </span>
                    </label>
                  </div>
                </details>
              </div>

              <div className="pb-card pb-preview-col">
                <div className="pb-card-head">
                  <h3>{isId ? "2. Hasil Bundle" : "2. Generated Bundle"}</h3>
                  <span className={built.ok ? "badge teal" : "badge accent"}>
                    {built.ok
                      ? `${built.pluginId}.msync-src.json`
                      : isId
                        ? "Perlu Perbaikan"
                        : "Fix Input"}
                  </span>
                </div>

                {!built.ok ? (
                  <div
                    className="notice"
                    style={{ borderColor: "var(--danger)", color: "var(--danger)" }}
                  >
                    {built.error}
                  </div>
                ) : (
                  <>
                    <div className="pb-actions">
                      <button type="button" className="btn-primary btn-sm" onClick={handleDownload}>
                        {isId ? "⬇ Unduh .msync-src.json" : "⬇ Download .msync-src.json"}
                      </button>
                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        onClick={() => void handleCopyJson()}
                      >
                        {copiedJson
                          ? isId
                            ? "Tersalin!"
                            : "Copied!"
                          : isId
                            ? "Salin JSON"
                            : "Copy JSON"}
                      </button>
                      <a
                        className="btn-ghost btn-sm"
                        href={WEB_READER_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {isId ? "Tes di Komikumo ↗" : "Test in Komikumo ↗"}
                      </a>
                    </div>

                    <pre className="code-block pb-code-pre">{built.jsonText}</pre>
                  </>
                )}

                <details className="pb-advanced">
                  <summary>
                    {isId
                      ? "Perintah CLI untuk Repo GitHub Pages (Ed25519 Signed)"
                      : "CLI Command for Signed GitHub Pages Repo (Ed25519)"}
                  </summary>
                  <div className="pb-advanced-body">
                    <code className="code-block pb-cli-code">{cliCommand}</code>
                    <div>
                      <button
                        type="button"
                        className="btn-ghost btn-sm"
                        onClick={() => void handleCopyCli()}
                      >
                        {copiedCli
                          ? isId
                            ? "Perintah Tersalin!"
                            : "Command Copied!"
                          : isId
                            ? "Salin Perintah CLI"
                            : "Copy CLI Command"}
                      </button>
                    </div>
                  </div>
                </details>
              </div>
            </div>
          </TabsPanel>

          <TabsPanel value="explorer">
            <div className="pb-explorer">
              <div className="notice">
                {isId
                  ? "Zero-Server BYOR: msync.glcode.id tidak menyimpan atau me-listing situs pihak ketiga. Tempel URL index.json repo komunitas (atau buka file .msync-src.json lokal) untuk mengaudit host yang diakses, status tanda tangan Ed25519, lalu pasang 1-klik ke MSync."
                  : "Zero-Server BYOR: msync.glcode.id never stores or lists third-party piracy repositories. Paste any community repo index.json URL (or load a local .msync-src.json) right in your browser to audit its allowed hosts, Ed25519 signature, and 1-click install to MSync."}
              </div>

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
                  placeholder="https://komunitas.github.io/msync-repo/index.json"
                  required
                />
                <button type="submit" className="btn-primary" disabled={inspectLoading}>
                  {inspectLoading
                    ? isId
                      ? "Memeriksa…"
                      : "Inspecting…"
                    : isId
                      ? "Inspeksi Repo"
                      : "Inspect Repo"}
                </button>
                <label className="btn-secondary file-btn">
                  {isId ? "Buka File .json" : "Load .json File"}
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
                  {isId ? "Coba format standar:" : "Try standard format:"}
                </span>
                <button
                  type="button"
                  className="chip"
                  onClick={() => {
                    setRepoUrlInput(TEMPLATE_REPO_SAMPLE_URL);
                    void handleInspectRepoUrl(TEMPLATE_REPO_SAMPLE_URL);
                  }}
                >
                  msync-plugin-repo-template/index.json
                </button>
              </div>

              {inspectError && (
                <div
                  className="notice"
                  style={{ borderColor: "var(--danger)", color: "var(--danger)" }}
                >
                  {inspectError}
                </div>
              )}

              {inspected && (
                <div className="pb-card">
                  <div className="pb-card-head">
                    <div>
                      <h3>{inspected.repoName}</h3>
                      <p className="meta" style={{ margin: "2px 0 0" }}>
                        {inspected.plugins.length} plugin
                        {inspected.signingKeyHex
                          ? ` · Ed25519: ${inspected.signingKeyHex.slice(0, 12)}…`
                          : ""}
                      </p>
                    </div>
                    <div className="pb-actions">
                      <span className={inspected.hasEd25519Signature ? "badge teal" : "badge gold"}>
                        {inspected.hasEd25519Signature
                          ? isId
                            ? "✓ Ed25519 Signed"
                            : "✓ Ed25519 Signed"
                          : isId
                            ? "Tanpa Tanda Tangan Repo"
                            : "Unsigned / Local Bundle"}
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
                            {isId ? "Pasang Repo di Komikumo ↗" : "Add Repo to Komikumo ↗"}
                          </a>
                          <button
                            type="button"
                            className="btn-secondary btn-sm"
                            onClick={() => void handleCopyRepoUrl()}
                          >
                            {copiedRepoUrl
                              ? isId
                                ? "Tersalin!"
                                : "Copied!"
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
                          {p.hasSha256 && <span className="badge teal">SHA-256</span>}
                          {p.authType && (
                            <span className="badge">🔑 {p.authType.replace("_", " ")}</span>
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

      <section className="cards-3">
        <article className="panel">
          <p className="kicker">{isId ? "LANGKAH 1" : "STEP 1"}</p>
          <h3>{isId ? "Impor Langsung untuk Uji Coba" : "Import Locally to Test"}</h3>
          <p className="muted">
            {isId
              ? "Unduh file .msync-src.json, buka Komikumo (Web / Desktop / Android) → Sources → Import .msync-src.json. Langsung bisa dicoba tanpa upload ke server mana pun."
              : "Download .msync-src.json, open Komikumo (Web / Desktop / Android) → Sources → Import .msync-src.json. Test instantly with zero hosting required."}
          </p>
        </article>

        <article className="panel">
          <p className="kicker">{isId ? "LANGKAH 2" : "STEP 2"}</p>
          <h3>{isId ? "Terbitkan Repo Komunitas Sendiri" : "Publish a Signed Community Repo"}</h3>
          <p className="muted">
            {isId
              ? "Gunakan template glc-works/komikumo-plugin-repo-template di GitHub kamu. GitHub Actions otomatis menandatangani index.json (Ed25519 + SHA-256) ke GitHub Pages."
              : "Use glc-works/komikumo-plugin-repo-template on your own GitHub account. GitHub Actions automatically signs index.json (Ed25519 + SHA-256) to GitHub Pages."}
          </p>
          <a
            className="btn-secondary btn-sm"
            href="https://github.com/glc-works/komikumo-plugin-repo-template"
            target="_blank"
            rel="noopener noreferrer"
          >
            komikumo-plugin-repo-template ↗
          </a>
        </article>

        <article className="panel">
          <p className="kicker">{isId ? "LANGKAH 3" : "STEP 3"}</p>
          <h3>{isId ? "Login Sumber Lokal & Sync 1x" : "Local Source Login & Sync Once"}</h3>
          <p className="muted">
            {isId
              ? "Repo & daftar plugin tersinkron otomatis ke semua device lewat GLC Sync, sementara cookie/token login situs pihak ketiga disimpan 100% lokal di perangkatmu."
              : "Repos and installed plugins sync automatically across devices via GLC Sync, while any third-party site login cookies/tokens stay 100% local on your device."}
          </p>
        </article>
      </section>
    </div>
  );
}
