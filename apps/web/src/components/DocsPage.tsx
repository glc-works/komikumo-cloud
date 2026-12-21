import { useEffect, useMemo, useState } from "react";
import { HELP_TOPICS, isHelpTopicId, type HelpTopicId } from "../lib/helpTopics";
import type { Lang } from "../lib/i18n";
import { WEB_READER_URL } from "../lib/releases";

interface DocsPageProps {
  lang: Lang;
  initialTopic?: HelpTopicId | null;
  onNavigateDownload: () => void;
  onNavigateFaq?: () => void;
}

export function DocsPage({
  lang,
  initialTopic = null,
  onNavigateDownload,
  onNavigateFaq,
}: DocsPageProps) {
  const isId = lang === "id";
  const [activeTopic, setActiveTopic] = useState<HelpTopicId>(() => {
    if (initialTopic && isHelpTopicId(initialTopic)) return initialTopic;
    const hash = typeof window !== "undefined" ? window.location.hash.replace(/^#/, "") : "";
    return isHelpTopicId(hash) ? hash : "getting-started";
  });
  const [filterQuery, setFilterQuery] = useState("");

  useEffect(() => {
    if (initialTopic && isHelpTopicId(initialTopic)) {
      setActiveTopic(initialTopic);
    }
  }, [initialTopic]);

  const filteredTopics = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    if (!q) return HELP_TOPICS;
    return HELP_TOPICS.filter((topic) => {
      const hay = [
        topic.titleId,
        topic.titleEn,
        topic.summaryId,
        topic.summaryEn,
        ...topic.keywords,
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [filterQuery]);

  const currentIdx = HELP_TOPICS.findIndex((t) => t.id === activeTopic);
  const prevTopic = currentIdx > 0 ? HELP_TOPICS[currentIdx - 1] : null;
  const nextTopic =
    currentIdx >= 0 && currentIdx < HELP_TOPICS.length - 1 ? HELP_TOPICS[currentIdx + 1] : null;

  function selectTopic(id: HelpTopicId) {
    setActiveTopic(id);
    if (typeof window !== "undefined") {
      try {
        window.history.replaceState(null, "", `#${id}`);
      } catch {
        // Ignore history restriction in embedded environments
      }
    }
  }

  return (
    <div className="docs-shell">
      <aside className="docs-sidebar panel" aria-label={isId ? "Navigasi panduan" : "Help topics"}>
        <p className="kicker">{isId ? "PUSAT BANTUAN" : "HELP CENTER"}</p>
        <input
          type="search"
          className="docs-search-input"
          value={filterQuery}
          onChange={(e) => setFilterQuery(e.target.value)}
          placeholder={
            isId
              ? "Cari topik (cloudflare, sync, vault…)"
              : "Filter topics (cloudflare, sync, vault…)"
          }
          aria-label={isId ? "Cari topik panduan" : "Filter help topics"}
        />
        <nav className="docs-nav-list" role="tablist" aria-orientation="vertical">
          {filteredTopics.length === 0 ? (
            <p className="muted" style={{ fontSize: "0.85rem", margin: "8px 4px" }}>
              {isId ? "Tidak ada topik yang cocok." : "No matching topics."}
            </p>
          ) : (
            filteredTopics.map((topic) => {
              const selected = topic.id === activeTopic;
              return (
                <button
                  key={topic.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  className={selected ? "docs-nav-btn active" : "docs-nav-btn"}
                  onClick={() => selectTopic(topic.id)}
                >
                  <span className="docs-nav-kicker">{isId ? topic.kickerId : topic.kickerEn}</span>
                  <span className="docs-nav-title">{isId ? topic.titleId : topic.titleEn}</span>
                </button>
              );
            })
          )}
        </nav>

        <div className="docs-sidebar-footer">
          <button type="button" className="btn-primary btn-sm" onClick={onNavigateDownload}>
            {isId ? "Halaman Unduh →" : "Downloads →"}
          </button>
          {onNavigateFaq && (
            <button type="button" className="btn-ghost btn-sm" onClick={onNavigateFaq}>
              {isId ? "FAQ & Hak Cipta" : "FAQ & Copyright"}
            </button>
          )}
        </div>
      </aside>

      <div className="page-stack docs-main" id={activeTopic}>
        {activeTopic === "getting-started" && (
          <>
            <section className="panel highlight-panel" id="guide">
              <p className="kicker">{isId ? "MULAI CEPAT" : "GETTING STARTED"}</p>
              <h2>
                {isId
                  ? "Install Aplikasi & Pilih Perangkat yang Tepat"
                  : "Install the App & Choose the Right Edition"}
              </h2>
              <p className="muted">
                {isId
                  ? "Komikumo berasal dari akarnya sebagai fork independen Mihon dengan sinkronisasi lintas perangkat (Sync) sebagai fitur utamanya — dengan huruf M yang juga melambangkan Manga, Manhwa, Manhua, dan komik. Package ID dan cadangan .tachibk tetap kompatibel untuk migrasi."
                  : "Komikumo comes from its origin as an independent fork of Mihon built around multi-device Sync as its core feature — with M also standing for Manga, Manhwa, Manhua, and comics. Package IDs and .tachibk backups stay compatible for migration."}
              </p>
              <div className="cards-3" style={{ marginTop: "14px" }}>
                <div className="guide-tip-card">
                  <span className="badge accent">ANDROID · UTAMA</span>
                  <strong>Komikumo Android</strong>
                  <p className="muted">
                    {isId
                      ? "Pilihan utama di HP/tablet Android (package ID id.glcode.mihonsync). Mendukung penuh ekstensi Mihon, plugin portabel, Private Vault, dan Cloud Sync."
                      : "Primary choice for Android phones & tablets (package ID id.glcode.mihonsync). Full Mihon extension compatibility, portable plugins, Private Vault, and Cloud Sync."}
                  </p>
                </div>
                <div className="guide-tip-card">
                  <span className="badge teal">PC · MAC · LINUX · EXP</span>
                  <strong>Komikumo Desktop &amp; Komikumo Exp</strong>
                  <p className="muted">
                    {isId
                      ? "Klien desktop native (Windows, macOS, Linux) serta edisi kedua Komikumo Exp Android (id.glcode.msync) yang sinkron dua arah."
                      : "Native desktop client (Windows, macOS, Linux) plus the secondary Komikumo Exp Android edition (id.glcode.msync) syncing two-way."}
                  </p>
                </div>
                <div className="guide-tip-card">
                  <span className="badge gold">IPHONE · IPAD · BROWSER</span>
                  <strong>Komikumo Web Reader (PWA)</strong>
                  <p className="muted">
                    {isId
                      ? "Tanpa App Store — buka msync-app.glcode.id di Safari lalu pilih Share → Add to Home Screen."
                      : "No App Store needed — open msync-app.glcode.id in Safari and choose Share → Add to Home Screen."}
                  </p>
                </div>
              </div>
            </section>

            <section className="panel">
              <p className="kicker">
                {isId ? "LANGKAH INSTALASI ANDROID" : "ANDROID INSTALL STEPS"}
              </p>
              <h3>
                {isId ? "Cara Pasang APK di HP Android" : "How to Install the APK on Android"}
              </h3>
              <ol className="steps-list">
                <li>
                  <strong>
                    {isId ? "Unduh varian arm64-v8a:" : "Download the arm64-v8a build:"}
                  </strong>{" "}
                  {isId
                    ? "Buka halaman Unduh lalu pilih tombol utama arm64-v8a (cocok untuk 99% HP Android modern). Pakai Universal APK hanya jika HP lama gagal memasang."
                    : "Open Downloads and pick the main arm64-v8a APK (fits 99% of modern Android phones). Use Universal APK only on older 32-bit devices."}{" "}
                  <button type="button" className="link-inline" onClick={onNavigateDownload}>
                    {isId ? "Buka halaman Unduh →" : "Open Downloads →"}
                  </button>
                </li>
                <li>
                  <strong>
                    {isId
                      ? "Izinkan pemasangan aplikasi tidak dikenal:"
                      : "Allow installing unknown apps:"}
                  </strong>{" "}
                  {isId
                    ? "Buka file .apk yang selesai diunduh. Jika Android menampilkan peringatan keamanan, ketuk Pengaturan lalu aktifkan izin pemasangan untuk Chrome / File Manager."
                    : "Tap the downloaded .apk file. If Android prompts for permission, open Settings and enable 'Allow from this source' for your browser or file manager."}
                </li>
                <li>
                  <strong>
                    {isId
                      ? "Aman berdampingan dengan Mihon resmi:"
                      : "Installs cleanly side-by-side:"}
                  </strong>{" "}
                  {isId
                    ? "Komikumo Android memakai package ID id.glcode.mihonsync (Nightly: id.glcode.mihonsync.debug), sehingga tidak menimpa Mihon resmi (app.mihon) ataupun Komikumo Exp (id.glcode.msync)."
                    : "Komikumo Android uses package ID id.glcode.mihonsync (Nightly: id.glcode.mihonsync.debug), so it never overwrites official Mihon (app.mihon) or Komikumo Exp (id.glcode.msync)."}
                </li>
                <li>
                  <strong>{isId ? "Untuk iPhone / iPad:" : "On iPhone / iPad:"}</strong>{" "}
                  {isId ? "Buka " : "Open "}
                  <a href={WEB_READER_URL} target="_blank" rel="noopener noreferrer">
                    msync-app.glcode.id ↗
                  </a>{" "}
                  {isId
                    ? "di Safari → ketuk tombol Share → pilih Add to Home Screen."
                    : "in Safari → tap Share → select Add to Home Screen."}
                </li>
              </ol>
            </section>
          </>
        )}

        {activeTopic === "sources-byor" && (
          <>
            <section className="panel highlight-panel">
              <p className="kicker">BRING YOUR OWN REPO (BYOR)</p>
              <h2>
                {isId
                  ? "Kenapa Aplikasi Kosong di Awal & Cara Kerja Sumber Bacaan"
                  : "Why the App Starts Empty & How Reading Sources Work"}
              </h2>
              <p className="muted">
                {isId
                  ? "Komikumo adalah pembaca netral yang tidak menyertakan, menghosting, maupun merekomendasikan sumber komik pihak ketiga mana pun. Kamu bebas membawa sumber sendiri — baik file lokal (.cbz/.zip), server pribadi (Suwayomi/Komga), karya orisinal Komikumo Creators, maupun URL repositori milikmu sendiri."
                  : "Komikumo is a neutral reader that ships with zero bundled third-party sources and does not host, provide, or endorse external content repositories. You bring your own sources — local archives (.cbz/.zip), self-hosted servers (Suwayomi/Komga), original Komikumo Creators works, or your own repository URLs."}
              </p>
            </section>

            <div className="cards-2">
              <section className="panel">
                <p className="kicker">
                  {isId ? "REPO EKSTENSI & PLUGIN" : "EXTENSION & PLUGIN REPOS"}
                </p>
                <h3>
                  {isId
                    ? "Menambah URL Repo di Pengaturan (Format Standar)"
                    : "Adding a Repository URL in Settings"}
                </h3>
                <ol className="steps-list">
                  <li>
                    <strong>{isId ? "Di Komikumo Android:" : "In Komikumo Android:"}</strong>{" "}
                    {isId
                      ? "Masuk Lainnya → Pengaturan → Jelajah → Repo ekstensi → ketuk Tambah, lalu masukkan URL indeks repo milikmu:"
                      : "Open More → Settings → Browse → Extension repos → tap Add, and enter your own repository index URL:"}
                    <ul className="guide-sublist">
                      <li>
                        <code>https://example.com/index.min.json</code> —{" "}
                        {isId
                          ? "Format standar repo ekstensi APK Mihon."
                          : "Standard Mihon APK extension repo format."}
                      </li>
                      <li>
                        <code>https://example.com/index.json</code> —{" "}
                        {isId
                          ? "Format plugin Non-APK / Portable (langsung jalan tanpa install APK terpisah)."
                          : "Non-APK / Portable plugin index format (runs without separate APK installs)."}
                      </li>
                    </ul>
                  </li>
                  <li>
                    <strong>{isId ? "Refresh & Pasang:" : "Refresh & Install:"}</strong>{" "}
                    {isId
                      ? "Buka tab Jelajah → Ekstensi, tarik layar ke bawah untuk menyegarkan daftar, lalu ketuk Pasang. Jika muncul label Tidak Dipercaya (Untrusted), ketuk item tersebut lalu pilih Percayai (Trust)."
                      : "Open Browse → Extensions, pull down to refresh, and tap Install. If an installed APK shows Untrusted, tap it and confirm Trust."}
                  </li>
                  <li>
                    <strong>
                      {isId
                        ? "Di Komikumo Desktop / Web / Komikumo Exp:"
                        : "In Komikumo Desktop / Web / Komikumo Exp:"}
                    </strong>{" "}
                    {isId
                      ? "Buka tab Browse → Portable Plugins untuk menempel URL index.json (berjalan di semua platform termasuk PC & iOS). Khusus Komikumo Exp Full APK, tersedia juga panel Android APK Extensions."
                      : "Open Browse → Portable Plugins to add an index.json repo (runs across Android, Desktop, Web, and iOS). Komikumo Exp Full APK also includes an opt-in Android APK Extensions panel."}
                  </li>
                </ol>
              </section>

              <section className="panel">
                <p className="kicker">
                  {isId ? "FILE LOKAL & SELF-HOSTED" : "LOCAL SOURCE & SELF-HOSTED"}
                </p>
                <h3>
                  {isId
                    ? "Baca Arsip Lokal (.cbz) atau Server Pribadi"
                    : "Read Local Archives (.cbz) or Self-Hosted Servers"}
                </h3>
                <ol className="steps-list">
                  <li>
                    <strong>
                      {isId
                        ? "Local Source (Komikumo Android):"
                        : "Local Source (Komikumo Android):"}
                    </strong>{" "}
                    {isId
                      ? "Simpan folder seri berisi file .cbz / .zip / gambar di dalam folder local/ pada direktori penyimpanan Komikumo (Pengaturan → Data & penyimpanan). Metadata ComicInfo.xml dibaca otomatis."
                      : "Place series folders containing .cbz / .zip / image files inside the local/ folder of your Komikumo storage directory (Settings → Data and storage). ComicInfo.xml metadata is parsed automatically."}
                  </li>
                  <li>
                    <strong>
                      {isId ? "Impor CBZ di Desktop & Web:" : "Import CBZ on Desktop & Web:"}
                    </strong>{" "}
                    {isId
                      ? "Buka tab Browse → Local Archives untuk langsung membuka arsip .cbz/.zip offline di HP, Desktop, maupun Browser tanpa upload ke server mana pun."
                      : "Open Browse → Local Archives to read offline .cbz/.zip archives directly on Android, Desktop, or Browser without uploading files anywhere."}
                  </li>
                  <li>
                    <strong>Suwayomi / Komga / Kavita:</strong>{" "}
                    {isId
                      ? "Jika kamu menjalankan server komik sendiri di rumah/NAS, hubungkan URL server pribadi tersebut langsung dari tab Browse."
                      : "If you self-host your own library on a home server or NAS, connect your server URL directly from the Browse tab."}
                  </li>
                </ol>
              </section>
            </div>
          </>
        )}

        {activeTopic === "sync-cloud" && (
          <>
            <section className="panel highlight-panel">
              <p className="kicker">ZERO-SERVER CLOUD SYNC</p>
              <h2>
                {isId
                  ? "Sinkronisasi Lintas Perangkat & Migrasi dari Mihon"
                  : "Multi-Device Sync & Migrating from Official Mihon"}
              </h2>
              <ol className="steps-list">
                <li>
                  <strong>
                    {isId ? "Pilih penyimpanan sync milikmu:" : "Choose your own sync storage:"}
                  </strong>{" "}
                  {isId
                    ? "Buka Lainnya → Akun GLC untuk memakai GLC ID gratis 500 MB (1-tap, tanpa kartu kredit), atau sambungkan WebDAV (Nextcloud/Koofr/NAS) maupun S3-compatible (Cloudflare R2, MinIO, Backblaze B2)."
                    : "Open More → GLC Account to use a free 500 MB GLC ID (1-tap, no credit card), or connect your own WebDAV (Nextcloud/Koofr/NAS) or S3-compatible bucket (Cloudflare R2, MinIO, Backblaze B2)."}
                </li>
                <li>
                  <strong>
                    {isId
                      ? "Pulihkan backup Mihon (.tachibk):"
                      : "Restore official Mihon backup (.tachibk):"}
                  </strong>{" "}
                  {isId
                    ? "Di Mihon resmi buka Pengaturan → Data & penyimpanan → Buat cadangan. Lalu di Komikumo Android buka Pengaturan → Data & penyimpanan → Pulihkan cadangan."
                    : "In official Mihon go to Settings → Data and storage → Create backup. Then in Komikumo Android open Settings → Data and storage → Restore backup."}
                </li>
                <li>
                  <strong>
                    {isId ? "Login di perangkat kedua:" : "Sign in on your second device:"}
                  </strong>{" "}
                  {isId
                    ? "Gunakan akun/storage yang sama di tablet Android, Komikumo Desktop, atau "
                    : "Sign in with the same storage on an Android tablet, Komikumo Desktop, or "}
                  <a href={WEB_READER_URL} target="_blank" rel="noopener noreferrer">
                    Komikumo Web Reader ↗
                  </a>
                  {isId
                    ? ". Setiap perangkat menulis delta gzipped (< 2 KB) ke foldernya sendiri sehingga hemat kuota dan bebas konflik."
                    : ". Each peer writes gzipped deltas (< 2 KB) to its own device folder so sync stays fast, bandwidth-friendly, and conflict-free."}
                </li>
              </ol>
            </section>

            <section className="panel" id="migrate">
              <p className="kicker">SMOOTH SOURCE MIGRATION</p>
              <h3>
                {isId ? "Migrasi Sumber Tanpa Kehilangan Progres" : "Lossless Source Migration"}
              </h3>
              <p className="muted">
                {isId
                  ? "Komikumo memindahkan riwayat baca, posisi halaman tengah bab (last_page_read), bookmark, dan tanggal fetch sekaligus — lengkap dengan pencocokan judul bab non-standar serta event MANGA_MIGRATED agar judul lama tidak bangkit kembali sebagai zombie di perangkat lain."
                  : "Komikumo migrates reading history, mid-chapter last_page_read, bookmarks, and fetch dates together — with fallback matching for unnumbered chapters and atomic MANGA_MIGRATED tombstones so old entries never resurrect as zombies on peer devices."}
              </p>
            </section>
          </>
        )}

        {activeTopic === "profiles-vault" && (
          <section className="panel highlight-panel" id="privacy">
            <p className="kicker">
              {isId ? "ISOLASI PROFIL & ENKRIPSI E2E" : "PROFILE ISOLATION & E2E"}
            </p>
            <h2>
              {isId
                ? "Multi-Profile, Kategori & Private Vault (.mse2)"
                : "Multi-Profile, Categories & Private Vault (.mse2)"}
            </h2>
            <ol className="steps-list">
              <li>
                <strong>{isId ? "Buat profil terpisah:" : "Create isolated profiles:"}</strong>{" "}
                {isId
                  ? "Masuk Lainnya → Profil (Profiles) untuk membuat profil kedua dengan daftar kategori, pustaka, riwayat baca, dan statistik baca sendiri."
                  : "Open More → Profiles to create separate profiles with their own categories, library shelf, reading history, and reading statistics."}
              </li>
              <li>
                <strong>
                  {isId ? "Pasang kategori ke profil yang tepat:" : "Attach categories explicitly:"}
                </strong>{" "}
                {isId
                  ? "Saat menambah kategori baru di menu Edit kategori, Komikumo kini selalu menanyakan profil pemilik kategori tersebut (Main atau profil kustommu) agar tidak bercampur antar profil."
                  : "When adding a new category under Edit categories, Komikumo asks which profile should own it so categories never leak across profiles."}
              </li>
              <li>
                <strong>
                  {isId
                    ? "Stealth PIN & Enkripsi Ujung-ke-Ujung (.mse2):"
                    : "Stealth PIN & End-to-End Encryption (.mse2):"}
                </strong>{" "}
                {isId
                  ? "Aktifkan mode tersembunyi + PIN dan passphrase E2E (Argon2id + AES-256-GCM) untuk Private Vault. Profil vault otomatis terkunci saat aplikasi ke background dan tidak pernah mengirim judul/genre ke katalog publik msync.glcode.id."
                  : "Enable hidden mode + PIN and an E2E passphrase (Argon2id + AES-256-GCM) for Private Vaults. Vault profiles auto-lock in the background and never send titles or genres to the public msync.glcode.id catalog."}
              </li>
            </ol>
          </section>
        )}

        {activeTopic === "troubleshooting" && (
          <section className="panel highlight-panel">
            <p className="kicker">{isId ? "DIAGNOSIS MANDIRI" : "SELF-DIAGNOSIS CHECKLIST"}</p>
            <h2>
              {isId ? "Solusi Masalah yang Paling Sering Terjadi" : "Common Issues & Quick Fixes"}
            </h2>
            <div className="cards-2" style={{ marginTop: "14px" }}>
              <div className="guide-tip-card">
                <strong>
                  {isId
                    ? "1. Daftar ekstensi masih kosong setelah menambah repo"
                    : "1. Extensions list stays empty after adding a repo"}
                </strong>
                <p className="muted">
                  {isId
                    ? "Buka tab Jelajah → Ekstensi lalu tarik layar ke bawah (pull to refresh). Jika masih kosong, ketuk ikon Filter di pojok kanan atas dan pastikan bahasa yang kamu cari (misal Bahasa Indonesia / English) sudah dicentang."
                    : "Open Browse → Extensions and pull down to refresh. If still empty, tap the top-right Filter icon and ensure your preferred languages (e.g. English / Indonesian) are enabled."}
                </p>
              </div>
              <div className="guide-tip-card">
                <strong>
                  {isId
                    ? "2. Ekstensi terpasang tapi berstatus 'Tidak Dipercaya / Untrusted'"
                    : "2. Installed extension shows 'Untrusted'"}
                </strong>
                <p className="muted">
                  {isId
                    ? "Ketuk ekstensi tersebut di tab Ekstensi lalu pilih Percayai (Trust). Ini adalah pengaman standar agar kode ekstensi tidak berjalan sebelum kamu setujui."
                    : "Tap the extension in the Extensions tab and confirm Trust. This security check ensures third-party extensions never execute before you approve them."}
                </p>
              </div>
              <div className="guide-tip-card">
                <strong>
                  {isId
                    ? "3. Sumber error HTTP 403 / kena Cloudflare / halaman tidak muat"
                    : "3. Source shows HTTP 403 / Cloudflare check / blank pages"}
                </strong>
                <p className="muted">
                  {isId
                    ? "Ketuk ikon bola dunia (WebView) di pojok kanan atas halaman sumber atau judul, selesaikan verifikasi satu kali, lalu kembali dan refresh. Jika masih berulang, coba Pengaturan → Lanjutan → Hapus cookie / cache atau aktifkan DNS over HTTPS."
                    : "Tap the globe icon (WebView) at the top right of the source or title screen, pass verification once, then return and refresh. If it persists, try Settings → Advanced → Clear cookies / cache or enable DNS over HTTPS."}
                </p>
              </div>
              <div className="guide-tip-card">
                <strong>
                  {isId
                    ? "4. Install ekstensi stuck di status 'Pending'"
                    : "4. Extension install stuck on 'Pending'"}
                </strong>
                <p className="muted">
                  {isId
                    ? "Buka Pengaturan → Lanjutan (Advanced) → gulir ke bagian Ekstensi → Installer, lalu ganti metode installer (PackageInstaller / Legacy / Shizuku) dan coba pasang ulang."
                    : "Open Settings → Advanced → Extensions → Installer, switch the installer backend (PackageInstaller / Legacy / Shizuku), and retry."}
                </p>
              </div>
              <div className="guide-tip-card">
                <strong>
                  {isId
                    ? "5. Halaman komik unduhan muncul di Galeri foto HP"
                    : "5. Downloaded pages appear in your phone photo gallery"}
                </strong>
                <p className="muted">
                  {isId
                    ? "Aplikasi membuat file .nomedia secara otomatis, namun beberapa HP tetap memindai folder lama. Pastikan ada file kosong bernama .nomedia di dalam folder downloads atau local milikmu."
                    : "The app creates a .nomedia file automatically, though some OEM galleries ignore existing folders. Place an empty file named .nomedia inside your downloads or local directory."}
                </p>
              </div>
              <div className="guide-tip-card">
                <strong>
                  {isId
                    ? "6. Salah masuk akun saat pakai banyak akun GLC ID"
                    : "6. Signed into the wrong GLC ID account"}
                </strong>
                <p className="muted">
                  {isId
                    ? "Mulai versi terbaru, tombol Masuk GLC ID selalu menampilkan layar pemilihan akun (prompt=login) di Web, Android, dan Desktop. Di Web Hub kamu juga bisa klik menu akun pojok kanan atas → Switch GLC ID Account."
                    : "On the latest versions, GLC ID Sign In always prompts you to pick an account (prompt=login) across Web, Android, and Desktop. On the Web Hub you can also use Account menu → Switch GLC ID Account."}
                </p>
              </div>
            </div>
          </section>
        )}

        {activeTopic === "forking" && (
          <section className="panel highlight-panel">
            <p className="kicker">OPEN ARCHITECTURE · FORKING</p>
            <h2>
              {isId
                ? "Membangun Fork Sendiri & Verifikasi App Links"
                : "Self-Building & Verified App Links"}
            </h2>
            <p className="muted">
              {isId
                ? "WebDAV, S3, dan Private Vault bekerja tanpa konfigurasi tambahan pada build self-signed. Untuk mengaktifkan Sign in with GLC di fork buatanmu, daftarkan aplikasi PKCE gratis di account.glcode.id/developer (otomatis ter-sandbox ke folder drive.app miliknya sendiri)."
                : "Custom WebDAV, S3, and Private Vault work out-of-the-box on self-signed builds. To enable Sign in with GLC in your own fork, register a free PKCE app at account.glcode.id/developer (automatically sandboxed to its own drive.app folder)."}
            </p>
            <div className="dl-actions">
              <a
                className="btn-ghost"
                href="https://github.com/glc-works/komikumo-android/blob/main/docs/FORKING.md"
                target="_blank"
                rel="noopener noreferrer"
              >
                docs/FORKING.md ↗
              </a>
              <a
                className="btn-ghost"
                href="/.well-known/assetlinks.json"
                target="_blank"
                rel="noopener noreferrer"
              >
                /.well-known/assetlinks.json ↗
              </a>
            </div>
          </section>
        )}

        <div className="docs-pager">
          {prevTopic ? (
            <button type="button" className="btn-ghost" onClick={() => selectTopic(prevTopic.id)}>
              ← {isId ? prevTopic.titleId : prevTopic.titleEn}
            </button>
          ) : (
            <span />
          )}
          {nextTopic && (
            <button
              type="button"
              className="btn-secondary"
              onClick={() => selectTopic(nextTopic.id)}
            >
              {isId ? nextTopic.titleId : nextTopic.titleEn} →
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
