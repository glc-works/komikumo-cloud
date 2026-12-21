import { useState } from "react";
import type { Lang } from "../lib/i18n";
import {
  FALLBACK_MSYNC_RELEASES,
  FALLBACK_STABLE_FEED,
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
  stableFeed?: ReleaseFeed;
  msyncReleases?: MsyncReleaseSummary;
  onNavigateDocs: () => void;
  onNavigateChangelogs?: () => void;
}

function extractReleaseHighlights(body?: string): string[] {
  if (!body) return [];
  return body
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"))
    .map((line) => line.replace(/^[-*•]\s*/, ""))
    .filter((line) => line.length > 3)
    .slice(0, 6);
}

export function DownloadPage({
  lang,
  channel,
  onChannelChange,
  feed,
  stableFeed = FALLBACK_STABLE_FEED,
  msyncReleases = FALLBACK_MSYNC_RELEASES,
  onNavigateDocs,
  onNavigateChangelogs,
}: DownloadPageProps) {
  const [copied, setCopied] = useState(false);
  const stableVariants = pickApkVariants(stableFeed);
  const variants = pickApkVariants(feed);
  const isId = lang === "id";
  const isNightly = channel === "nightly";
  const activeFeed = isNightly ? feed : stableFeed;
  const androidHeading = isNightly
    ? `Komikumo Android Nightly ${feed.tag_name}`
    : `Komikumo Android ${stableFeed.tag_name}`;
  const releaseHighlights = extractReleaseHighlights(activeFeed.body);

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
              ? "Komikumo (sebelumnya MSync) — pembaca Manga, Manhwa, dan Manhua open-source lintas perangkat. Koleksi serta progres bacamu otomatis sinkron lewat penyimpanan sendiri, lengkap dengan rating dan diskusi per chapter."
              : "Komikumo (formerly MSync) — open-source Manga, Manhwa, and Manhua reader. Your library and reading progress stay in sync across Android, desktop, and web using your own storage, with community ratings and chapter discussions."}
          </p>
          <div className="hero-actions">
            <a className="btn-primary btn-lg" href={stableVariants.arm64.browser_download_url}>
              {isId ? "Unduh untuk Android" : "Download for Android"} · {stableFeed.tag_name}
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
              alt="Komikumo Desktop and Web Reader for Manga, Manhwa, and Manhua"
              className="hero-shot"
            />
            <div className="hero-phone-frame">
              <img
                src="/assets/msync-mobile.webp"
                alt="Komikumo Android Manga Reader"
                className="hero-phone-shot"
              />
            </div>
          </div>
        </div>
      </section>

      <section
        className="panel highlight-panel"
        aria-label={isId ? "Platform utama" : "Main platforms"}
      >
        <div className="section-head wrap-head">
          <div>
            <p className="kicker">ANDROID · DESKTOP · WEB READER PWA</p>
            <h2>{isId ? "Tiga platform utama Komikumo" : "Three main Komikumo platforms"}</h2>
            <p className="muted" style={{ marginTop: "6px" }}>
              {isId
                ? "Komikumo adalah fork independen dari Mihon. Mulai dari HP, komputer, atau browser — koleksi dan progres tetap tersinkron."
                : "Komikumo is an independent fork of Mihon. Start on Android, desktop, or the browser — your library and progress stay in sync."}
            </p>
          </div>
        </div>

        <div className="platform-grid">
          <article className="dl-card featured">
            <span className="badge accent">{isId ? "DIREKOMENDASIKAN" : "RECOMMENDED"}</span>
            <h3>Komikumo Android</h3>
            <p className="muted">
              {isId
                ? `APK Standard arm64-v8a ${stableFeed.tag_name} untuk hampir semua HP & tablet Android modern (64-bit). Package ID id.glcode.mihonsync — terpasang berdampingan aman dengan Mihon resmi (app.mihon). Android 8.0 (API 26)+.`
                : `Standard arm64-v8a APK ${stableFeed.tag_name} for almost all modern 64-bit Android phones & tablets. Package ID id.glcode.mihonsync — installs side-by-side safely alongside official Mihon (app.mihon). Android 8.0 (API 26)+.`}
            </p>
            <div className="dl-actions">
              <a className="btn-primary" href={stableVariants.arm64.browser_download_url}>
                {isId ? "Unduh arm64-v8a APK" : "Download arm64-v8a APK"}
                {stableVariants.arm64.size ? ` (${formatBytes(stableVariants.arm64.size)})` : ""}
              </a>
            </div>
          </article>

          <article className="dl-card featured">
            <span className="badge teal">LINUX · MACOS · WINDOWS</span>
            <h3>Komikumo Desktop (Tauri v2)</h3>
            <p className="muted">
              {isId
                ? "Klien desktop native bebas CORS untuk BYOR plugins, Suwayomi, Komga, WebDAV, dan S3 — berbagi pustaka & progres halaman yang sama dengan HP Android."
                : "CORS-free native desktop client for BYOR plugins, Suwayomi, Komga, WebDAV, and S3 — sharing the exact same library & page progress with Android."}
            </p>
            <div className="dl-actions">
              <a
                className="btn-primary"
                href={msyncReleases.desktopReleaseUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                {isId
                  ? `Unduh Komikumo Desktop (${msyncReleases.desktopTag}) ↗`
                  : `Download Komikumo Desktop (${msyncReleases.desktopTag}) ↗`}
              </a>
            </div>
          </article>

          <article className="dl-card featured">
            <span className="badge teal">IOS · IPADOS · BROWSER</span>
            <h3>Komikumo Web Reader (PWA)</h3>
            <p className="muted">
              {isId
                ? "Aplikasi pembaca local-first berbasis Rust WASM dengan BYOR plugins, CBZ, dan sinkronisasi 2 arah GLC Drive / WebDAV / S3. Di iOS: buka di Safari → Share → Add to Home Screen."
                : "Local-first Rust WASM manga reader with BYOR plugins, CBZ support, and 2-way GLC Drive / WebDAV / S3 sync. On iOS: open in Safari → Share → Add to Home Screen."}
            </p>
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
        </div>
      </section>

      <section className="panel" aria-label={isId ? "Varian Android" : "Android variants"}>
        <div className="section-head wrap-head">
          <div>
            <p className="kicker">
              {isNightly
                ? isId
                  ? "ANDROID · CHANNEL NIGHTLY"
                  : "ANDROID · NIGHTLY CHANNEL"
                : isId
                  ? "ANDROID · VARIAN LAIN"
                  : "ANDROID · OTHER VARIANTS"}
            </p>
            <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
              <h2 style={{ margin: 0 }}>{androidHeading}</h2>
              {isNightly && <span className="badge gold">NIGHTLY</span>}
            </div>
            <p className="muted" style={{ marginTop: "6px" }}>
              {isNightly
                ? isId
                  ? 'Package ID id.glcode.mihonsync.debug — terpasang berdampingan aman dengan Komikumo Stable & Mihon resmi. Memakai ikon ungu-indigo berlabel NIGHTLY dan nama aplikasi "Komikumo Nightly" agar tidak tertukar.'
                  : 'Package ID id.glcode.mihonsync.debug — installs side-by-side safely alongside Komikumo Stable & official Mihon. Uses a distinct indigo-violet icon with a NIGHTLY badge and "Komikumo Nightly" app name so you won\'t mix them up.'
                : isId
                  ? "Clean, No-GMS, Universal, armeabi-v7a, Nightly, dan Obtainium. Package ID id.glcode.mihonsync tetap sama."
                  : "Clean, No-GMS, Universal, armeabi-v7a, Nightly, and Obtainium. Package ID id.glcode.mihonsync stays the same."}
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

        {isNightly ? (
          <div className="cards-2" style={{ marginTop: "14px" }}>
            <article className="dl-card secondary">
              <span className="badge gold">{`NIGHTLY · ${feed.tag_name}`}</span>
              <h3>{`Android Nightly (${feed.tag_name} · arm64-v8a)`}</h3>
              <p className="muted">
                {isId
                  ? "Build otomatis dari commit terbaru main (id.glcode.mihonsync.debug). Cocok untuk mencoba fitur & perbaikan paling baru tanpa mengganggu instalasi Stable."
                  : "Automated build from the latest main commit (id.glcode.mihonsync.debug). Great for testing new features & fixes side-by-side without affecting your Stable install."}
              </p>
              <div className="dl-actions">
                <a className="btn-secondary" href={variants.arm64.browser_download_url}>
                  {isId
                    ? `Unduh Nightly ${feed.tag_name} (arm64-v8a)`
                    : `Download Nightly ${feed.tag_name} (arm64-v8a)`}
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

            <article className="dl-card secondary">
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
          </div>
        ) : (
          <div className="download-grid">
            <article className="dl-card secondary">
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
                  href={stableVariants.cleanArm64?.browser_download_url || stableFeed.html_url}
                >
                  {isId ? "Unduh Clean APK" : "Download Clean APK"}
                </a>
              </div>
            </article>

            <article className="dl-card secondary">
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
                  href={stableVariants.nogmsArm64?.browser_download_url || stableFeed.html_url}
                >
                  {isId ? "Unduh No-GMS APK" : "Download No-GMS APK"}
                </a>
              </div>
            </article>

            <article className="dl-card secondary">
              <span className="badge teal">{isId ? "ARSITEKTUR LAIN" : "OTHER ARCHITECTURES"}</span>
              <h3>{isId ? "Universal & 32-bit" : "Universal & 32-bit"}</h3>
              <p className="muted">
                {isId
                  ? "Universal APK untuk semua arsitektur, atau armeabi-v7a untuk perangkat Android 32-bit yang lebih lama."
                  : "Universal APK for every architecture, or armeabi-v7a for older 32-bit Android devices."}
              </p>
              <div className="dl-actions">
                <a className="btn-secondary" href={stableVariants.universal.browser_download_url}>
                  Universal APK
                </a>
                <a className="btn-ghost" href={stableVariants.armeabi.browser_download_url}>
                  armeabi-v7a
                </a>
              </div>
            </article>
          </div>
        )}

        <article className="dl-card secondary obtainium-card">
          <p className="kicker">AUTO-UPDATE ANDROID</p>
          <h3>Obtainium 1-Click Preset</h3>
          <p className="muted">
            {isId
              ? "Impor preset JSON resmi ke aplikasi Obtainium untuk update otomatis APK bertanda tangan langsung dari GitHub Releases."
              : "Import our official JSON preset into Obtainium for automatic signed APK updates straight from GitHub Releases."}
          </p>
          <code className="code-block">{OBTAINIUM_PRESET_URL}</code>
          <div className="dl-actions">
            <button type="button" className="btn-secondary" onClick={() => void copyObtainiumUrl()}>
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

        {releaseHighlights.length > 0 && (
          <div className="release-highlights-box">
            <div className="section-head wrap-head" style={{ marginBottom: "8px" }}>
              <div>
                <p className="kicker" style={{ margin: 0 }}>
                  {isId
                    ? `APA YANG BARU DI ${activeFeed.tag_name}`
                    : `WHAT'S NEW IN ${activeFeed.tag_name}`}
                </p>
              </div>
              {onNavigateChangelogs && (
                <button type="button" className="link-inline" onClick={onNavigateChangelogs}>
                  {isId ? "Semua Changelog →" : "Full Changelogs →"}
                </button>
              )}
            </div>
            <ul className="changelog-bullets" style={{ margin: 0 }}>
              {releaseHighlights.map((line, idx) => (
                <li key={idx}>{line}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="dl-footer-links">
          <a
            className="btn-ghost"
            href={
              (isNightly ? feed.html_url : stableFeed.html_url) ||
              `https://github.com/${MIHON_SYNC_REPO}/releases`
            }
            target="_blank"
            rel="noopener noreferrer"
          >
            {isId
              ? `Lihat ${isNightly ? feed.tag_name : stableFeed.tag_name} di GitHub ↗`
              : `View ${isNightly ? feed.tag_name : stableFeed.tag_name} on GitHub ↗`}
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
            {isId ? "Pusat Bantuan & Panduan →" : "Help Center & Guides →"}
          </button>
        </div>
      </section>

      <section className="panel" aria-label="Komikumo Exp">
        <div className="section-head wrap-head">
          <div>
            <p className="kicker">
              {isId
                ? "EDISI ANDROID KEDUA · EKSPERIMENTAL"
                : "SECOND ANDROID EDITION · EXPERIMENTAL"}
            </p>
            <h2>{`Komikumo Exp (${msyncReleases.androidTag})`}</h2>
            <p className="muted">
              {isId
                ? "Package ID id.glcode.msync — terpasang berdampingan aman dengan Komikumo di HP yang sama dan berbagi koleksi lewat GLC Cloud Sync."
                : "Package ID id.glcode.msync — installs side-by-side safely alongside Komikumo on the same phone and shares your library via GLC Cloud Sync."}
            </p>
          </div>
          <span className="badge gold">
            {isId
              ? "FULL (APK EXTENSIONS OPT-IN) · STORE (~2 MB)"
              : "FULL (APK EXTENSIONS OPT-IN) · STORE (~2 MB)"}
          </span>
        </div>

        <div className="cards-2" style={{ marginTop: "14px" }}>
          <article className="dl-card secondary">
            <span className="badge gold">
              {isId ? "FULL APK · EKSPERIMENTAL" : "FULL APK · EXPERIMENTAL"}
            </span>
            <h3>
              {isId
                ? "Komikumo Exp Full APK (Ekstensi APK Opt-in)"
                : "Komikumo Exp Full APK (External APK Opt-in)"}
            </h3>
            <p className="muted">
              {isId
                ? "UI kasual ala Webtoon/Apple Books, rating & komentar chapter komunitas, unduh chapter offline + notifikasi progres native, PLUS dukungan opt-in ekstensi .apk pihak ketiga standar (install privat 1-tap atau pakai ekstensi yang sudah terpasang di HP). Komikumo tidak menyediakan atau berafiliasi dengan repo pihak ketiga mana pun."
                : "Casual Webtoon/Apple Books UI, community ratings & chapter comments, offline chapter downloads with native progress notifications, PLUS opt-in external .apk extension support (1-tap private install or reuse installed extensions). Komikumo does not provide or affiliate with any third-party repositories."}
            </p>
            <div className="dl-actions">
              <a className="btn-secondary" href={msyncReleases.androidFullApkUrl}>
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

          <article className="dl-card secondary">
            <span className="badge teal">
              {isId ? "CLEAN EDITION · ZERO APK LOADER" : "CLEAN EDITION · ZERO APK LOADER"}
            </span>
            <h3>
              {isId
                ? "Komikumo Exp Store Clean APK (~2 MB)"
                : "Komikumo Exp Store Clean APK (~2 MB)"}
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
                  <code>msync-exp</code>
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
                    ? "Pengguna kasual yang ingin UI baru ala Webtoon/Web + plugin portabel (berdampingan dengan Komikumo)"
                    : "Casual readers wanting the new Webtoon/Web UI + portable plugins (installs side-by-side with Komikumo)"}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
