export type HelpTopicId =
  | "getting-started"
  | "sources-byor"
  | "sync-cloud"
  | "profiles-vault"
  | "troubleshooting"
  | "forking";

export interface HelpTopicMeta {
  id: HelpTopicId;
  kickerId: string;
  kickerEn: string;
  titleId: string;
  titleEn: string;
  summaryId: string;
  summaryEn: string;
  keywords: string[];
}

export const HELP_TOPICS: HelpTopicMeta[] = [
  {
    id: "getting-started",
    kickerId: "MULAI CEPAT",
    kickerEn: "GETTING STARTED",
    titleId: "Install Aplikasi & Pilih Perangkat",
    titleEn: "Install the App & Choose Your Device",
    summaryId: "Pilih Komikumo Android, Desktop, Komikumo Exp, atau iPhone/iPad PWA.",
    summaryEn: "Pick Komikumo Android, Desktop, Komikumo Exp, or iPhone/iPad PWA.",
    keywords: [
      "install",
      "pasang",
      "apk",
      "unknown apps",
      "arm64",
      "android",
      "desktop",
      "windows",
      "macos",
      "linux",
      "ios",
      "iphone",
      "ipad",
      "pwa",
      "safari",
      "getting started",
      "mulai cepat",
    ],
  },
  {
    id: "sources-byor",
    kickerId: "SUMBER & BYOR",
    kickerEn: "SOURCES & BYOR",
    titleId: "Cara Kerja Repo Ekstensi, Local Source & Self-Hosted",
    titleEn: "How Extension Repos, Local Source & Self-Hosted Work",
    summaryId:
      "Penjelasan netral BYOR (tanpa repo bawaan), format index.min.json / index.json, Trust, CBZ lokal, dan Suwayomi/Komga.",
    summaryEn:
      "Neutral BYOR overview (zero bundled repos), index.min.json / index.json formats, Trust, local CBZ, and Suwayomi/Komga.",
    keywords: [
      "source",
      "sumber",
      "repo",
      "extension",
      "ekstensi",
      "byor",
      "trust",
      "untrusted",
      "local",
      "cbz",
      "cbr",
      "suwayomi",
      "komga",
      "portable",
      "plugin",
      "index.min.json",
    ],
  },
  {
    id: "sync-cloud",
    kickerId: "CLOUD SYNC & BACKUP",
    kickerEn: "CLOUD SYNC & BACKUPS",
    titleId: "Sinkronisasi Lintas Device & Migrasi .tachibk",
    titleEn: "Multi-Device Cloud Sync & .tachibk Migration",
    summaryId:
      "Setup GLC ID 500 MB gratis, WebDAV, S3/R2, pulihkan cadangan Mihon resmi, dan migrasi sumber tanpa hilang progres.",
    summaryEn:
      "Set up free 500 MB GLC ID, WebDAV, S3/R2, restore official Mihon backups, and lossless source migration.",
    keywords: [
      "sync",
      "sinkronisasi",
      "glc",
      "webdav",
      "s3",
      "r2",
      "nextcloud",
      "backup",
      "cadangan",
      "tachibk",
      "migrate",
      "migrasi",
      "multi-device",
    ],
  },
  {
    id: "profiles-vault",
    kickerId: "PROFIL & PRIVASI",
    kickerEn: "PROFILES & PRIVACY",
    titleId: "Multi-Profile, Kategori & Private Vault (.mse2)",
    titleEn: "Multi-Profile, Categories & Private Vault (.mse2)",
    summaryId:
      "Pisahkan koleksi antar profil, pilih profil saat tambah kategori baru, Stealth PIN, dan enkripsi E2E.",
    summaryEn:
      "Isolate libraries across profiles, pick target profile for new categories, Stealth PIN, and E2E encryption.",
    keywords: [
      "profile",
      "profil",
      "vault",
      "private",
      "stealth",
      "pin",
      "mse2",
      "e2e",
      "enkripsi",
      "encryption",
      "category",
      "kategori",
      "nsfw",
      "privacy",
      "privasi",
    ],
  },
  {
    id: "troubleshooting",
    kickerId: "DIAGNOSIS & SOLUSI",
    kickerEn: "TROUBLESHOOTING",
    titleId: "Solusi Masalah Umum & Diagnosis Mandiri",
    titleEn: "Common Issues & Self-Diagnosis Checklist",
    summaryId:
      "Ekstensi kosong, Cloudflare / HTTP 403, stuck Pending saat install, gambar masuk galeri (.nomedia), dan sesi multi-akun.",
    summaryEn:
      "Empty extensions, Cloudflare / HTTP 403, Pending installs, pages showing in gallery (.nomedia), and multi-account login.",
    keywords: [
      "error",
      "masalah",
      "fix",
      "troubleshoot",
      "diagnosis",
      "cloudflare",
      "403",
      "429",
      "webview",
      "pending",
      "kosong",
      "empty",
      "filter",
      "nomedia",
      "galeri",
      "gallery",
      "cache",
      "cookies",
      "login",
      "sign in",
    ],
  },
  {
    id: "forking",
    kickerId: "ARSITEKTUR & FORK",
    kickerEn: "OPEN ARCHITECTURE",
    titleId: "Self-Building, Verifikasi App Links & Privasi Data",
    titleEn: "Self-Building, Verified App Links & Data Privacy",
    summaryId:
      "Membangun fork sendiri, OIDC PKCE gratis, dan verifikasi /.well-known/assetlinks.json.",
    summaryEn:
      "Self-signed builds, free OIDC PKCE registration, and /.well-known/assetlinks.json verification.",
    keywords: ["fork", "build", "oidc", "pkce", "developer", "assetlinks", "open source", "agpl"],
  },
];

export function isHelpTopicId(value: string | null | undefined): value is HelpTopicId {
  return HELP_TOPICS.some((t) => t.id === value);
}
