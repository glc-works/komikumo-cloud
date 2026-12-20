import type { Lang } from "../lib/i18n";
import { WEB_READER_URL } from "../lib/releases";

interface DocsPageProps {
  lang: Lang;
  onNavigateDownload: () => void;
}

export function DocsPage({ lang, onNavigateDownload }: DocsPageProps) {
  const isId = lang === "id";

  return (
    <div className="page-stack">
      <section className="panel" id="guide">
        <p className="kicker">{isId ? "MULAI CEPAT · 5 LANGKAH" : "QUICK START · 5 STEPS"}</p>
        <h2>{isId ? "Cara Pasang & Sinkronisasi MSync" : "Install & Sync MSync"}</h2>
        <p className="muted" style={{ marginBottom: "14px" }}>
          {isId
            ? "MSync berasal dari akarnya sebagai fork independen Mihon dengan sinkronisasi lintas perangkat (Sync) sebagai fitur utamanya — dengan huruf M yang juga melambangkan Manga, Manhwa, Manhua, dan komik. Package ID dan cadangan .tachibk tetap kompatibel untuk migrasi."
            : "MSync comes from its origin as an independent fork of Mihon built around multi-device Sync as its core feature — with M also standing for Manga, Manhwa, Manhua, and comics. Package IDs and .tachibk backups stay compatible for migration."}
        </p>
        <ol className="steps-list">
          <li>
            <strong>{isId ? "Unduh & pasang APK:" : "Download & install the APK:"}</strong>{" "}
            {isId
              ? "Pasang varian standard (arm64-v8a), clean, atau nogms. Package ID id.glcode.mihonsync aman dipasang berdampingan dengan Mihon resmi."
              : "Install the standard (arm64-v8a), clean, or nogms APK. Package ID id.glcode.mihonsync installs cleanly side-by-side with official Mihon."}{" "}
            <button type="button" className="link-inline" onClick={onNavigateDownload}>
              {isId ? "Buka halaman Unduh →" : "Open Downloads →"}
            </button>{" "}
            {isId
              ? "Edisi kedua MSync Exp (package ID id.glcode.msync) tersedia di halaman yang sama sebagai unduhan sekunder."
              : "The second edition, MSync Exp (package ID id.glcode.msync), is listed on the same page as a secondary download."}
          </li>
          <li>
            <strong>
              {isId ? "Pilih penyimpanan sync milikmu:" : "Choose your own sync storage:"}
            </strong>{" "}
            {isId
              ? "Buka Lainnya → Akun GLC untuk membuat GLC ID gratis 500 MB (1-tap, tanpa kartu kredit), atau sambungkan WebDAV (Nextcloud/Koofr/NAS) / S3-compatible (Cloudflare R2, MinIO, Backblaze B2)."
              : "Open More → GLC Account to create a free 500 MB GLC ID (1-tap, no credit card), or connect your own WebDAV (Nextcloud/Koofr/NAS) or S3-compatible bucket (Cloudflare R2, MinIO, Backblaze B2)."}
          </li>
          <li>
            <strong>
              {isId ? "Impor backup Mihon (.tachibk):" : "Import your Mihon backup (.tachibk):"}
            </strong>{" "}
            {isId
              ? "Masuk Pengaturan → Data & penyimpanan → Pulihkan cadangan jika bermigrasi dari Mihon resmi."
              : "Go to Settings → Data and storage → Restore backup if migrating from official Mihon."}
          </li>
          <li>
            <strong>
              {isId ? "Pasang di perangkat kedua:" : "Sign in on your second device:"}
            </strong>{" "}
            {isId
              ? "Login dengan storage yang sama di tablet Android, Desktop, atau "
              : "Sign in with the same storage on your Android tablet, Desktop app, or "}
            <a href={WEB_READER_URL} target="_blank" rel="noopener noreferrer">
              MSync Web Reader (msync-app.glcode.id) ↗
            </a>
            .
          </li>
          <li>
            <strong>
              {isId
                ? "Opsional — Aktifkan Private Vault (.mse2):"
                : "Optional — Enable Private Vault (.mse2):"}
            </strong>{" "}
            {isId
              ? "Buat profil terisolasi dengan Stealth PIN & enkripsi ujung-ke-ujung Argon2id + AES-256-GCM sebelum menyentuh cloud."
              : "Create an isolated profile with Stealth PIN and end-to-end Argon2id + AES-256-GCM encryption before any bytes touch cloud storage."}
          </li>
        </ol>
      </section>

      <div className="cards-2">
        <section className="panel" id="migrate">
          <p className="kicker">SMOOTH SOURCE MIGRATION</p>
          <h3>{isId ? "Migrasi Sumber Tanpa Kehilangan Progres" : "Lossless Source Migration"}</h3>
          <p className="muted">
            {isId
              ? "MSync memindahkan riwayat baca, posisi halaman tengah bab (last_page_read), bookmark, dan tanggal fetch sekaligus — lengkap dengan pencocokan judul bab non-standar serta event MANGA_MIGRATED agar judul lama tidak bangkit kembali sebagai zombie di perangkat lain."
              : "MSync migrates reading history, mid-chapter last_page_read, bookmarks, and fetch dates together — with fallback matching for unnumbered chapters and atomic MANGA_MIGRATED tombstones so old entries never resurrect as zombies on peer devices."}
          </p>
        </section>

        <section className="panel" id="privacy">
          <p className="kicker">PRIVACY &amp; ZERO SERVER</p>
          <h3>{isId ? "Privasi & Isolasi Data" : "Privacy & Data Isolation"}</h3>
          <p className="muted">
            {isId
              ? "Setiap perangkat menulis delta gzipped (< 2 KB) langsung ke folder devices/<device_id>/ pada storage milikmu. Kredensial disimpan dengan AndroidKeyStore AES-256-GCM. Private Vault & konten NSFW tidak pernah dikirim ke katalog komunitas publik msync.glcode.id."
              : "Each device writes gzipped deltas (< 2 KB) directly to devices/<device_id>/ on your own storage. Credentials are encrypted with AndroidKeyStore AES-256-GCM. Private Vaults and NSFW entries are never submitted to the public msync.glcode.id catalog."}
          </p>
        </section>
      </div>

      <section className="panel">
        <p className="kicker">OPEN ARCHITECTURE · FORKING</p>
        <h3>
          {isId
            ? "Membangun Fork Sendiri & Verifikasi App Links"
            : "Self-Building & Verified App Links"}
        </h3>
        <p className="muted">
          {isId
            ? "WebDAV, S3, dan Private Vault bekerja tanpa konfigurasi tambahan pada build self-signed. Untuk mengaktifkan Sign in with GLC di fork buatanmu, daftarkan aplikasi PKCE gratis di account.glcode.id/developer (otomatis ter-sandbox ke folder drive.app miliknya sendiri)."
            : "Custom WebDAV, S3, and Private Vault work out-of-the-box on self-signed builds. To enable Sign in with GLC in your own fork, register a free PKCE app at account.glcode.id/developer (automatically sandboxed to its own drive.app folder)."}
        </p>
        <div className="dl-actions">
          <a
            className="btn-ghost"
            href="https://github.com/glc-works/mihon-sync/blob/main/docs/FORKING.md"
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
    </div>
  );
}
