import { useMemo, useState } from "react";
import type { Lang } from "../lib/i18n";
import {
  buildPluginBundle,
  buildRepoCliCommand,
  PLUGIN_TEMPLATES,
  slugifyPluginId,
  type CustomSelectorConfig,
  type PluginTemplateKey,
} from "../lib/pluginTemplates";
import { WEB_READER_URL } from "../lib/releases";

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

export function PluginBuilderPage({ lang }: Props) {
  const isId = lang === "id";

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
  const [custom, setCustom] = useState<CustomSelectorConfig>(DEFAULT_CUSTOM);

  const [copiedJson, setCopiedJson] = useState(false);
  const [copiedCli, setCopiedCli] = useState(false);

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
    ],
  );

  const built = useMemo(() => {
    try {
      const bundle = buildPluginBundle(builderInput);
      return {
        ok: true as const,
        jsonText: JSON.stringify(bundle, null, 2),
        pluginId:
          ((bundle.manifest as { pluginId?: string } | undefined)?.pluginId) ||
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

  return (
    <div className="page-stack">
      <section className="panel">
        <div className="section-head wrap-head">
          <div>
            <p className="kicker">
              {isId ? "NO-CODE PORTABLE PLUGIN GENERATOR · BYOR" : "NO-CODE PORTABLE PLUGIN GENERATOR · BYOR"}
            </p>
            <h1>
              {isId
                ? "Visual Plugin Builder (.msync-src.json)"
                : "Visual Plugin Builder (.msync-src.json)"}
            </h1>
            <p className="muted">
              {isId
                ? "Buat plugin sumber lintas platform (Android, Desktop, iOS/Web) dalam 30 detik tanpa perlu menulis Kotlin atau compile APK. Mendukung 9 keluarga CMS populer + Custom CSS Selector."
                : "Create cross-platform source plugins (Android, Desktop, iOS/Web) in 30 seconds without writing Kotlin or compiling APKs. Supports 9 popular manga CMS families + Custom CSS Selectors."}
            </p>
          </div>
          <span className="badge teal">
            {isId ? "100% LOKAL DI BROWSER" : "100% CLIENT-SIDE"}
          </span>
        </div>

        <div className="cards-2" style={{ marginTop: "18px", alignItems: "start" }}>
          <div className="dl-card" style={{ display: "grid", gap: "12px" }}>
            <h3 style={{ margin: 0 }}>
              {isId ? "1. Pilih CMS & Isi Detail Situs" : "1. Choose CMS & Enter Site Details"}
            </h3>

            <label style={{ display: "grid", gap: "4px", fontSize: "0.9rem" }}>
              <strong>{isId ? "Keluarga CMS" : "CMS Family"}</strong>
              <select
                value={template}
                onChange={(e) => setTemplate(e.target.value as PluginTemplateKey)}
                style={{ padding: "8px 10px", borderRadius: "8px" }}
              >
                {PLUGIN_TEMPLATES.map((tpl) => (
                  <option key={tpl.key} value={tpl.key}>
                    {tpl.label} ({tpl.kind === "declarative_json" ? "JSON API" : "HTML"})
                  </option>
                ))}
              </select>
              <span className="muted" style={{ fontSize: "0.82rem" }}>
                {isId ? selectedMeta.summaryId : selectedMeta.summaryEn}
              </span>
            </label>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 110px", gap: "10px" }}>
              <label style={{ display: "grid", gap: "4px", fontSize: "0.9rem" }}>
                <strong>{isId ? "Nama Sumber" : "Source Name"}</strong>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="My Favorite Reader"
                />
              </label>

              <label style={{ display: "grid", gap: "4px", fontSize: "0.9rem" }}>
                <strong>{isId ? "Bahasa" : "Lang"}</strong>
                <input
                  type="text"
                  value={sourceLang}
                  onChange={(e) => setSourceLang(e.target.value)}
                  placeholder="id / en"
                />
              </label>
            </div>

            <label style={{ display: "grid", gap: "4px", fontSize: "0.9rem" }}>
              <strong>Base URL (HTTPS)</strong>
              <input
                type="url"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://example.org"
              />
            </label>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 110px", gap: "10px" }}>
              <label style={{ display: "grid", gap: "4px", fontSize: "0.9rem" }}>
                <strong>Plugin ID ({isId ? "otomatis jika kosong" : "auto if blank"})</strong>
                <input
                  type="text"
                  value={customPluginId}
                  onChange={(e) => setCustomPluginId(e.target.value)}
                  placeholder={slugifyPluginId(sourceLang, name)}
                />
              </label>

              <label style={{ display: "grid", gap: "4px", fontSize: "0.9rem" }}>
                <strong>Version</strong>
                <input
                  type="text"
                  value={version}
                  onChange={(e) => setVersion(e.target.value)}
                  placeholder="1.0.0"
                />
              </label>
            </div>

            <label style={{ display: "grid", gap: "4px", fontSize: "0.9rem" }}>
              <strong>
                {isId
                  ? "Host CDN Gambar Tambahan (opsional, pisahkan koma)"
                  : "Extra Image CDN Hosts (optional, comma-separated)"}
              </strong>
              <input
                type="text"
                value={extraHostsRaw}
                onChange={(e) => setExtraHostsRaw(e.target.value)}
                placeholder="cdn.example.org, img.example.net"
              />
            </label>

            {template === "mangathemesia" && (
              <label style={{ display: "grid", gap: "4px", fontSize: "0.9rem" }}>
                <strong>Manga URL Directory</strong>
                <input
                  type="text"
                  value={mangaUrlDirectory}
                  onChange={(e) => setMangaUrlDirectory(e.target.value)}
                  placeholder="/manga or /series or /komik"
                />
              </label>
            )}

            {template === "madara" && (
              <div style={{ display: "grid", gap: "8px" }}>
                <label style={{ display: "grid", gap: "4px", fontSize: "0.9rem" }}>
                  <strong>Manga URL Path Segment</strong>
                  <input
                    type="text"
                    value={mangaSubString}
                    onChange={(e) => setMangaSubString(e.target.value)}
                    placeholder="manga"
                  />
                </label>
                <label style={{ display: "inline-flex", alignItems: "center", gap: "8px", fontSize: "0.9rem" }}>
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
              <label style={{ display: "grid", gap: "4px", fontSize: "0.9rem" }}>
                <strong>API Base URL ({isId ? "kosongkan untuk api.<domain>" : "blank for api.<domain>"})</strong>
                <input
                  type="url"
                  value={apiUrl}
                  onChange={(e) => setApiUrl(e.target.value)}
                  placeholder="https://api.example.org"
                />
              </label>
            )}

            {template === "custom" && (
              <div style={{ display: "grid", gap: "8px", paddingTop: "6px", borderTop: "1px solid var(--border)" }}>
                <strong style={{ fontSize: "0.88rem" }}>Custom URL Templates &amp; CSS Selectors</strong>
                <input
                  type="text"
                  value={custom.popularUrlTemplate}
                  onChange={(e) => setCustom((prev) => ({ ...prev, popularUrlTemplate: e.target.value }))}
                  placeholder="Popular URL template"
                />
                <input
                  type="text"
                  value={custom.searchUrlTemplate}
                  onChange={(e) => setCustom((prev) => ({ ...prev, searchUrlTemplate: e.target.value }))}
                  placeholder="Search URL template ({query}, {page})"
                />
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                  <input
                    type="text"
                    value={custom.searchItem}
                    onChange={(e) => setCustom((prev) => ({ ...prev, searchItem: e.target.value }))}
                    placeholder="Card selector (.manga-card)"
                  />
                  <input
                    type="text"
                    value={custom.searchTitle}
                    onChange={(e) => setCustom((prev) => ({ ...prev, searchTitle: e.target.value }))}
                    placeholder="Title selector (.title)"
                  />
                  <input
                    type="text"
                    value={custom.chapterItem}
                    onChange={(e) => setCustom((prev) => ({ ...prev, chapterItem: e.target.value }))}
                    placeholder="Chapter row (.chapter-list li)"
                  />
                  <input
                    type="text"
                    value={custom.pageImage}
                    onChange={(e) => setCustom((prev) => ({ ...prev, pageImage: e.target.value }))}
                    placeholder="Page img (.reader img)"
                  />
                </div>
              </div>
            )}

            <label style={{ display: "inline-flex", alignItems: "center", gap: "8px", fontSize: "0.9rem" }}>
              <input
                type="checkbox"
                checked={isNsfw}
                onChange={(e) => setIsNsfw(e.target.checked)}
              />
              <span>
                {isId
                  ? "Tandai konten dewasa (18+ / NSFW — terisolasi otomatis ke Private Vault)"
                  : "Mark as 18+ / NSFW (automatically isolated to Private Vault profiles)"}
              </span>
            </label>
          </div>

          <div className="dl-card" style={{ display: "grid", gap: "12px" }}>
            <div className="section-head wrap-head" style={{ marginBottom: 0 }}>
              <h3 style={{ margin: 0 }}>
                {isId ? "2. Hasil .msync-src.json" : "2. Generated .msync-src.json"}
              </h3>
              <span className={built.ok ? "badge teal" : "badge accent"}>
                {built.ok ? `${built.pluginId}.msync-src.json` : isId ? "Perlu Perbaikan" : "Fix Input"}
              </span>
            </div>

            {!built.ok ? (
              <p style={{ color: "var(--danger)", margin: 0 }}>{built.error}</p>
            ) : (
              <>
                <div className="dl-actions" style={{ marginTop: 0 }}>
                  <button type="button" className="btn-primary" onClick={handleDownload}>
                    {isId ? "⬇ Unduh .msync-src.json" : "⬇ Download .msync-src.json"}
                  </button>
                  <button type="button" className="btn-secondary" onClick={() => void handleCopyJson()}>
                    {copiedJson ? (isId ? "Tersalin!" : "Copied!") : isId ? "Salin JSON" : "Copy JSON"}
                  </button>
                  <a
                    className="btn-ghost"
                    href={WEB_READER_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {isId ? "Tes di MSync ↗" : "Test in MSync ↗"}
                  </a>
                </div>

                <pre
                  className="code-block"
                  style={{
                    maxHeight: "340px",
                    overflow: "auto",
                    fontSize: "0.78rem",
                    whiteSpace: "pre",
                    margin: 0,
                  }}
                >
                  {built.jsonText}
                </pre>
              </>
            )}

            <div style={{ display: "grid", gap: "6px", paddingTop: "8px", borderTop: "1px solid var(--border)" }}>
              <strong style={{ fontSize: "0.86rem" }}>
                {isId ? "Perintah CLI (untuk Repo GitHub Pages)" : "CLI Command (for GitHub Pages Repo)"}
              </strong>
              <code className="code-block" style={{ fontSize: "0.78rem", wordBreak: "break-all" }}>
                {cliCommand}
              </code>
              <div>
                <button type="button" className="btn-ghost btn-sm" onClick={() => void handleCopyCli()}>
                  {copiedCli ? (isId ? "Perintah Tersalin!" : "Command Copied!") : isId ? "Salin Perintah CLI" : "Copy CLI Command"}
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="cards-3">
        <article className="panel">
          <p className="kicker">{isId ? "LANGKAH 1" : "STEP 1"}</p>
          <h3>{isId ? "Impor Langsung untuk Uji Coba" : "Import Locally to Test"}</h3>
          <p className="muted">
            {isId
              ? "Unduh file .msync-src.json di atas, buka MSync (Web / Desktop / Android) → Browse → + Add Source → Import .msync-src.json. Langsung bisa dicoba tanpa upload ke mana pun!"
              : "Download the .msync-src.json file above, open MSync (Web / Desktop / Android) → Browse → + Add Source → Import .msync-src.json. Test instantly with zero hosting required!"}
          </p>
        </article>

        <article className="panel">
          <p className="kicker">{isId ? "LANGKAH 2" : "STEP 2"}</p>
          <h3>{isId ? "Terbitkan Repo Komunitas Gratis" : "Publish a Free Signed Repo"}</h3>
          <p className="muted">
            {isId
              ? "Klik Use this template di glc-works/msync-plugin-repo-template, taruh plugin di folder plugins/, dan GitHub Actions otomatis menandatangani repo (Ed25519 + SHA-256) ke GitHub Pages."
              : "Click Use this template on glc-works/msync-plugin-repo-template, drop plugins in plugins/, and GitHub Actions automatically signs (Ed25519 + SHA-256) and deploys to GitHub Pages."}
          </p>
          <a
            className="btn-secondary btn-sm"
            href="https://github.com/glc-works/msync-plugin-repo-template"
            target="_blank"
            rel="noopener noreferrer"
          >
            msync-plugin-repo-template ↗
          </a>
        </article>

        <article className="panel">
          <p className="kicker">{isId ? "LANGKAH 3" : "STEP 3"}</p>
          <h3>{isId ? "Sinkron 1x ke Semua Device" : "Sync Once Across All Devices"}</h3>
          <p className="muted">
            {isId
              ? "Begitu pembaca menempelkan URL index.json repo kamu di MSync atau Mihon Sync, semua plugin yang dipasang otomatis tersinkron ke HP Android, PC Desktop, dan iPhone lewat GLC Cloud Sync."
              : "Once readers paste your repo's index.json URL in MSync or Mihon Sync, installed plugins sync automatically across Android, Desktop, and iOS via GLC Cloud Sync."}
          </p>
        </article>
      </section>
    </div>
  );
}
