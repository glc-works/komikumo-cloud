import { useState } from "react";
import type { Lang } from "../lib/i18n";
import {
  FALLBACK_MSYNC_RELEASES,
  formatBytes,
  MIHON_SYNC_REPO,
  type MsyncReleaseSummary,
  OBTAINIUM_PRESET_URL,
  pickApkVariants,
  type ReleaseFeed,
  WEB_READER_URL,
} from "../lib/releases";

interface DownloadPageProps {
  lang: Lang;
  channel: "stable" | "nightly";
  onChannelChange: (c: "stable" | "nightly") => void;
  feed: ReleaseFeed;
  msyncReleases?: MsyncReleaseSummary;
  onNavigateDocs: () => void;
}

export function DownloadPage({
  lang,
  channel,
  onChannelChange,
  feed,
  msyncReleases = FALLBACK_MSYNC_RELEASES,
  onNavigateDocs,
}: DownloadPageProps) {
  const [copied, setCopied] = useState(false);
  const variants = pickApkVariants(feed);
  const isId = lang === "id";
  const isNightly = channel === "nightly";
  const mihonHeading = isNightly
    ? `Mihon Sync Nightly ${feed.tag_name}`
    : `Mihon Sync ${feed.tag_name}`;

  async function copyObtainiumUrl() {
    try {
      await navigator.clipboard.writeText(OBTAINIUM_PRESET_URL);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="page-stack">
      <section className="hero-banner">
        <div className="hero-copy-stack">
          <h1>
            {isId
              ? "Baca di HP, lanjutkan di komputer."
              : "Read on your phone, continue on desktop."}
          </h1>
          <p className="hero-lead">
            {isId
              ? "Koleksi dan progres bacamu otomatis sinkron lewat akun penyimpanan sendiri, lengkap dengan rating dan diskusi per chapter."
              : "Your library and reading progress stay in sync across Android, desktop, and web using your own storage, with community ratings and chapter discussions."}
          </p>
          <div className="hero-actions">
            <a className="btn-primary btn-lg" href={variants.arm64.browser_download_url}>
              {isId ? "Unduh untuk Android" : "Download for Android"} ·{" "}
              {isNightly ? `Nightly ${feed.tag_name}` : feed.tag_name}
            </a>
            <a
              className="btn-secondary btn-lg"
              href={WEB_READER_URL}
              target="_blank"
              rel="noopener noreferrer"
            >
              {isId ? "Buka di Browser ↗" : "Open Web Reader ↗"}
            </a>
            <button type="button" className="btn-ghost btn-lg" onClick={onNavigateDocs}>
              {isId ? "Panduan Install →" : "Install Guide →"}
            </button>
          </div>
        </div>

        <div className="hero-stage">
          <div className="hero-stage-media">
            <img
              src="/assets/msync-flagship.webp"
              alt="MSync Desktop and Web Reader"
              className="hero-shot"
            />
            <div className="hero-phone-frame">
              <img
                src="/assets/msync-mobile.webp"
                alt="MSync Android"
                className="hero-phone-shot"
              />
            </div>
          </div>
        </div>
      </section>

      <section className="panel highlight-panel">
        <div className="section-head wrap-head">
          <div>
            <p className="kicker">
              {isNightly
                ? isId
                  ? "CHANNEL NIGHTLY · PREVIEW HARIAN"
                  : "NIGHTLY CHANNEL · DAILY PREVIEW"
                : "ANDROID · DESKTOP · WEB READER PWA"}
            </p>
            <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
              <h2 style={{ margin: 0 }}>{mihonHeading}</h2>
              {isNightly && <span className="badge gold">NIGHTLY</span>}
            </div>
            <p className="muted" style={{ marginTop: "6px" }}>
              {isNightly
                ? isId
                  ? 'Package ID id.glcode.mihonsync.debug — terpasang berdampingan aman dengan Mihon Sync Stable & Mihon resmi. Memakai ikon ungu-indigo berlabel NIGHTLY dan nama aplikasi "Mihon Sync Nightly" agar tidak tertukar.'
                  : 'Package ID id.glcode.mihonsync.debug — installs side-by-side safely alongside Mihon Sync Stable & official Mihon. Uses a distinct indigo-violet icon with a NIGHTLY badge and "Mihon Sync Nightly" app name so you won\'t mix them up.'
                : isId
                  ? "Package ID id.glcode.mihonsync — terpasang berdampingan aman dengan Mihon resmi (app.mihon). Android 8.0 (API 26)+."
                  : "Package ID id.glcode.mihonsync — installs side-by-side safely alongside official Mihon (app.mihon). Android 8.0 (API 26)+."}
            </p>
          </div>
          <div className="chip-group" role="tablist" aria-label="Release channel">
            <button
              type="button"
              role="tab"
              aria-selected={channel === "stable"}
              className={channel === "stable" ? "chip active" : "chip"}
              onClick={() => onChannelChange("stable")}
            >
              Stable
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={channel === "nightly"}
              className={channel === "nightly" ? "chip active" : "chip"}
              onClick={() => onChannelChange("nightly")}
            >
              Nightly
            </button>
          </div>
        </div>

        <div
          className={isNightly ? "cards-2" : "download-grid"}
          style={isNightly ? { marginTop: "14px" } : undefined}
        >
          <article className="dl-card featured">
            <span className={isNightly ? "badge gold" : "badge accent"}>
              {isNightly
                ? isId
                  ? `NIGHTLY · ${feed.tag_name}`
                  : `NIGHTLY · ${feed.tag_name}`
                : isId
                  ? "DIREKOMENDASIKAN"
                  : "RECOMMENDED"}
            </span>
            <h3>
              {isNightly
                ? `Android Nightly (${feed.tag_name} · arm64-v8a)`
                : "Android Standard (arm64-v8a)"}
            </h3>
            <p className="muted">
              {isNightly
                ? isId
                  ? "Build otomatis dari commit terbaru main (id.glcode.mihonsync.debug). Cocok untuk mencoba fitur & perbaikan paling baru tanpa mengganggu instalasi Stable."
                  : "Automated build from the latest main commit (id.glcode.mihonsync.debug). Great for testing new features & fixes side-by-side without affecting your Stable install."
                : isId
                  ? "Untuk hampir semua HP & tablet Android modern (64-bit). Kompatibel 100% ekstensi APK Mihon, Crashlytics opsional (bisa dimatikan di Pengaturan)."
                  : "For almost all modern 64-bit Android phones & tablets. Full Mihon APK extension compatibility with optional toggleable crash reporting."}
            </p>
            <div className="dl-actions">
              <a className="btn-primary" href={variants.arm64.browser_download_url}>
                {isNightly
                  ? isId
                    ? `Unduh Nightly ${feed.tag_name} (arm64-v8a)`
                    : `Download Nightly ${feed.tag_name} (arm64-v8a)`
                  : isId
                    ? "Unduh arm64-v8a APK"
                    : "Download arm64-v8a APK"}
                {variants.arm64.size ? ` (${formatBytes(variants.arm64.size)})` : ""}
              </a>
              <a className="btn-ghost" href={variants.universal.browser_download_url}>
                Universal APK
              </a>
              <a className="btn-ghost" href={variants.armeabi.browser_download_url}>
                armeabi-v7a
              </a>
            </div>
          </article>

          {isNightly ? (
            <article className="dl-card">
              <span className="badge teal">
                {isId ? "CLEAN & NO-GMS DI STABLE" : "CLEAN & NO-GMS ON STABLE"}
              </span>
              <h3>{isId ? "Butuh Varian Clean / No-GMS?" : "Need Clean / No-GMS Builds?"}</h3>
              <p className="muted">
                {isId
                  ? "Build Nightly hanya merilis varian Standard (arm64-v8a, Universal, armeabi-v7a). Untuk varian FOSS Clean atau No-GMS tanpa Google Play Services, gunakan channel Stable."
                  : "Nightly builds publish Standard APKs (arm64-v8a, Universal, armeabi-v7a). For FOSS Clean or De-Googled No-GMS builds, switch to the Stable channel."}
              </p>
              <div className="dl-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => onChannelChange("stable")}
                >
                  {isId ? "Beralih ke Stable" : "Switch to Stable"}
                </button>
                <a
                  className="btn-ghost"
                  href={feed.html_url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {isId ? `Catatan Rilis ${feed.tag_name} ↗` : `${feed.tag_name} Release Notes ↗`}
                </a>
              </div>
            </article>
          ) : (
            <>
              <article className="dl-card">
                <span className="badge teal">ZERO TELEMETRY · FOSS</span>
                <h3>Android Clean (arm64-v8a)</h3>
                <p className="muted">
                  {isId
                    ? "Nol Firebase & nol telemetri, tetap mendukung Android WebView dan plugin portabel BYOR non-APK."
                    : "Zero Firebase and zero telemetry while keeping Android WebView and portable non-APK BYOR plugins."}
                </p>
                <div className="dl-actions">
                  <a
                    className="btn-secondary"
                    href={variants.cleanArm64?.browser_download_url || feed.html_url}
                  >
                    {isId ? "Unduh Clean APK" : "Download Clean APK"}
                  </a>
                </div>
              </article>

              <article className="dl-card">
                <span className="badge gold">DE-GOOGLED · HARMONYOS</span>
                <h3>Android No-GMS (arm64-v8a)</h3>
                <p className="muted">
                  {isId
                    ? "Tanpa Google Play Services & tanpa Firebase — cocok untuk GrapheneOS, LineageOS tanpa GApps, dan perangkat Huawei."
                    : "Zero Google Play Services & zero Firebase — built for GrapheneOS, LineageOS without GApps, and Huawei devices."}
                </p>
                <div className="dl-actions">
                  <a
                    className="btn-secondary"
                    href={variants.nogmsArm64?.browser_download_url || feed.html_url}
                  >
                    {isId ? "Unduh No-GMS APK" : "Download No-GMS APK"}
                  </a>
                </div>
              </article>
            </>
          )}
        </div>

        <div className="dl-footer-links">
          <a
            className="btn-ghost"
            href={feed.html_url || `https://github.com/${MIHON_SYNC_REPO}/releases`}
            target="_blank"
            rel="noopener noreferrer"
          >
            {isId ? `Lihat ${feed.tag_name} di GitHub ↗` : `View ${feed.tag_name} on GitHub ↗`}
          </a>
          <a
            className="btn-ghost"
            href={`https://github.com/${MIHON_SYNC_REPO}/releases`}
            target="_blank"
            rel="noopener noreferrer"
          >
            {isId ? "Semua Rilis di GitHub ↗" : "All GitHub Releases ↗"}
          </a>
          <button type="button" className="btn-ghost" onClick={onNavigateDocs}>
            {isId ? "Panduan Install 5 Langkah →" : "5-Step Install Guide →"}
          </button>
        </div>
      </section>

      <section className="panel">
        <div className="section-head wrap-head">
          <div>
            <p className="kicker">
              {isId
                ? "EDISI ANDROID KEDUA · EKSPERIMENTAL"
                : "SECOND ANDROID EDITION · EXPERIMENTAL"}
            </p>
            <h2>
              {isId
                ? `MSync Android Experimental (${msyncReleases.androidTag})`
                : `MSync Android Experimental (${msyncReleases.androidTag})`}
            </h2>
            <p className="muted">
              {isId
                ? "Package ID id.glcode.msync — terpasang berdampingan aman dengan Mihon Sync di HP yang sama dan berbagi koleksi lewat GLC Cloud Sync."
                : "Package ID id.glcode.msync — installs side-by-side safely alongside Mihon Sync on the same phone and shares your library via GLC Cloud Sync."}
            </p>
          </div>
          <span className="badge accent">
            {isId
              ? "FULL (APK EXTENSIONS OPT-IN) · STORE (~2 MB)"
              : "FULL (APK EXTENSIONS OPT-IN) · STORE (~2 MB)"}
          </span>
        </div>

        <div className="cards-2" style={{ marginTop: "14px" }}>
          <article className="dl-card featured">
            <span className="badge accent">
              {isId ? "DIREKOMENDASIKAN · FULL APK" : "RECOMMENDED · FULL APK"}
            </span>
            <h3>
              {isId
                ? "MSync Android Full APK (Ekstensi APK Opt-in)"
                : "MSync Android Full APK (External APK Opt-in)"}
            </h3>
            <p className="muted">
              {isId
                ? "UI kasual ala Webtoon/Apple Books, rating & komentar chapter komunitas, unduh chapter offline + notifikasi progres native, PLUS dukungan opt-in ekstensi .apk pihak ketiga standar (install privat 1-tap atau pakai ekstensi yang sudah terpasang di HP). MSync tidak menyediakan atau berafiliasi dengan repo pihak ketiga mana pun."
                : "Casual Webtoon/Apple Books UI, community ratings & chapter comments, offline chapter downloads with native progress notifications, PLUS opt-in external .apk extension support (1-tap private install or reuse installed extensions). MSync does not provide or affiliate with any third-party repositories."}
            </p>
            <div className="dl-actions">
              <a className="btn-primary" href={msyncReleases.androidFullApkUrl}>
                {isId ? "Unduh Full APK (APK + Portable)" : "Download Full APK (APK + Portable)"}
              </a>
              <a
                className="btn-ghost"
                href="/obtainium-msync.json"
                target="_blank"
                rel="noopener noreferrer"
              >
                Obtainium Preset ↗
              </a>
              <a
                className="btn-ghost"
                href={msyncReleases.androidReleaseUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                {isId ? "Catatan Rilis ↗" : "Release Notes ↗"}
              </a>
            </div>
          </article>

          <article className="dl-card">
            <span className="badge teal">
              {isId ? "CLEAN EDITION · ZERO APK LOADER" : "CLEAN EDITION · ZERO APK LOADER"}
            </span>
            <h3>
              {isId
                ? "MSync Android Store Clean APK (~2 MB)"
                : "MSync Android Store Clean APK (~2 MB)"}
            </h3>
            <p className="muted">
              {isId
                ? "Varian paling ringan khusus Portable Plugin (.msync-src.json) & CBZ offline tanpa QUERY_ALL_PACKAGES dan tanpa dynamic DEX loader — 100% ramah kebijakan Play Store / AppGallery."
                : "Ultra-light build focused on Portable Plugins (.msync-src.json) & offline CBZ with zero QUERY_ALL_PACKAGES and zero dynamic DEX loader — 100% Play Store / AppGallery policy clean."}
            </p>
            <div className="dl-actions">
              <a className="btn-secondary" href={msyncReleases.androidStoreApkUrl}>
                {isId ? "Unduh Store Clean APK" : "Download Store Clean APK"}
              </a>
              <a
                className="btn-ghost"
                href={WEB_READER_URL}
                target="_blank"
                rel="noopener noreferrer"
              >
                {isId ? "Buka Web Reader ↗" : "Open Web Reader ↗"}
              </a>
            </div>
          </article>
        </div>
      </section>

      <section className="cards-3">
        <article className="panel">
          <p className="kicker">AUTO-UPDATE ANDROID</p>
          <h3>Obtainium 1-Click Preset</h3>
          <p className="muted">
            {isId
              ? "Impor preset JSON resmi ke aplikasi Obtainium untuk update otomatis APK bertanda tangan langsung dari GitHub Releases."
              : "Import our official JSON preset into Obtainium for automatic signed APK updates straight from GitHub Releases."}
          </p>
          <code className="code-block">{OBTAINIUM_PRESET_URL}</code>
          <div className="dl-actions">
            <button type="button" className="btn-primary" onClick={() => void copyObtainiumUrl()}>
              {copied
                ? isId
                  ? "Tersalin!"
                  : "Copied!"
                : isId
                  ? "Salin URL Preset"
                  : "Copy Preset URL"}
            </button>
            <a
              className="btn-ghost"
              href="/obtainium.json"
              target="_blank"
              rel="noopener noreferrer"
            >
              obtainium.json ↗
            </a>
          </div>
        </article>

        <article className="panel">
          <p className="kicker">IOS · IPADOS · BROWSER</p>
          <h3>MSync Web Reader (PWA)</h3>
          <p className="muted">
            {isId
              ? "Aplikasi pembaca local-first berbasis Rust WASM dengan BYOR plugins, CBZ, dan sinkronisasi 2 arah GLC Drive / WebDAV / S3. Di iOS: buka di Safari → Share → Add to Home Screen."
              : "Local-first Rust WASM manga reader with BYOR plugins, CBZ support, and 2-way GLC Drive / WebDAV / S3 sync. On iOS: open in Safari → Share → Add to Home Screen."}
          </p>
          <code className="code-block">https://msync-app.glcode.id/</code>
          <div className="dl-actions">
            <a
              className="btn-primary"
              href={WEB_READER_URL}
              target="_blank"
              rel="noopener noreferrer"
            >
              {isId ? "Buka Web Reader ↗" : "Launch Web Reader ↗"}
            </a>
          </div>
        </article>

        <article className="panel">
          <p className="kicker">LINUX · MACOS · WINDOWS</p>
          <h3>MSync Desktop (Tauri v2)</h3>
          <p className="muted">
            {isId
              ? "Klien desktop native bebas CORS untuk BYOR plugins, Suwayomi, Komga, WebDAV, dan S3 — berbagi pustaka & progres halaman yang sama dengan HP Android."
              : "CORS-free native desktop client for BYOR plugins, Suwayomi, Komga, WebDAV, and S3 — sharing the exact same library & page progress with Android."}
          </p>
          <div className="dl-actions">
            <a
              className="btn-secondary"
              href={msyncReleases.desktopReleaseUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              {isId
                ? `Unduh MSync Desktop (${msyncReleases.desktopTag}) ↗`
                : `Download MSync Desktop (${msyncReleases.desktopTag}) ↗`}
            </a>
          </div>
        </article>
      </section>

      <section className="panel">
        <h3>
          {isId ? "Transparansi Varian APK & Privasi" : "APK Variants & Privacy Transparency"}
        </h3>
        <div className="table-wrap">
          <table className="info-table">
            <thead>
              <tr>
                <th>{isId ? "Varian" : "Variant"}</th>
                <th>Google / Firebase</th>
                <th>{isId ? "Cocok Untuk" : "Best For"}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <code>standard</code>
                </td>
                <td>
                  {isId
                    ? "Crashlytics opsional (dapat dimatikan di Pengaturan)"
                    : "Optional Crashlytics (toggleable in Settings)"}
                </td>
                <td>
                  {isId
                    ? "Mayoritas pengguna Android + 100% ekstensi Mihon"
                    : "Most Android users + 100% Mihon extensions"}
                </td>
              </tr>
              <tr>
                <td>
                  <code>clean</code>
                </td>
                <td>
                  <strong>
                    {isId ? "Nol Firebase / nol telemetri" : "Zero Firebase / zero telemetry"}
                  </strong>
                </td>
                <td>
                  {isId
                    ? "Pengguna FOSS yang mengutamakan privasi penuh"
                    : "Privacy-first FOSS users wanting telemetry-free builds"}
                </td>
              </tr>
              <tr>
                <td>
                  <code>nogms</code>
                </td>
                <td>
                  <strong>{isId ? "Nol GMS & nol Firebase" : "Zero GMS & zero Firebase"}</strong>
                </td>
                <td>
                  {isId
                    ? "GrapheneOS, LineageOS tanpa GApps, HarmonyOS / Huawei"
                    : "GrapheneOS, LineageOS without GApps, HarmonyOS / Huawei"}
                </td>
              </tr>
              <tr>
                <td>
                  <code>msync-experimental</code>
                </td>
                <td>
                  <strong>
                    {isId
                      ? "Nol GMS & nol Firebase · hanya 2 izin"
                      : "Zero GMS & zero Firebase · 2 permissions only"}
                  </strong>
                </td>
                <td>
                  {isId
                    ? "Pengguna kasual yang ingin UI baru ala Webtoon/Web + plugin portabel (berdampingan dengan Mihon Sync)"
                    : "Casual readers wanting the new Webtoon/Web UI + portable plugins (installs side-by-side with Mihon Sync)"}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
