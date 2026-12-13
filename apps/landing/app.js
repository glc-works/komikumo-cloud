const REPO = "glc-works/mihon-sync";
const RELEASES_URL = `https://github.com/${REPO}/releases`;
const FALLBACK_TAG = "v0.21.3-sync.53";
const FALLBACK_ARM64_URL = `${RELEASES_URL}/download/${FALLBACK_TAG}/mihon-sync-${FALLBACK_TAG}-arm64-v8a.apk`;
const FALLBACK_UNIVERSAL_URL = `${RELEASES_URL}/download/${FALLBACK_TAG}/mihon-sync-${FALLBACK_TAG}-universal.apk`;
const FALLBACK_NOGMS_ARM64_URL = `${RELEASES_URL}/download/${FALLBACK_TAG}/mihon-sync-${FALLBACK_TAG}-nogms_arm64-v8a.apk`;

// Stable releases are tagged v<versionName>, nightlies r<build>; they install as different packages.
const CHANNELS = {
  stable: { tag: /^v\d/, pkg: "id.glcode.mihonsync" },
  nightly: { tag: /^r\d+$/, pkg: "id.glcode.mihonsync.debug" },
};

const COPY = {
  id: {
    ch_stable: "Stable",
    ch_nightly: "Nightly",
    ch_stable_note: "Versi yang sudah diuji. Disarankan untuk dipakai sehari-hari.",
    ch_nightly_note: "Build harian terbaru untuk mencoba fitur baru. Terpasang sebagai aplikasi terpisah (id.glcode.mihonsync.debug).",
    ch_none: "Belum ada rilis di channel ini.",
    upgrade_note:
      "Dari v0.21.3-sync.1 atau sync.2? Copot dulu aplikasinya, lalu pasang versi ini: kunci tanda tangan berubah, jadi Android menolak pembaruan langsung. Data yang sudah tersinkron kembali setelah login lagi.",
    nav_features: "Fitur",
    nav_guide: "Cara Pasang",
    nav_releases: "Rilis",
    eyebrow: "Android Phone & Tablet · Fork Terisolasi Mihon",
    hero_title: "Baca manga mulus lintas perangkat.",
    hero_lead:
      "Sinkronisasi riwayat baca, posisi halaman, pustaka, kategori, dan migrasi sumber otomatis langsung ke GLC Drive, WebDAV, atau S3 milikmu—tanpa server perantara.",
    meta_ext_label: "Ekstensi",
    meta_ext_val: "100% kompatibel Mihon",
    meta_side_label: "Instalasi",
    meta_side_val: "Berdampingan (id.glcode.mihonsync)",
    meta_size_label: "Delta Sync",
    meta_size_val: "< 2 KB per perubahan",
    dl_primary_title: "Unduh APK (ARM64)",
    dl_primary_sub: "Direkomendasikan untuk mayoritas HP & tablet Android",
    dl_nogms_title: "No-GMS / HarmonyOS 2–4",
    dl_nogms_sub: "Bebas GMS & Firebase (Huawei)",
    dl_universal_title: "Universal APK",
    dl_universal_sub: "Semua arsitektur CPU",
    dl_github_title: "Halaman Rilis",
    dl_github_sub: "Semua berkas di GitHub",
    fact_package: "Package ID",
    fact_android: "Minimal Android",
    fact_client: "Login 1-Klik",
    fact_client_val: "Akun GLC + WebDAV / S3",
    obtainium_label: "Update otomatis via Obtainium:",
    obtainium_preset: "Preset JSON",
    copy_repo: "Salin URL Repo",
    copied: "Tersalin!",
    feat_heading: "Dirancang agar terasa instan",
    feat_sub: "Ringan di jaringan, aman terhadap konflik, dan tetap menjaga ekosistem Mihon.",
    f1_title: "Zero-Server Per-Device Delta Log",
    f1_body:
      "Setiap perangkat hanya menulis ke foldernya sendiri di storage cloud. Nol race condition, delta gzip di bawah 2 KB, dan compaction otomatis ke snapshot.",
    f2_title: "1-Klik Akun GLC (Gratis 500 MB), WebDAV, atau S3",
    f2_body:
      "Daftar akun @glmail.id gratis (500 MB Mail & Drive bersama) atau login 1-klik via OIDC PKCE langsung terhubung ke GLC Drive—atau pakai Custom WebDAV / S3 milikmu sendiri.",
    f3_title: "Migrasi Source Tanpa Hilang Jejak",
    f3_body:
      "Riwayat baca dan posisi halaman terakhir ikut dipindahkan, mendukung pencocokan chapter tanpa nomor standar, serta mencegah source lama balik jadi zombie.",
    f4_title: "Ekosistem Ekstensi & Backup Tetap Utuh",
    f4_body:
      "Tidak mengubah :source-api, Cloudflare/NetworkHelper, maupun format backup .tachibk. Dapat dipasang berdampingan dengan Mihon resmi tanpa menimpa data.",
    guide_heading: "Mulai dalam 3 langkah",
    guide_sub: "Siap dipakai di HP dan tablet dalam kurang dari 2 menit.",
    s1_title: "Unduh & Pasang APK",
    s1_body:
      "Ketuk tombol Unduh APK (ARM64), lalu izinkan instalasi aplikasi dari browser. Aplikasi muncul sebagai Mihon Sync.",
    s2_title: "Masuk atau Daftar Gratis GLC ID",
    s2_body:
      "Ketuk Buat GLC ID gratis (500 MB @glmail.id) atau Masuk dengan Akun GLC saat onboarding / tab Lainnya — atau pilih Custom WebDAV / S3.",
    s3_title: "Lanjut Baca di Perangkat Lain",
    s3_body:
      "Pasang Mihon Sync di tablet atau HP kedua dengan akun yang sama. Pustaka, kategori, riwayat baca, dan halaman terakhir langsung tersinkron.",
    rel_heading: "Catatan Rilis Terbaru",
    rel_sub: "Diambil otomatis dari rilis terbaru GitHub.",
    mig_heading: "Pindah dari Mihon Resmi",
    mig_sub: "Semua pustaka, kategori, riwayat baca, progress halaman, dan extension repo ikut terbawa utuh.",
    m1_title: "Buat Backup di Mihon Lama",
    m1_body: "Di Mihon resmi, buka More → Data and storage → Create backup (atau pakai file terbaru di folder autobackup).",
    m2_title: "Ketuk 1 Tombol Migrasi",
    m2_body: "Buka Mihon Sync → saat onboarding atau di Settings → Cloud Sync, ketuk Migrasi dari Mihon (.tachibk) lalu pilih file backup tadi.",
    m3_title: "Otomatis Naik ke Cloud",
    m3_body: "Begitu restore selesai, Mihon Sync otomatis mengunggah seluruh data hasil impor ke GLC Drive / WebDAV / S3 untuk HP & tablet lain.",
    faq_heading: "Bantuan & Troubleshooting",
    faq_sub: "Jawaban cepat untuk storage, Cloudflare, tracking, dan pembaruan.",
    faq1_title: "Apakah aman dipasang bareng Mihon asli?",
    faq1_body: "Ya. Mihon Sync memakai package ID id.glcode.mihonsync dengan ikon & database terpisah, tidak akan menimpa data Mihon resmi (app.mihon).",
    faq2_title: "Cloudflare / halaman sumber tidak termuat?",
    faq2_body: "Buka halaman manga → ketuk ikon WebView (globe) di kanan atas untuk menyelesaikan verifikasi browser, lalu kembali dan muat ulang chapter.",
    faq3_title: "Bagaimana cara kerja Tracking & Sync?",
    faq3_body: "Tracker (AniList, MAL, MangaUpdates, dll.) berjalan seperti biasa. Cloud Sync menambahkan sinkronisasi real-time untuk riwayat, posisi halaman, kategori, dan migrasi sumber.",
    faq4_title: "Peringatan bulk library update?",
    faq4_body: "Batasi kategori yang di-update otomatis di Settings → Library agar ekstensi sumber tidak terkena rate limit atau blokir sementara.",
    priv_heading: "Privasi & Keamanan",
    priv_sub: "Data bacamu tetap milikmu sepenuhnya.",
    priv_1:
      "Transparan per varian build: Build Clean & No-GMS bebas GMS/Firebase sepenuhnya (zero telemetry); build Standard menyertakan Firebase Crashlytics opsional (opt-in) untuk laporan crash dan tidak pernah mengumpulkan riwayat bacaan.",
    priv_2:
      "Tanpa server sync perantara: Delta baca hanya dikirim langsung antara perangkatmu dan storage GLC Drive, WebDAV, atau S3 pilihanmu.",
    priv_3:
      "Kredensial terenkripsi di perangkat: Token perangkat dan kunci akses disimpan dengan AndroidKeyStore AES-256-GCM dan dapat dicabut kapan saja.",
    footer_note: "Open source fork dari Mihon. Dibuat oleh GLC Works.",
    loading_date: "Memuat rilis terbaru…",
    prerelease_tag: "Pre-release",
    release_tag: "Rilis stabil",
    qr_heading: "Scan QR dari HP",
    qr_enlarge: "Perbesar",
    qr_arm64: "ARM64",
    qr_nogms: "No-GMS",
    qr_universal: "Universal",
    qr_modal_title: "Scan untuk Unduh APK",
    qr_modal_sub: "Arahkan kamera HP Android / Huawei untuk langsung mengunduh berkas APK rilis terbaru.",
    qr_close: "Tutup",
  },
  en: {
    ch_stable: "Stable",
    ch_nightly: "Nightly",
    ch_stable_note: "Tested release. Recommended for everyday use.",
    ch_nightly_note: "Latest daily build for trying new features. Installs as a separate app (id.glcode.mihonsync.debug).",
    ch_none: "No release in this channel yet.",
    upgrade_note:
      "On v0.21.3-sync.1 or sync.2? Uninstall it first, then install this version: the signing key changed, so Android refuses to update in place. Synced data comes back after you sign in again.",
    nav_features: "Features",
    nav_guide: "Install",
    nav_releases: "Releases",
    eyebrow: "Android Phone & Tablet · Isolated Mihon Fork",
    hero_title: "Read manga seamlessly across devices.",
    hero_lead:
      "Sync reading history, mid-chapter page progress, library, categories, and source migrations directly to your GLC Drive, WebDAV, or S3—with zero middleman server.",
    meta_ext_label: "Extensions",
    meta_ext_val: "100% Mihon compatible",
    meta_side_label: "Install",
    meta_side_val: "Side-by-side (id.glcode.mihonsync)",
    meta_size_label: "Delta Sync",
    meta_size_val: "< 2 KB per update",
    dl_primary_title: "Download APK (ARM64)",
    dl_primary_sub: "Recommended for most modern Android phones & tablets",
    dl_nogms_title: "No-GMS / HarmonyOS 2–4",
    dl_nogms_sub: "Zero GMS & Firebase (Huawei)",
    dl_universal_title: "Universal APK",
    dl_universal_sub: "All CPU architectures",
    dl_github_title: "All Releases",
    dl_github_sub: "View assets on GitHub",
    fact_package: "Package ID",
    fact_android: "Minimum Android",
    fact_client: "1-Click Sign-In",
    fact_client_val: "GLC Account + WebDAV / S3",
    obtainium_label: "Auto-updates via Obtainium:",
    obtainium_preset: "JSON Preset",
    copy_repo: "Copy Repo URL",
    copied: "Copied!",
    feat_heading: "Built to stay fast and conflict-free",
    feat_sub: "Tiny deltas, anti-zombie tombstones, and full Mihon extension compatibility.",
    f1_title: "Zero-Server Per-Device Delta Log",
    f1_body:
      "Each device writes exclusively to its own remote folder. Zero write races, sub-2 KB gzipped deltas, and periodic snapshot compaction.",
    f2_title: "1-Click GLC Account (Free 500 MB), WebDAV, or S3",
    f2_body:
      "Create a free @glmail.id account (500 MB shared Mail & Drive) or sign in 1-click via OIDC PKCE to pair GLC Drive—or bring your own WebDAV or S3-compatible bucket.",
    f3_title: "Smooth Source Migration",
    f3_body:
      "Carries over reading history and last page read, matches unnumbered chapters and oneshots, and tombstones the old source so it never comes back as a zombie.",
    f4_title: "100% Mihon Extension & Backup Compatible",
    f4_body:
      "Leaves :source-api, NetworkHelper/Cloudflare, and .tachibk backups untouched. Installs cleanly side-by-side with official Mihon.",
    guide_heading: "Up and running in 3 steps",
    guide_sub: "Sync your phone and tablet in under two minutes.",
    s1_title: "Download & Install APK",
    s1_body:
      "Tap Download APK (ARM64) and allow installing from your browser. The app installs cleanly as Mihon Sync.",
    s2_title: "Sign In or Create a Free GLC ID",
    s2_body:
      "Tap Create free GLC ID (500 MB @glmail.id) or Sign in with GLC Account in onboarding or the More tab—or configure Custom WebDAV / S3.",
    s3_title: "Pick Up on Any Device",
    s3_body:
      "Install Mihon Sync on your tablet or second phone using the same account. Library, categories, history, and exact page progress sync automatically.",
    rel_heading: "Latest Release",
    rel_sub: "Automatically synced with GitHub Releases.",
    mig_heading: "Switch from Official Mihon",
    mig_sub: "Your library, categories, reading history, page progress, and extension repos come along intact.",
    m1_title: "Create a Backup in Mihon",
    m1_body: "In official Mihon, open More → Data and storage → Create backup (or use the latest file in your autobackup folder).",
    m2_title: "Tap 1-Click Migrate",
    m2_body: "In Mihon Sync onboarding or Settings → Cloud Sync, tap Migrate from Mihon (.tachibk) and pick that backup file.",
    m3_title: "Auto-Syncs to Cloud",
    m3_body: "Once restored, Mihon Sync automatically uploads your imported data to GLC Drive, WebDAV, or S3 for all your other devices.",
    faq_heading: "Help & Troubleshooting",
    faq_sub: "Quick answers for storage, Cloudflare, tracking, and library updates.",
    faq1_title: "Can I install it alongside official Mihon?",
    faq1_body: "Yes. Mihon Sync uses package ID id.glcode.mihonsync with its own icon and database, so it never overwrites official Mihon (app.mihon).",
    faq2_title: "Cloudflare or source pages failing to load?",
    faq2_body: "Open the manga page → tap the WebView (globe) icon in the top bar to pass the browser check, then return and refresh chapters.",
    faq3_title: "How do Trackers work alongside Cloud Sync?",
    faq3_body: "Trackers (AniList, MAL, MangaUpdates, etc.) work identically. Cloud Sync adds real-time sync for reading history, mid-chapter page progress, categories, and source migrations.",
    faq4_title: "Bulk library update warning?",
    faq4_body: "Limit auto-updated categories under Settings → Library to avoid hitting temporary source rate limits.",
    priv_heading: "Privacy & Security",
    priv_sub: "Your reading data stays yours.",
    priv_1:
      "Transparent by build variant: Clean & No-GMS builds completely omit GMS/Firebase (zero telemetry); Standard builds include opt-in Firebase Crashlytics for crash reports and never collect reading history.",
    priv_2:
      "No middleman sync server: reading deltas sync directly between your devices and your chosen GLC Drive, WebDAV, or S3 storage.",
    priv_3:
      "Encrypted credentials at rest: device tokens and storage keys are encrypted with AndroidKeyStore AES-256-GCM and can be revoked anytime.",
    footer_note: "Open-source fork of Mihon. Maintained by GLC Works.",
    loading_date: "Checking latest release…",
    prerelease_tag: "Pre-release",
    release_tag: "Stable release",
    qr_heading: "Scan QR on phone",
    qr_enlarge: "Enlarge",
    qr_arm64: "ARM64",
    qr_nogms: "No-GMS",
    qr_universal: "Universal",
    qr_modal_title: "Scan to Download APK",
    qr_modal_sub: "Point your Android / Huawei phone camera to download the latest APK directly.",
    qr_close: "Close",
  },
};

let currentLang = localStorage.getItem("mihon_sync_lang") || (navigator.language.startsWith("en") ? "en" : "id");
let currentChannel = "stable";
let currentQrTarget = "arm64";
let currentQrUrls = {
  arm64: FALLBACK_ARM64_URL,
  nogms: FALLBACK_NOGMS_ARM64_URL,
  universal: FALLBACK_UNIVERSAL_URL,
};
let releases = null;

function formatBytes(bytes) {
  if (!bytes || Number.isNaN(bytes)) return "";
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

function formatDate(iso, lang) {
  if (!iso) return "";
  try {
    return new Intl.DateTimeFormat(lang === "id" ? "id-ID" : "en-US", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

function applyCopy(lang) {
  const dict = COPY[lang] || COPY.id;
  document.documentElement.lang = lang;
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const key = el.getAttribute("data-i18n");
    if (dict[key]) el.textContent = dict[key];
  });
  const langBtn = document.getElementById("lang-toggle");
  if (langBtn) langBtn.textContent = lang === "id" ? "EN" : "ID";
  renderRelease(pickRelease(currentChannel));
}

function renderQr() {
  const stable = currentChannel === "stable";
  if (!stable && currentQrTarget === "nogms") {
    currentQrTarget = "arm64";
  }

  document.querySelectorAll(".qr-tab").forEach((btn) => {
    const target = btn.dataset.qr;
    if (target === "nogms") btn.hidden = !stable;
    btn.setAttribute("aria-pressed", String(target === currentQrTarget));
  });

  const url = currentQrUrls[currentQrTarget] || currentQrUrls.arm64 || RELEASES_URL;
  const fileName = url.split("/").pop() || url;
  const captionEl = document.getElementById("qr-caption");
  const modalFileEl = document.getElementById("qr-modal-file");
  if (captionEl) captionEl.textContent = fileName;
  if (modalFileEl) modalFileEl.textContent = fileName;

  if (window.MihonQR && typeof window.MihonQR.toSvg === "function") {
    try {
      const svg = window.MihonQR.toSvg(url, 2);
      const previewEl = document.getElementById("qr-preview");
      const modalSvgEl = document.getElementById("qr-modal-svg");
      if (previewEl) previewEl.innerHTML = svg;
      if (modalSvgEl) modalSvgEl.innerHTML = svg;
    } catch {
      // Keep UI clean if payload unexpectedly exceeds QR version range.
    }
  }
}

function renderRelease(release) {
  const dict = COPY[currentLang] || COPY.id;
  const stable = currentChannel === "stable";
  const tag = release?.tag_name || (stable ? FALLBACK_TAG : "");
  const assets = Array.isArray(release?.assets) ? release.assets : [];

  const arm64 = assets.find((a) => /-arm64-v8a\.apk$/i.test(a.name));
  const universal = assets.find((a) => /-universal\.apk$/i.test(a.name));
  const nogmsArm64 = assets.find((a) => /nogms_arm64-v8a\.apk$/i.test(a.name))
    || assets.find((a) => /nogms_universal\.apk$/i.test(a.name));
  const primaryAsset = arm64 || universal || assets.find((a) => /\.apk$/i.test(a.name));

  const versionEl = document.getElementById("release-version");
  const dateEl = document.getElementById("release-date");
  const primaryBtn = document.getElementById("btn-download-primary");
  const primarySub = document.getElementById("btn-download-primary-sub");
  const nogmsBtn = document.getElementById("btn-download-nogms");
  const nogmsSub = document.getElementById("btn-download-nogms-sub");
  const universalBtn = document.getElementById("btn-download-universal");
  const universalSub = document.getElementById("btn-download-universal-sub");
  const githubBtn = document.getElementById("btn-release-github");
  const assetsContainer = document.getElementById("all-assets");

  const pkgEl = document.getElementById("package-id");
  if (pkgEl) pkgEl.textContent = CHANNELS[currentChannel].pkg;
  const noteEl = document.getElementById("channel-note");
  if (noteEl) noteEl.textContent = stable ? dict.ch_stable_note : dict.ch_nightly_note;
  const upgradeEl = document.getElementById("upgrade-note");
  if (upgradeEl) upgradeEl.hidden = !stable;
  document.querySelectorAll(".channel-btn").forEach((btn) => {
    btn.setAttribute("aria-pressed", String(btn.dataset.channel === currentChannel));
  });

  if (versionEl) {
    const kind = stable ? dict.release_tag : dict.prerelease_tag;
    versionEl.textContent = tag ? `${tag} · ${kind}` : dict.ch_none;
  }
  if (dateEl) {
    dateEl.textContent = release?.published_at ? formatDate(release.published_at, currentLang) : "";
  }
  const primaryUrl = primaryAsset?.browser_download_url || (stable ? FALLBACK_ARM64_URL : RELEASES_URL);
  const nogmsUrl = nogmsArm64?.browser_download_url || FALLBACK_NOGMS_ARM64_URL;
  const universalUrl = universal?.browser_download_url || (stable ? FALLBACK_UNIVERSAL_URL : RELEASES_URL);

  if (primaryBtn) {
    primaryBtn.href = primaryUrl;
  }
  if (primarySub) {
    const sizeText = primaryAsset?.size ? ` · ${formatBytes(primaryAsset.size)}` : " · ~44 MB";
    primarySub.textContent = `${dict.dl_primary_sub}${sizeText}`;
  }
  if (nogmsBtn) {
    nogmsBtn.hidden = !stable;
    nogmsBtn.href = nogmsUrl;
  }
  if (nogmsSub) {
    nogmsSub.textContent = nogmsArm64?.size
      ? `${dict.dl_nogms_sub} · ${formatBytes(nogmsArm64.size)}`
      : dict.dl_nogms_sub;
  }
  if (universalBtn) {
    universalBtn.href = universalUrl;
  }
  if (universalSub) {
    universalSub.textContent = universal?.size
      ? `${dict.dl_universal_sub} · ${formatBytes(universal.size)}`
      : dict.dl_universal_sub;
  }
  if (githubBtn) {
    githubBtn.href = release?.html_url || RELEASES_URL;
  }

  currentQrUrls = {
    arm64: primaryUrl,
    nogms: nogmsUrl,
    universal: universalUrl,
  };
  renderQr();

  if (assetsContainer) {
    assetsContainer.innerHTML = "";
    assets
      .filter((a) => /\.apk$/i.test(a.name))
      .forEach((asset) => {
        const link = document.createElement("a");
        link.className = "asset-chip";
        link.href = asset.browser_download_url;
        link.append(document.createTextNode(`${asset.name} `));
        const sizeEl = document.createElement("small");
        sizeEl.textContent = formatBytes(asset.size);
        link.append(sizeEl);
        assetsContainer.appendChild(link);
      });
  }
}

/** Newest published release of a channel; pre-releases are left out of Stable. */
function pickRelease(channel) {
  const { tag } = CHANNELS[channel];
  return (releases || [])
    .filter((r) => !r.draft && tag.test(r.tag_name) && (channel === "nightly" || !r.prerelease))
    .sort((a, b) => new Date(b.published_at) - new Date(a.published_at))[0] || null;
}

async function fetchReleases() {
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=50`, {
      headers: { Accept: "application/vnd.github+json" },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const list = await res.json();
    if (Array.isArray(list)) releases = list;
  } catch {
    // Fall back silently to baked-in stable links so downloads always work.
  }
  renderRelease(pickRelease(currentChannel));
}

function initTheme() {
  const saved = localStorage.getItem("mihon_sync_theme");
  if (saved === "light" || saved === "dark") {
    document.documentElement.setAttribute("data-theme", saved);
  }
  const btn = document.getElementById("theme-toggle");
  const updateLabel = () => {
    const attr = document.documentElement.getAttribute("data-theme");
    const isDark =
      attr === "dark" ||
      (!attr && window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
    if (btn) btn.textContent = isDark ? "Light" : "Dark";
  };
  updateLabel();
  btn?.addEventListener("click", () => {
    const attr = document.documentElement.getAttribute("data-theme");
    const isDark =
      attr === "dark" ||
      (!attr && window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
    const next = isDark ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem("mihon_sync_theme", next);
    updateLabel();
  });
}

document.addEventListener("DOMContentLoaded", () => {
  initTheme();
  applyCopy(currentLang);
  fetchReleases();

  document.querySelectorAll(".channel-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      currentChannel = btn.dataset.channel;
      renderRelease(pickRelease(currentChannel));
    });
  });

  document.querySelectorAll(".qr-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      currentQrTarget = btn.dataset.qr;
      renderQr();
    });
  });

  const qrModal = document.getElementById("qr-modal");
  const openQrModal = () => {
    if (qrModal && typeof qrModal.showModal === "function") {
      renderQr();
      qrModal.showModal();
    }
  };
  document.getElementById("btn-qr-open")?.addEventListener("click", openQrModal);
  document.getElementById("btn-qr-enlarge")?.addEventListener("click", openQrModal);
  document.getElementById("btn-qr-close")?.addEventListener("click", () => qrModal?.close());
  qrModal?.addEventListener("click", (e) => {
    if (e.target === qrModal) qrModal.close();
  });

  document.getElementById("lang-toggle")?.addEventListener("click", () => {
    currentLang = currentLang === "id" ? "en" : "id";
    localStorage.setItem("mihon_sync_lang", currentLang);
    applyCopy(currentLang);
  });

  document.getElementById("copy-repo-btn")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    const dict = COPY[currentLang] || COPY.id;
    try {
      await navigator.clipboard.writeText(`https://github.com/${REPO}`);
      btn.textContent = dict.copied;
      setTimeout(() => {
        btn.textContent = dict.copy_repo;
      }, 1800);
    } catch {
      window.open(`https://github.com/${REPO}`, "_blank", "noopener");
    }
  });
});
