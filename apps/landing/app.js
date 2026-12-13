const REPO = "glc-works/mihon-sync";
const RELEASES_URL = `https://github.com/${REPO}/releases`;
const FALLBACK_TAG = "v0.21.3-sync.53";
const FALLBACK_ARM64_URL = `${RELEASES_URL}/download/${FALLBACK_TAG}/mihon-sync-${FALLBACK_TAG}-arm64-v8a.apk`;
const FALLBACK_UNIVERSAL_URL = `${RELEASES_URL}/download/${FALLBACK_TAG}/mihon-sync-${FALLBACK_TAG}-universal.apk`;
const FALLBACK_NOGMS_ARM64_URL = `${RELEASES_URL}/download/${FALLBACK_TAG}/mihon-sync-${FALLBACK_TAG}-nogms_arm64-v8a.apk`;
const FALLBACK_CLEAN_ARM64_URL = `${RELEASES_URL}/download/${FALLBACK_TAG}/mihon-sync-${FALLBACK_TAG}-clean_arm64-v8a.apk`;

const DESKTOP_REPO = "glc-works/msync";
const DESKTOP_RELEASES_URL = `https://github.com/${DESKTOP_REPO}/releases`;
const DESKTOP_FALLBACK_TAG = "desktop-v0.1.0";

const CHANNELS = {
  stable: { tag: /^v\d/, pkg: "id.glcode.mihonsync" },
  nightly: { tag: /^r\d+$/, pkg: "id.glcode.mihonsync.debug" },
};

const COPY = {
  id: {
    nav_home: "Beranda",
    nav_download: "Unduh",
    nav_docs: "Panduan",
    nav_changelogs: "Changelog",
    nav_community: "Komunitas",
    home_kicker: "OPEN-SOURCE MIHON FORK + RUST MSYNC-CORE",
    home_h1: "Satu pustaka. Semua layar. Tanpa server sync.",
    home_lead:
      "Sinkronkan riwayat baca, halaman terakhir, kategori, tracker, dan multi-profile encrypted vault langsung ke GLC Drive, WebDAV, atau S3 milikmu—tetap 100% kompatibel ekstensi & backup Mihon.",
    st_zero: "ZERO SERVER!",
    st_delta: "DELTA < 2 KB",
    st_ext: "100% EKSTENSI MIHON",
    hero_bubble: "Baca di kereta pakai HP, lanjut di laptop tepat di halaman terakhir!",
    showcase_title: "LIVE PREVIEW · DESKTOP + ANDROID",
    showcase_badge: "SAMA PERSIS DI SEMUA LAYAR",
    comic_kicker: "CARA KERJA · 3 PANEL",
    comic_h2: "Dari komuter pagi sampai santai malam, ceritamu tidak pernah putus.",
    comic_sub:
      "Bukan sihir server rahasia—hanya file delta mungil yang meluncur aman lewat cloud storage milikmu sendiri.",
    c1_t: "Di Jalan · Android (Mihon Sync)",
    c1_b: "Baca bebas pakai ekstensi Mihon favoritmu. Begitu tutup bab, halaman terakhir langsung dicatat.",
    c2_t: "Meluncur < 2 KB · Cloud Milikmu",
    c2_b: "Delta Gzipped JSONL (atau vault terenkripsi .mse2) dikirim langsung ke GLC Drive, WebDAV, atau S3/R2.",
    c3_t: "Di Rumah · Desktop & Web PWA",
    c3_b: "Buka laptop atau iPad—pustaka, cover, kategori, dan halaman terakhirmu sudah rapi menunggu.",
    skip_main: "Lompat ke konten utama",
    home_cta_dl: "Unduh untuk Android",
    home_cta_guide: "Cara Install (5 Langkah)",
    home_cta_all_dl: "Semua Versi & QR",
    home_cta_pwa: "Buka Web PWA ↗",
    home_cta_docs: "Baca Panduan",
    smart_detecting: "Mendeteksi perangkatmu…",
    smart_switch_btn: "Bukan perangkatmu? Pilih lain ▾",
    smart_rec_badge: "COCOK UNTUK PERANGKAT INI",
    post_dl_title: "Unduhan dimulai! Langkah selanjutnya:",
    post_dl_body: 'Buka berkas .apk setelah selesai turun → aktifkan "Install unknown apps" → buat folder MihonSync → tambahkan repo ekstensi.',
    post_dl_guide: "Buka Panduan 5 Langkah →",
    post_dl_faq: "FAQ Pasang Ekstensi",
    home_platforms_label: "Tersedia di:",
    hero_try_pwa: "Coba Langsung di Browser ↗",
    hero_flagship_cap: "MSync Desktop & Web PWA — pustaka & progres bab sinkron 2 arah.",
    hero_phone_cap: "Mobile · MSync Web PWA (iOS & Android)",
    hero_flagship_dl: "Linux · macOS · Windows →",
    sim_btn_read: "Simulasikan Baca +1 Bab",
    sim_btn_reset: "Reset",
    sim_metric_payload: "Ukuran Delta",
    sim_metric_seq: "Sequence Op",
    sim_sakamoto_init: "Ch. 204 · Hal. 18/20",
    sim_kagura_meta: "Ch. 71 · Hal. 12/19",
    stor_kicker: "BRING YOUR OWN STORAGE",
    stor_h2: "Pakai storage milikmu sendiri. Nol server perantara.",
    stor_sub:
      "Setiap perangkat hanya menulis ke foldernya sendiri (devices/<id>/) sehingga bebas race condition, hemat kuota, dan data bacamu tidak pernah mampir ke server pihak ketiga.",
    stor_glc: "Login 1-klik lewat OIDC PKCE dengan pemilihan mailbox dan pencabutan token otomatis saat keluar.",
    stor_webdav: "Cocok dengan Nextcloud, Koofr, Synology NAS, atau server WebDAV pribadi dengan lazy MKCOL.",
    stor_s3: "Mendukung AWS SigV4 penuh untuk Cloudflare R2, MinIO, AWS S3, dan Backblaze B2.",
    stor_servers: "Klien Desktop & Web PWA langsung terhubung ke server bacaan self-hosted melalui bridge native tanpa CORS.",
    guar_1: "Tanpa telemetri & Crashlytics",
    guar_2: "Kredensial terenkripsi AndroidKeyStore AES-256-GCM",
    guar_3: "Outbox pruning otomatis & anti-zombie tombstone",
    vault_kicker: "MULTI-PROFILE ENCRYPTED VAULTS",
    vault_h2: "Profil tak terbatas. Vault rahasia terenkripsi penuh.",
    vault_lead:
      "Pisahkan pustaka utama dari koleksi pribadi dengan routing Stealth PIN. Profil privat dienkripsi ujung-ke-ujung dengan Argon2id + XChaCha20-Poly1305 sebelum menyentuh cloud.",
    vault_b1: "Isolasi fail-closed: kategori, riwayat, dan tracker vault tidak pernah bocor ke profil utama.",
    vault_b2: "Format terenkripsi .mse2 dapat dipasangkan lintas Android, Desktop, dan Web dengan Sync Namespace ID.",
    vault_b3: "NSFW policy ketat per profil: profil non-NSFW otomatis memblokir daftar & eksekusi sumber dewasa.",
    vault_panel_label: "Inspeksi Isolasi Profil",
    vault_tab_main: "Main Profile",
    vault_tab_priv: "Stealth Vault",
    cap_kicker: "BUILT BEYOND UPSTREAM MIHON",
    cap_h2: "Alat pustaka modern untuk koleksi ratusan hingga ribuan judul.",
    cap_sub: "Semua peningkatan fork hidup terisolasi di layer fitur tanpa mengubah :source-api maupun format backup .tachibk.",
    cap1_t: "Library Duplicate Detector",
    cap1_b: "Deteksi otomatis judul duplikat lintas bahasa dan source menggunakan tracker anchor & kemiripan judul, lengkap dengan Smart Merge.",
    cap2_t: "1-Tap Batch Source Migration",
    cap2_b: "Pindahkan banyak judul dari source yang bermasalah sekaligus tanpa kehilangan riwayat baca, progress halaman, maupun bookmark.",
    cap3_t: "Import & Bulk Auto-Track",
    cap3_b: "Impor pustaka dari AniList & MyAnimeList, cocokkan judul secara massal dengan preview kandidat, dan sinkronkan tracker 2 arah.",
    cap4_t: "3-Tab Browse & Source Groups",
    cap4_b: "Pencarian global multi-source lebih cepat dengan grup sumber khusus, filter tag lintas bahasa, dan saved searches.",
    cap5_t: "Portable & Aidoku WASM Plugins",
    cap5_b: "Selain 100% kompatibel ekstensi APK Mihon, mendukung plugin portabel Ed25519 dan Aidoku .aix ter-sandbox Rust wasmi.",
    cap6_t: "Stats Infographics & For You",
    cap6_b: "Ringkasan aktivitas 14 hari, streak baca, distribusi skor, serta rekomendasi judul on-device berbasis selera bacamu.",
    arch_kicker: "OPEN ARCHITECTURE · INSPECT & FORK IT",
    arch_h2: "Satu inti Rust. Terbuka untuk diaudit dan di-fork.",
    arch_lead:
      "Seluruh protokol sinkronisasi, kriptografi vault, normalisasi bab, dan sandbox plugin dikompilasi dari satu codebase Rust (msync-core) ke Android JNI (UniFFI) dan Browser/Desktop WebAssembly (3.9 MB).",
    cmp_kicker: "SIDE-BY-SIDE COMPARISON",
    cmp_h2: "Mihon Resmi vs Mihon Sync",
    cmp_sub: "Keduanya dapat dipasang berdampingan di HP yang sama dengan database terpisah, dan migrasi dari Mihon resmi hanya butuh satu file .tachibk.",
    cmp_col_feat: "Kemampuan",
    cmp_col_mihon: "Mihon Resmi",
    cmp_col_sync: "Mihon Sync",
    cmp_r1_k: "Package ID & Instalasi",
    cmp_r1_v: "(berdampingan, aman)",
    cmp_r2_k: "Ekstensi Mihon & Backup .tachibk",
    cmp_yes: "Didukung penuh",
    cmp_r2_v: "100% kompatibel + Portable/Aidoku WASM",
    cmp_r3_k: "Sinkronisasi Lintas Perangkat",
    cmp_r3_m: "Backup manual",
    cmp_r3_v: "Delta otomatis (GLC Drive, WebDAV, S3/R2)",
    cmp_r4_k: "Companion Desktop & iOS/Web",
    cmp_r4_m: "Android saja",
    cmp_r4_v: "Linux, macOS, Windows (Tauri) + Web PWA",
    cmp_r5_k: "Multi-Profile Encrypted Vaults",
    cmp_r5_v: "Profil tak terbatas + Stealth PIN (.mse2)",
    cmp_r6_k: "Varian Huawei / Tanpa GMS",
    cmp_r6_m: "FOSS build",
    cmp_r6_v: "Standard, No-GMS (HarmonyOS), & Clean (BYOR)",
    cmp_r7_k: "Batch Migration & Duplicate Detector",
    cmp_r7_m: "Migrasi per judul",
    cmp_r7_v: "Batch migrate, Smart Merge, Bulk Auto-Track",
    cta_h2: "Siap lanjut baca di perangkat mana pun?",
    cta_p: "Pasang Mihon Sync di Android, hubungkan storage pilihanmu, dan akses pustaka yang sama di Desktop atau Web PWA.",
    cta_dl: "Buka Pusat Unduhan",
    cta_mig: "Panduan Migrasi Mihon",
    footer_desc: "Fork open-source Mihon dengan sinkronisasi lintas perangkat tanpa server. Dikelola oleh GLC Works.",
    foot_product: "Produk",
    foot_docs: "Dokumentasi",
    foot_open: "Open Source",
    footer_disclaimer: "Aplikasi ini tidak menghosting konten komik apa pun.",
    dl_kicker: "MULTI-PLATFORM DOWNLOAD CENTER",
    dl_h1: "Unduh Mihon Sync & MSync",
    dl_lead:
      "Pilih build Android sesuai perangkatmu (Standard, Huawei No-GMS, atau Clean BYOR), atau pasang MSync Desktop untuk membaca & sinkronisasi di PC.",
    ch_stable: "Stable",
    ch_nightly: "Nightly",
    ch_stable_note: "Versi yang sudah diuji. Disarankan untuk dipakai sehari-hari.",
    ch_nightly_note: "Build harian terbaru untuk mencoba fitur baru. Terpasang terpisah (id.glcode.mihonsync.debug).",
    ch_none: "Belum ada rilis di channel ini.",
    dl_primary_title: "Standard APK (ARM64-v8a) · Direkomendasikan",
    dl_primary_sub: "Mayoritas HP & tablet Android modern (64-bit)",
    dl_nogms_title: "No-GMS APK (Huawei / HarmonyOS 2–4)",
    dl_nogms_sub: "Bebas Google Play Services & Firebase, tetap mendukung OIDC & upgrade in-place",
    dl_clean_title: "Clean APK (AppGallery / Non-APK BYOR)",
    dl_clean_sub: "Tanpa izin install APK eksternal; gunakan plugin portabel (.msync-src.json) & Aidoku .aix",
    dl_universal_title: "Universal APK (Semua CPU)",
    dl_universal_sub: "Kompatibel ARM64, ARMv7, dan x86_64 dalam satu berkas",
    btn_download: "Unduh",
    fact_package: "Package ID",
    fact_android: "Minimal Android",
    fact_engine: "Core Engine",
    obtainium_label: "Update otomatis via Obtainium:",
    obtainium_preset: "Preset JSON",
    copy_repo: "Salin URL Repo",
    copied: "Tersalin!",
    dl_github_title: "Halaman Rilis ↗",
    upgrade_title: "Catatan Upgrade dari v0.21.3-sync.1 atau sync.2",
    upgrade_note:
      "Copot dulu versi sync.1/sync.2 sebelum memasang rilis terbaru karena kunci tanda tangan berubah. Data yang sudah tersinkron akan kembali otomatis setelah login lagi.",
    qr_heading: "Scan QR dari HP",
    qr_sub: "Sedang buka halaman ini di laptop? Pilih varian lalu scan langsung dari kamera HP.",
    qr_enlarge: "Perbesar QR",
    qr_modal_title: "Scan untuk Unduh APK",
    qr_modal_sub: "Arahkan kamera HP Android / Huawei untuk langsung mengunduh berkas APK rilis terbaru.",
    qr_close: "Tutup",
    desk_h2: "Desktop & Web PWA",
    desk_sub:
      "Baca pustaka Mihon Sync yang sama di Linux, macOS, Windows, atau Safari iOS/iPadOS. Mendukung sync 2 arah, .mse2 vault, Suwayomi, Komga, dan plugin portabel tanpa CORS.",
    desk_pwa_sub: "Langsung jalan di Safari iOS, iPadOS, Chrome, atau Firefox tanpa instalasi.",
    dl_notes_h2: "Highlight Rilis Terbaru",
    dl_notes_all: "Lihat semua riwayat changelog →",
    loading_date: "Memuat rilis terbaru…",
    prerelease_tag: "Pre-release",
    release_tag: "Rilis stabil",
    doc_g_start: "Mulai",
    doc_g_adv: "Fitur Lanjutan",
    doc_g_help: "Bantuan",
    doc_s_start: "Mulai Cepat & Varian APK",
    doc_s_mig: "Migrasi dari Mihon (.tachibk)",
    doc_s_sync: "Setup Cloud Sync",
    doc_s_vault: "Multi-Profile & Stealth Vault",
    doc_s_desk: "Desktop & Web PWA",
    doc_s_ext: "Ekstensi & Portable Plugins",
    doc_s_track: "Tracker & Library Tools",
    doc_s_faq: "FAQ & Troubleshooting",
    doc_s_sec: "Privasi & Keamanan",
    doc_kicker: "DOCUMENTATION & GUIDES",
    doc_h1: "Panduan Mihon Sync",
    doc_lead:
      "Semua yang perlu kamu ketahui untuk memasang Mihon Sync, memindahkan pustaka Mihon lama, mengatur sinkronisasi lintas perangkat, dan memecahkan kendala umum.",
    cl_kicker: "RELEASE HISTORY",
    cl_h1: "Riwayat Changelog",
    cl_lead:
      "Catatan pembaruan multi-versi yang diambil otomatis dari GitHub Releases untuk Android Stable, Android Nightly, dan MSync Desktop.",
    cl_tab_stable: "Android Stable",
    cl_tab_nightly: "Android Nightly",
    cl_tab_desktop: "MSync Desktop",
    d1_h2: "1. Panduan Install dari Nol & Varian APK",
    dl_first_title: "Baru pertama kali pasang? Ikuti Panduan Install 5 Langkah",
    dl_first_body: 'Mulai dari mengizinkan "Install unknown apps", memilih folder penyimpanan yang benar, sampai cara menambahkan repo ekstensi & mulai membaca.',
    dl_first_btn: "Buka Panduan Install dari Nol →",
    dl_first_faq: "FAQ Pasang Ekstensi",
    d1_p1: "Mihon Sync membutuhkan Android 8.0 (API 26) atau lebih baru dan terpasang sebagai aplikasi terpisah (id.glcode.mihonsync), sehingga tidak pernah menimpa instalasi Mihon resmi (app.mihon).",
    d1_l1: "Standard ARM64-v8a (Direkomendasikan): Untuk hampir semua HP & tablet Android modern. Ukuran lebih kecil dan optimal.",
    d1_l2: "No-GMS (Huawei / HarmonyOS 2–4): Dibangun tanpa Google Play Services & Firebase dengan package ID yang sama, menjaga callback OIDC GLC tetap lancar di perangkat Huawei.",
    d1_l3: "Clean (AppGallery / BYOR): Bebas izin installer APK eksternal; gunakan plugin portabel .msync-src.json dan paket Aidoku .aix.",
    d1_l4: "Universal: Mencakup semua arsitektur CPU (ARM64, ARMv7, x86_64) jika ragu dengan arsitektur perangkat.",
    d1_tip_t: "Tips Pembaruan Otomatis",
    d1_tip_b: "Mihon Sync sudah memiliki in-app updater (mendukung changelog kumulatif multi-versi via feed statis). Kamu juga bisa menambahkan https://github.com/glc-works/mihon-sync ke Obtainium.",
    d2_h2: "2. Migrasi dari Mihon Resmi (.tachibk)",
    d2_p1: "Karena Mihon Sync menjaga kompatibilitas 100% terhadap format backup .tachibk, seluruh pustaka, kategori, riwayat baca, progress halaman, tracker, dan daftar extension repo dapat dipindahkan dalam hitungan detik:",
    d2_s1: "Di Mihon resmi, buka More → Data and storage → Create backup (atau ambil berkas terbaru di folder autobackup).",
    d2_s2: "Buka Mihon Sync → saat onboarding atau lewat Settings → Cloud Sync, ketuk Migrasi dari Mihon (.tachibk) dan pilih file backup tadi.",
    d2_s3: "Setelah restore selesai, aktifkan Cloud Sync. Mihon Sync otomatis memadatkan dan mengunggah pustakamu ke storage cloud agar langsung muncul di tablet, HP kedua, atau Desktop.",
    d3_h2: "3. Setup Cloud Sync (Zero-Server)",
    d3_p1: "Setiap perangkat hanya menulis ke folder miliknya sendiri (devices/<device_id>/) dalam format Gzipped JSONL (< 2 KB per delta) dengan resolusi konflik deterministik Last-Write-Wins (LWW) dan anti-zombie tombstones.",
    d3_glc_h3: "Opsi A: 1-Klik Akun GLC → GLC Drive",
    d3_glc_p: "Buka Settings → Cloud Sync → Sign in with GLC Account. Login via OIDC PKCE (account.glcode.id), pilih mailbox/drive jika memiliki lebih dari satu, lalu tekan Sync. Saat disconnect, refresh token dicabut otomatis.",
    d3_dav_h3: "Opsi B: Custom WebDAV (Nextcloud, Koofr, Synology NAS)",
    d3_dav_p: "Masukkan URL folder dasar HTTPS (mis. https://cloud.example.com/remote.php/dav/files/user/msync/), username, dan App Password. Gunakan App Password khusus, bukan password akun utama.",
    d3_s3_h3: "Opsi C: Custom S3-Compatible (Cloudflare R2, MinIO, AWS S3, Backblaze B2)",
    d3_s3_p: "Isi Endpoint URL, Region (mis. auto untuk Cloudflare R2), Bucket, Access Key ID, dan Secret Access Key. Klien menggunakan penandatanganan AWS SigV4 langsung dari perangkat.",
    d4_h2: "4. Multi-Profile Vaults & Stealth PIN",
    d4_p1: "Kamu bisa membuat profil pustaka tak terbatas di More → Profiles—misalnya memisahkan komik harian dari koleksi pribadi atau NSFW.",
    d4_l1: "Stealth PIN Routing: Masukkan PIN profil tertentu di layar kunci untuk langsung masuk ke profil tersebut tanpa menampilkan daftar profil rahasia.",
    d4_l2: "Enkripsi End-to-End (.mse2): Data profil privat diturunkan kuncinya dengan Argon2id dan dienkripsi dengan XChaCha20-Poly1305 sebelum diunggah ke cloud.",
    d4_l3: "Pairing Lintas Perangkat: Gunakan Sync Namespace ID kustom yang sama pada perangkat Android, Desktop, dan Web PWA agar vault yang sama tersinkron secara aman.",
    d4_l4: "Isolasi Fail-Closed: Pustaka, riwayat, kategori, dan tracker outbox antar profil benar-benar terisolasi.",
    d5_h2: "5. MSync Desktop (Tauri v2) & Web PWA",
    d5_p1: "Companion lintas platform glc-works/msync menjalankan inti Rust msync-core v0.5.1 yang sama persis dalam bentuk WebAssembly (3.9 MB).",
    d5_l1: "Desktop (Linux, macOS, Windows): Memakai bridge HTTP native (msync_native_fetch) tanpa hambatan CORS dengan proteksi SSRF DNS pinning dan blokir downgrade HTTPS.",
    d5_l2: "Web PWA (iOS / iPadOS / Browser): Buka glc-works.github.io/msync lalu pilih Add to Home Screen.",
    d5_l3: "Suwayomi & Komga: Hubungkan server bacaan self-hosted dan tetap sinkronkan progres bacanya dengan Android Mihon Sync.",
    d6_h2: "6. Cara Pasang Ekstensi & Portable Plugins",
    d6_p1: "Mihon Sync tidak menyertakan sumber komik bawaan (Bring Your Own Repo / BYOR). Karena :source-api, NetworkHelper, dan ExtensionLoader dijaga 100% utuh, kamu bisa memasang ekstensi APK komunitas maupun plugin portabel non-APK dengan langkah berikut:",
    d6_apk_h3: "Opsi A: Ekstensi APK Mihon (Build Standard & Huawei No-GMS)",
    d6_apk_s1: "Buka More → Settings → Browse → Extension repos, lalu ketuk tombol Add (atau langsung klik tautan 1-klik tachiyomi://add-repo?url=... dari penyedia repo komunitas yang kamu percaya).",
    d6_apk_s2: "Tempel URL index.min.json dari repositori ekstensi pihak ketiga, lalu ketuk Add.",
    d6_apk_s3: "Buka tab Browse → Extensions, lalu tarik ke bawah (pull to refresh) hingga daftar ekstensi tampil.",
    d6_apk_s4: "Cari sumber yang diinginkan dan ketuk Install. Jika Android meminta izin Install unknown apps untuk pertama kali, izinkan lalu kembali untuk menyelesaikan pemasangan.",
    d6_apk_s5: "Jika muncul prompt keamanan tanda tangan, ketuk Trust agar ekstensi dapat berjalan.",
    d6_apk_s6: "Buka tab Browse → Sources. Jika sumber tidak langsung terlihat karena beda bahasa dengan HP-mu, ketuk ikon Filter di pojok kanan atas lalu aktifkan bahasanya (mis. Indonesian, English, Japanese).",
    d6_tip_t: "Tips Xiaomi / MIUI & Update Ekstensi Otomatis",
    d6_tip_b: "Jika pemasangan ekstensi gagal di Xiaomi/MIUI, ubah installer di More → Settings → Advanced → Extension installer ke Legacy. Untuk update ekstensi massal tanpa konfirmasi berulang di Android 12+, gunakan PackageInstaller atau Shizuku.",
    d6_port_h3: "Opsi B: Portable Plugins Non-APK & Aidoku .aix (Clean BYOR, Desktop & Web PWA)",
    d6_p2: "Cocok untuk build Clean (tanpa izin install APK), MSync Desktop, dan Web PWA, sekaligus bisa dipakai di Standard & No-GMS. Seluruh plugin diverifikasi SHA-256 dan berjalan aman di dalam sandbox Rust wasmi.",
    d6_port_s1: "Di Android, buka More → Settings → Browse → Portable plugin repos (Non-APK). Di MSync Desktop / Web PWA, buka menu Sources di sidebar kiri.",
    d6_port_s2: "Pilih Add signed repo, masukkan URL index.json (HTTPS) dari repo bertanda tangan Ed25519 (dan opsional kunci publik tersemat), lalu ketuk Verify & add—atau pilih Import .msync-src.json / paket Aidoku .aix langsung dari penyimpanan.",
    d6_port_s3: "Ketuk Install pada plugin yang diinginkan. Sumber akan langsung aktif di tab Browse sesuai kebijakan NSFW profil aktif (profil SFW otomatis menyembunyikan plugin dewasa).",
    d6_loc_h3: "Opsi C: Local Source (Komik Offline Tanpa Ekstensi)",
    d6_loc_p: "Simpan berkas komikmu di <Storage Location>/local/<Judul Manga>/<Bab>.cbz (atau folder gambar per bab), lalu buka Browse → Sources → Local source untuk langsung membacanya secara offline.",
    d6_disc_t: "Catatan BYOR (Bring Your Own Repo)",
    d6_disc_b: "Mihon Sync tidak menghosting, menyediakan, ataupun berafiliasi dengan repositori ekstensi pihak ketiga mana pun. Pastikan kamu hanya menambahkan repo dari sumber komunitas yang kamu percaya.",
    d7_h2: "7. Tracker & Alat Pustaka Lanjutan",
    d7_l1: "Import from Tracker: Impor seluruh daftar bacaan dari AniList atau MyAnimeList ke pustaka perangkat dengan pilihan source & kategori.",
    d7_l2: "Bulk Auto-Track: Pasangkan banyak judul sekaligus ke tracker dengan preview kandidat & switcher pencocokan manual.",
    d7_l3: "Library Duplicate Detector: Temukan judul duplikat lintas source/bahasa dan gabungkan dengan Smart Merge agar progress tertinggi tetap terjaga.",
    d7_l4: "Batch Source Migration: Pindahkan seluruh judul dari source yang down ke source alternatif sambil mempertahankan progress bab & halaman.",
    d8_h2: "8. FAQ & Troubleshooting",
    faq1_title: "Apakah aman dipasang berdampingan dengan Mihon resmi?",
    faq1_body: "Ya. Mihon Sync memakai package ID id.glcode.mihonsync dengan ikon & database terpisah, tidak akan menimpa data Mihon resmi (app.mihon). Build Nightly memakai id.glcode.mihonsync.debug.",
    faq2_title: "Halaman sumber terkena Cloudflare / gagal termuat?",
    faq2_body: "Buka halaman detail manga → ketuk ikon WebView (globe) di kanan atas untuk menyelesaikan verifikasi browser secara normal, lalu kembali dan muat ulang daftar bab. Mihon Sync tidak pernah melakukan bypass CAPTCHA otomatis.",
    faq3_title: "Kenapa muncul peringatan saat bulk library update?",
    faq3_body: "Batasi kategori yang diperbarui otomatis di Settings → Library agar ekstensi sumber tidak terkena rate limit (HTTP 429) atau blokir IP sementara. Circuit breaker bawaan juga melindungi sumber yang sedang down.",
    faq4_title: "Bagaimana jika gagal install update dari v0.21.3-sync.1 / sync.2?",
    faq4_body: "Kunci tanda tangan rilis resmi berubah setelah sync.2 sehingga Android menolak update langsung. Pastikan data sudah tersinkron ke cloud (atau buat backup .tachibk), copot aplikasi lama, lalu pasang APK terbaru.",
    faq5_title: "Apakah gambar unduhan muncul di Galeri foto HP?",
    faq5_body: "Tidak, selama berkas .nomedia ada di folder unduhan Mihon Sync. Jika galeri sempat memindai folder lama, pastikan file kosong bernama .nomedia berada di root folder downloads.",
    d9_h2: "9. Privasi & Keamanan",
    d9_box_t: "Prinsip Data Mihon Sync",
    d9_box_b: "Zero server sync perantara, zero pelacakan bacaan, dan kode 100% open-source di bawah lisensi Apache-2.0.",
    priv_1: "Transparan per varian build: Build No-GMS & Clean bebas GMS/Firebase sepenuhnya (zero telemetry), build Standard menyertakan Crashlytics opsional (opt-in), dan aplikasi tidak pernah mengumpulkan riwayat bacaanmu.",
    priv_2: "Kredensial terenkripsi di perangkat: Token OIDC, password WebDAV, dan secret key S3 disimpan menggunakan AndroidKeyStore AES-256-GCM.",
    priv_3: "Pencabutan token & kontrol penuh: Putuskan koneksi sync kapan saja untuk mencabut refresh token dan menghapus data remote langsung dari storage milikmu sendiri.",
    nav_faq: "FAQ",
    docs_full_faq_btn: "Buka Halaman FAQ Lengkap (43 Pertanyaan) →",
    faq_g_core: "Mihon Sync",
    faq_g_reader: "Fitur Reader & Pustaka",
    faq_g_sys: "Sistem & Bantuan",
    faq_c_general: "Umum",
    faq_c_sync: "Cloud Sync & Multi-Device",
    faq_c_vaults: "Multi-Profile & Vault",
    faq_c_library: "Library & Smart Updates",
    faq_c_browse: "Browse, Ekstensi & Lokal",
    faq_c_downloads: "Downloads",
    faq_c_reader: "Reader",
    faq_c_settings: "Settings, Storage & Masalah",
    faq_kicker: "FREQUENTLY ASKED QUESTIONS",
    faq_h1: "FAQ Mihon Sync",
    faq_lead:
      "Jawaban mendetail lengkap dengan urutan langkah menu, kotak peringatan, tips, dan diagram folder—seperti dokumentasi Mihon, disesuaikan penuh untuk ekosistem Mihon Sync.",
    faq_count_all: "43 Pertanyaan · 8 Kategori",
    faq_expand_all: "Buka Semua",
    faq_collapse_all: "Tutup Semua",
    faq_to_docs: "Panduan Install dari Nol →",
    faq_empty_t: "Tidak ada pertanyaan yang cocok",
    faq_empty_b:
      "Coba kata kunci lain (misal: install, unknown apps, iOS, WebDAV, Cloudflare, .nomedia, Shizuku, atau Vault) atau kosongkan kolom pencarian.",
    faq_more_t: "Masih ada kendala lain?",
    faq_more_b:
      "Cek panduan instalasi 5 langkah di halaman Panduan, atau laporkan bug beserta log diagnosis di GitHub Issues glc-works/mihon-sync.",
    fq_s1_h2: "1. Umum (General)",
    fq_g1_q: "Kenapa Mihon Sync tidak ada di Google Play Store?",
    fq_g1_a:
      "Ekstensi berbasis APK bertentangan dengan kebijakan konten Google Play, sehingga aplikasi berisiko diturunkan sewaktu-waktu. Karena itu build Standard & No-GMS didistribusikan resmi lewat GitHub Releases (serta Obtainium & in-app updater). Untuk ekosistem toko aplikasi ketat (seperti Huawei AppGallery), kami menyediakan varian Clean (BYOR) tanpa izin install APK eksternal.",
    fq_g2_q: "Apakah Mihon Sync tersedia untuk iPhone (iOS / iPadOS) & Desktop?",
    fq_g2_a:
      'Berbeda dari Mihon resmi yang hanya Android, ekosistem Mihon Sync menyediakan MSync Web PWA (glc-works.github.io/msync) yang bisa dipasang langsung lewat Safari iOS/iPadOS ("Add to Home Screen") serta MSync Desktop native (Tauri v2) untuk Linux, macOS, dan Windows. Semuanya menjalankan inti Rust msync-core yang sama dan sinkron 2 arah dengan Android.',
    fq_g3_q: "Apa itu Mihon Sync Nightly?",
    fq_g3_a:
      "Nightly adalah build pengembangan harian untuk mencoba fitur terbaru lebih awal. Aplikasi ini memakai package ID terpisah (id.glcode.mihonsync.debug) sehingga bisa dipasang berdampingan dengan versi Stable. Karena masih tahap pengembangan, selalu aktifkan Cloud Sync atau auto-backup .tachibk agar pustakamu tetap aman.",
    fq_g4_q: "Apakah bisa membaca Light Novel atau streaming Anime?",
    fq_g4_a:
      "Saat ini Mihon Sync berfokus menjadi pembaca manga, webtoon, dan komik berbasis gambar yang solid—tidak untuk streaming anime. Dukungan Novel Reader (EPUB/teks) sudah tercatat sebagai backlog RFC jangka panjang (#72) dan akan dipertimbangkan setelah ekosistem manga benar-benar matang.",
    fq_g5_q: "Apa bedanya Mihon Sync dengan Mihon resmi, dan aman dipasang bareng?",
    fq_g5_a:
      "Mihon Sync adalah fork open-source independen dari Mihon yang menambahkan Zero-Server Cloud Sync, Multi-Profile Encrypted Vaults, Batch Source Migration, Duplicate Detector, Bulk Auto-Track, varian Huawei No-GMS/Clean, serta Portable/Aidoku WASM plugins. Package ID-nya terpisah (id.glcode.mihonsync) dengan database sendiri sehingga 100% aman dipasang berdampingan dengan Mihon resmi (app.mihon).",
    fq_s2_h2: "2. Cloud Sync & Multi-Device",
    fq_c1_q: "Apakah data baca saya dikirim ke server milik developer?",
    fq_c1_a:
      "Tidak. Mihon Sync dirancang tanpa server sync perantara (zero-server). Perangkatmu menulis delta Gzipped JSONL (< 2 KB) langsung ke storage cloud milikmu sendiri (GLC Drive, WebDAV pribadi seperti Nextcloud/Synology/Koofr, atau S3/Cloudflare R2).",
    fq_c2_q: "Apa yang terjadi jika saya baca judul yang sama di 2 perangkat secara offline?",
    fq_c2_a:
      "Setiap perangkat hanya menulis ke foldernya sendiri (devices/<device_id>/) sehingga tidak pernah saling menimpa file di cloud. Saat kembali online, inti Rust msync-core menggabungkan perubahan secara deterministik (Last-Write-Wins + anti-zombie tombstones) sehingga progres halaman terbaru selalu terjaga.",
    fq_c3_q: "Bagaimana cara migrasi dari Mihon resmi tanpa kehilangan riwayat baca?",
    fq_c3_a:
      "Di Mihon resmi, buat backup .tachibk lewat More → Data and storage → Create backup. Lalu buka Mihon Sync → saat onboarding atau di Settings → Cloud Sync pilih Migrasi dari Mihon (.tachibk). Setelah selesai restore, aktifkan Cloud Sync agar seluruh pustaka langsung muncul di perangkat lain.",
    fq_c4_q: "Pilih GLC Drive, Custom WebDAV, atau S3 / Cloudflare R2?",
    fq_c4_a:
      "Pilih GLC Drive jika ingin login 1-klik paling praktis via OIDC PKCE. Pilih WebDAV jika sudah punya Nextcloud, Koofr, atau NAS Synology di rumah (gunakan App Password khusus). Pilih S3/R2 jika ingin bucket sendiri yang super cepat dan murah dengan AWS SigV4 langsung dari perangkat.",
    fq_s3_h2: "3. Multi-Profile & Stealth Vault",
    fq_v1_q: "Bagaimana cara kerja Stealth PIN Routing?",
    fq_v1_a:
      "Kamu bisa mengatur PIN unik untuk profil privat di More → Profiles. Saat layar kunci muncul, cukup masukkan PIN profil privat tersebut untuk langsung masuk ke vault tanpa menampilkan daftar profil rahasia di layar.",
    fq_v2_q: "Apakah isi Vault benar-benar terenkripsi di cloud storage?",
    fq_v2_a:
      "Ya. Seluruh data profil privat diturunkan kuncinya di perangkat memakai Argon2id dan dienkripsi end-to-end dengan XChaCha20-Poly1305 ke format .mse2 sebelum diunggah. Kategori, riwayat, dan outbox tracker vault juga terisolasi secara fail-closed dari profil utama.",
    fq_v3_q: "Bagaimana menyinkronkan Vault yang sama ke Desktop atau Web PWA?",
    fq_v3_a:
      "Tetapkan Sync Namespace ID kustom yang sama pada profil privat di Android dan di MSync Desktop/Web PWA, hubungkan ke cloud storage yang sama, lalu buka dengan passphrase/PIN vault tersebut.",
    fq_v4_q: "Bagaimana jika saya lupa PIN atau passphrase Vault?",
    fq_v4_a:
      "Karena enkripsi bersifat end-to-end zero-knowledge di perangkatmu sendiri, tidak ada server atau developer yang bisa mereset kunci vault .mse2. Pastikan kamu menyimpan passphrase cadangan di password manager sebelum menyimpan koleksi penting.",
    fq_s4_h2: "4. Library & Smart Updates",
    fq_l1_q: "Kenapa sebagian judul tidak dicek saat Global Update (Smart Updates)?",
    fq_l1_a:
      "Smart Updates mengurangi beban ke server sumber dengan hanya memperbarui judul yang memenuhi syarat: (1) sudah mulai dibaca minimal 1 bab, (2) berstatus Ongoing / belum Completed di sumber, (3) tidak punya bab belum dibaca, dan (4) sudah melewati jeda prediksi rilis bab berikutnya (ikon jam pasir). Kamu bisa menyesuaikan aturan ini di Settings → Library.",
    fq_l2_q: "Kenapa muncul peringatan saat bulk library update / error HTTP 429?",
    fq_l2_a:
      'Memperbarui ratusan judul sekaligus dapat memicu rate limit (HTTP 429) atau blokir IP sementara dari situs sumber. Batasi kategori yang ikut pembaruan otomatis di Settings → Library (misal hanya kategori "Reading"). Mihon Sync juga memiliki circuit breaker bawaan agar sumber yang sedang down tidak menghambat sumber sehat.',
    fq_l3_q: "Bagaimana cara membereskan judul duplikat atau migrasi banyak judul sekaligus?",
    fq_l3_a:
      "Gunakan Library Duplicate Detector bawaan Mihon Sync untuk menemukan judul ganda lintas bahasa/sumber lalu gabungkan dengan 1-tap Smart Merge (otomatis mempertahankan progres tertinggi). Jika sebuah sumber bermasalah, pakai 1-Tap Batch Source Migration untuk memindahkan banyak judul sekaligus tanpa kehilangan riwayat baca maupun bookmark.",
    fq_l4_q: "Apakah bisa mengimpor daftar bacaan dari AniList atau MyAnimeList?",
    fq_l4_a:
      "Bisa! Gunakan fitur Import from Tracker untuk menarik daftar manga dari AniList atau MyAnimeList langsung ke pustakamu, lalu gunakan Bulk Auto-Track untuk mencocokkan banyak judul sekaligus dengan preview kandidat dan switcher manual.",
    fq_s5_h2: "5. Browse, Ekstensi & Local Source",
    fq_b0_q: "Bagaimana cara memasang ekstensi / menambahkan repo ekstensi di Mihon Sync?",
    fq_b0_a:
      "Untuk ekstensi APK (build Standard & No-GMS): buka More → Settings → Browse → Extension repos → Add, tempel URL index.min.json dari repo pihak ketiga yang kamu percaya, lalu tarik refresh di Browse → Extensions dan ketuk Install → Trust. Untuk build Clean, Desktop, atau Web PWA: buka More → Settings → Browse → Portable plugin repos (Non-APK) (atau menu Sources di MSync) lalu tambahkan repo index.json bertanda tangan Ed25519 atau impor berkas .msync-src.json / Aidoku .aix. Lihat langkah lengkapnya di halaman Panduan bagian 6.",
    fq_b1_q: "Kenapa ekstensi / sumber yang sudah dipasang tidak muncul di daftar?",
    fq_b1_a:
      'Ada tiga penyebab paling umum: (1) Bahasa sumber berbeda dari bahasa HP—buka Browse → Sources → ketuk ikon Filter lalu aktifkan bahasa sumber tersebut; (2) Sumber bersifat NSFW—aktifkan "Show in sources and extensions list" di More → Settings → Browse; (3) Di Mihon Sync, profil non-NSFW memblokir sumber dewasa secara ketat, jadi pindah ke profil yang mengizinkan NSFW.',
    fq_b2_q: "Apa beda Ekstensi APK Mihon, Portable Plugins, dan Aidoku (.aix)?",
    fq_b2_a:
      "Ekstensi APK Mihon (mis. repo komunitas) bekerja 100% normal di build Standard & No-GMS tanpa perubahan :source-api. Portable Plugins (.msync-src.json bertanda tangan Ed25519) dan paket Aidoku (.aix) berjalan aman di dalam sandbox Rust wasmi sehingga bisa dipakai di build Clean (BYOR), Desktop, maupun Web PWA.",
    fq_b3_q: "Halaman sumber terkena Cloudflare atau gagal termuat?",
    fq_b3_a:
      "Buka halaman detail manga → ketuk ikon WebView (globe) di kanan atas untuk menyelesaikan verifikasi browser secara normal, lalu kembali dan muat ulang daftar bab. Mihon Sync tidak pernah melakukan bypass CAPTCHA atau anti-bot secara otomatis.",
    fq_b4_q: "Cara impor komik lokal (Local Source) dan mengatasi cover lokal yang kosong?",
    fq_b4_a:
      "Letakkan folder komik di <Storage Location>/local/<Judul Manga>/<Bab>.cbz (atau folder gambar). Jika folder tidak terlihat, buat manual lewat File Manager. Bila cover lokal tampil kosong: pastikan bab bisa dibuka, keluarkan dulu judul dari Library, jalankan More → Settings → Advanced → Clear database (hanya membersihkan judul non-library), lalu buka lagi di Browse → Local source dan tambahkan kembali.",
    fq_s6_h2: "6. Downloads (Unduhan)",
    fq_d1_q: "Kenapa tidak bisa mengunduh banyak bab secara paralel dari satu sumber yang sama?",
    fq_d1_a:
      "Unduhan paralel ke satu sumber yang sama sengaja dibatasi untuk mencegah IP ban akibat terlalu banyak request bersamaan. Meski begitu, aplikasi tetap dapat mengunduh secara paralel dari hingga 5 sumber berbeda sekaligus.",
    fq_d2_q: "Kenapa unduhan berhenti di tengah jalan atau file unduhan tidak terdeteksi?",
    fq_d2_a:
      "Unduhan terhenti biasanya karena koneksi terputus atau sumber sedang bermasalah (cek notifikasi error). Jika unduhan lama tidak terdeteksi, pastikan lokasi penyimpanan/SD card terbaca, cek apakah nama sumber atau judul berubah di situs asal, lalu jalankan More → Settings → Advanced → Reindex downloads.",
    fq_d3_q: "Bagaimana mengelola antrean unduhan & bisakah pakai Internal + SD Card sekaligus?",
    fq_d3_a:
      "Buka More → Download queue untuk membatalkan atau mengatur ulang antrean (tekan tahan dan seret ikon = di samping item). Aplikasi hanya memakai satu lokasi penyimpanan aktif; penyimpanan internal sangat disarankan dibanding SD card karena jauh lebih cepat dan stabil di Android modern.",
    fq_d4_q: "Kenapa halaman komik yang diunduh muncul di Galeri foto HP?",
    fq_d4_a:
      "Secara default aplikasi membuat file .nomedia agar galeri mengabaikan folder unduhan. Jika galeri masih memindai gambar, buat file kosong bernama tepat .nomedia di dalam folder downloads (atau folder local untuk Local Source), lalu muat ulang aplikasi Galeri.",
    fq_d5_q: "Bagaimana struktur penamaan file unduhan di penyimpanan?",
    fq_d5_a:
      'Bab disimpan sebagai downloads/<Nama Sumber>/<Judul Manga>/<Nama Bab> (<6-digit hash>).cbz (atau dengan awalan nama scanlator). Karakter khusus seperti * : < > ? \\ | / otomatis diganti garis bawah (_) agar kompatibel lintas OS. Jika memakai filesystem yang bermasalah dengan huruf non-ASCII, aktifkan "Disallow non-English filenames" di Settings → Advanced.',
    fq_s7_h2: "7. Reader (Pembaca)",
    fq_r1_q: "Kenapa halaman manga tidak mau termuat di Reader?",
    fq_r1_a:
      "Selain kendala jaringan, kadang gambar tertentu gagal didekode sementara atau token sesi sumber kadaluarsa. Coba keluar lalu masuk kembali ke Reader; jika masih gagal, buka lewat ikon WebView untuk mengecek apakah situs sumber sedang error atau meminta verifikasi Cloudflare.",
    fq_r2_q: "Apakah bisa menampilkan 2 halaman sekaligus (Dual-Page)?",
    fq_r2_a:
      'Mode dual-page otomatis belum tersedia di Reader Android karena inkonsistensi dimensi halaman dari berbagai scanlator. Untuk halaman lebar (double spread), kamu bisa mengatur "Split wide pages", "Rotate wide pages to fit", dan "Automatically zoom into wide images" di Settings → Reader.',
    fq_r3_q: "Apakah posisi halaman terakhir ikut tersinkron ke perangkat lain?",
    fq_r3_a:
      "Ya. Setiap perubahan bab selesai dibaca maupun nomor halaman terakhir dicatat sebagai operasi delta CHAPTER_PROGRESS, lalu disinkronkan ke Android lain, MSync Desktop, maupun Web PWA.",
    fq_s8_h2: "8. Settings, Storage & Troubleshooting",
    fq_t1_q: "Kenapa tidak bisa mengambil screenshot di dalam aplikasi?",
    fq_t1_a:
      "Fitur perlindungan layar sedang aktif. Matikan opsi Secure Screen di More → Settings → Security and privacy jika kamu ingin mengizinkan screenshot (atau setel ke Incognito only).",
    fq_t2_q: "Apa itu DNS over HTTPS (DoH) dan perbedaan Installer (Legacy / PackageInstaller / Shizuku)?",
    fq_t2_a:
      "DNS over HTTPS (More → Settings → Advanced) mengenkripsi permintaan DNS lewat HTTPS untuk privasi lebih baik dan membantu melewati pemblokiran DNS sederhana dari ISP. Untuk installer ekstensi: PackageInstaller adalah pilihan utama (tanpa prompt berulang di Android 12+); Legacy adalah fallback jika PackageInstaller bermasalah (default di MIUI/Xiaomi); Shizuku memungkinkan pemasangan/pembaruan otomatis tanpa root.",
    fq_t3_q: "Kenapa tidak boleh memilih folder Downloads/Documents sebagai Storage Location & apa itu Scoped Storage?",
    fq_t3_a:
      "Sejak Android 11, sistem memberlakukan Scoped Storage yang membatasi akses aplikasi ke root penyimpanan dan folder sistem seperti Downloads atau Documents. Buat folder khusus di tingkat teratas (mis. /Internal Storage/MihonSync/) lalu pilih folder tersebut—di dalamnya aplikasi otomatis membuat subfolder autobackup/, downloads/, dan local/. Untuk performa terbaik di bawah Scoped Storage, gunakan penyimpanan internal daripada SD card.",
    fq_t4_q: "Gagal install pembaruan dari v0.21.3-sync.1 atau sync.2?",
    fq_t4_a:
      "Kunci tanda tangan rilis resmi berubah setelah sync.2 sehingga Android menolak upgrade langsung. Pastikan pustakamu sudah tersinkron ke Cloud Sync (atau buat backup .tachibk terlebih dahulu), copot versi lama, lalu pasang APK rilis terbaru.",
  },
  en: {
    nav_home: "Home",
    nav_download: "Download",
    nav_docs: "Docs",
    nav_changelogs: "Changelogs",
    nav_community: "Community",
    home_kicker: "OPEN-SOURCE MIHON FORK + RUST MSYNC-CORE",
    home_h1: "One library. Every screen. Zero sync server.",
    home_lead:
      "Sync reading history, page position, categories, trackers, and multi-profile encrypted vaults directly to your own GLC Drive, WebDAV, or S3—keeping 100% Mihon extension & backup compatibility.",
    st_zero: "ZERO SERVER!",
    st_delta: "DELTA < 2 KB",
    st_ext: "100% MIHON EXTENSIONS",
    hero_bubble: "Read on the train on Android, pick up on your laptop at the exact page!",
    showcase_title: "LIVE PREVIEW · DESKTOP + ANDROID",
    showcase_badge: "IN SYNC ACROSS EVERY SCREEN",
    comic_kicker: "HOW IT WORKS · 3 PANELS",
    comic_h2: "From the morning train to late-night desk reading, your story never breaks.",
    comic_sub:
      "No mysterious third-party server—just tiny delta packets gliding straight through your own cloud storage.",
    c1_t: "On the Go · Android (Mihon Sync)",
    c1_b: "Read with your favorite Mihon extensions. The moment you turn a page, progress is queued locally.",
    c2_t: "Glides < 2 KB · Your Own Cloud",
    c2_b: "A tiny Gzipped JSONL delta (or E2E-encrypted .mse2 vault) lands straight in your GLC Drive, WebDAV, or S3/R2.",
    c3_t: "Back Home · Desktop & Web PWA",
    c3_b: "Open your laptop or iPad—your library, covers, categories, and exact last page are already waiting.",
    skip_main: "Skip to main content",
    home_cta_dl: "Download for Android",
    home_cta_guide: "Install Guide (5 Steps)",
    home_cta_all_dl: "All Versions & QR",
    home_cta_pwa: "Open Web PWA ↗",
    home_cta_docs: "Read the Docs",
    smart_detecting: "Detecting your device…",
    smart_switch_btn: "Wrong device? Pick another ▾",
    smart_rec_badge: "RECOMMENDED FOR THIS DEVICE",
    post_dl_title: "Download started! What to do next:",
    post_dl_body: 'Open the .apk once downloaded → enable "Install unknown apps" → create a MihonSync folder → add an extension repo.',
    post_dl_guide: "Open 5-Step Install Guide →",
    post_dl_faq: "Extensions Install FAQ",
    home_platforms_label: "Available on:",
    hero_try_pwa: "Try Live in Browser ↗",
    hero_flagship_cap: "MSync Desktop & Web PWA — library & chapter progress synced 2-way.",
    hero_phone_cap: "Mobile · MSync Web PWA (iOS & Android)",
    hero_flagship_dl: "Linux · macOS · Windows →",
    sim_btn_read: "Simulate Read +1 Ch",
    sim_btn_reset: "Reset",
    sim_metric_payload: "Delta Payload",
    sim_metric_seq: "Op Sequence",
    sim_sakamoto_init: "Ch. 204 · Page 18/20",
    sim_kagura_meta: "Ch. 71 · Page 12/19",
    stor_kicker: "BRING YOUR OWN STORAGE",
    stor_h2: "Bring your own storage. Zero intermediary server.",
    stor_sub:
      "Each device only writes to its own remote folder (devices/<id>/), eliminating write races, keeping bandwidth tiny, and ensuring your reading data never sits on a third-party sync server.",
    stor_glc: "1-click OIDC PKCE sign-in with mailbox selection and automatic refresh-token revocation on disconnect.",
    stor_webdav: "Works with Nextcloud, Koofr, Synology NAS, or any personal WebDAV server with lazy MKCOL.",
    stor_s3: "Full AWS SigV4 support for Cloudflare R2, MinIO, AWS S3, and Backblaze B2.",
    stor_servers: "Desktop & Web PWA clients connect directly to self-hosted manga servers via a CORS-free native bridge.",
    guar_1: "Zero telemetry & Crashlytics",
    guar_2: "Credentials encrypted in AndroidKeyStore AES-256-GCM",
    guar_3: "Automatic outbox pruning & anti-zombie tombstones",
    vault_kicker: "MULTI-PROFILE ENCRYPTED VAULTS",
    vault_h2: "Unlimited profiles. Full E2E-encrypted stealth vaults.",
    vault_lead:
      "Separate your main library from private collections using Stealth PIN routing. Private vaults are end-to-end encrypted with Argon2id + XChaCha20-Poly1305 before leaving your device.",
    vault_b1: "Fail-closed isolation: vault categories, reading history, and trackers never leak into your main profile.",
    vault_b2: "Encrypted .mse2 bundles pair seamlessly across Android, Desktop, and Web via Sync Namespace ID.",
    vault_b3: "Strict per-profile NSFW policy: safe profiles block listing and execution of adult sources.",
    vault_panel_label: "Profile Isolation Inspector",
    vault_tab_main: "Main Profile",
    vault_tab_priv: "Stealth Vault",
    cap_kicker: "BUILT BEYOND UPSTREAM MIHON",
    cap_h2: "Modern library power tools built for hundreds to thousands of series.",
    cap_sub: "All fork features live cleanly in isolated feature layers without altering :source-api or .tachibk backup compatibility.",
    cap1_t: "Library Duplicate Detector",
    cap1_b: "Automatically find cross-language and cross-source duplicates using tracker anchors & title matching, with 1-tap Smart Merge.",
    cap2_t: "1-Tap Batch Source Migration",
    cap2_b: "Move multiple series off broken sources at once while keeping reading history, page progress, and bookmarks intact.",
    cap3_t: "Import & Bulk Auto-Track",
    cap3_b: "Import libraries from AniList & MyAnimeList, match titles in bulk with candidate previews, and sync trackers 2-way.",
    cap4_t: "3-Tab Browse & Source Groups",
    cap4_b: "Faster multi-source global search with custom source groups, cross-language tag filtering, and saved searches.",
    cap5_t: "Portable & Aidoku WASM Plugins",
    cap5_b: "Alongside 100% Mihon APK extensions, run Ed25519-signed portable plugins and Aidoku .aix packages inside a Rust wasmi sandbox.",
    cap6_t: "Stats Infographics & For You",
    cap6_b: "14-day activity breakdowns, reading streaks, score distributions, and on-device discovery tailored to your taste.",
    arch_kicker: "OPEN ARCHITECTURE · INSPECT & FORK IT",
    arch_h2: "One Rust core. Open to audit, self-host, or fork.",
    arch_lead:
      "Sync protocol v1, vault cryptography, chapter normalization, and the plugin sandbox compile from a single Rust workspace (msync-core) to Android JNI (UniFFI) and Browser/Desktop WebAssembly (3.9 MB).",
    cmp_kicker: "SIDE-BY-SIDE COMPARISON",
    cmp_h2: "Official Mihon vs Mihon Sync",
    cmp_sub: "Both install cleanly side-by-side on the same phone with isolated databases, and migrating from official Mihon takes a single .tachibk file.",
    cmp_col_feat: "Capability",
    cmp_col_mihon: "Official Mihon",
    cmp_col_sync: "Mihon Sync",
    cmp_r1_k: "Package ID & Install",
    cmp_r1_v: "(side-by-side, safe)",
    cmp_r2_k: "Mihon Extensions & .tachibk Backups",
    cmp_yes: "Fully supported",
    cmp_r2_v: "100% compatible + Portable/Aidoku WASM",
    cmp_r3_k: "Cross-Device Sync",
    cmp_r3_m: "Manual backups",
    cmp_r3_v: "Automatic delta sync (GLC Drive, WebDAV, S3/R2)",
    cmp_r4_k: "Desktop & iOS/Web Companion",
    cmp_r4_m: "Android only",
    cmp_r4_v: "Linux, macOS, Windows (Tauri) + Web PWA",
    cmp_r5_k: "Multi-Profile Encrypted Vaults",
    cmp_r5_v: "Unlimited profiles + Stealth PIN (.mse2)",
    cmp_r6_k: "Huawei / No-GMS Variants",
    cmp_r6_m: "FOSS build",
    cmp_r6_v: "Standard, No-GMS (HarmonyOS), & Clean (BYOR)",
    cmp_r7_k: "Batch Migration & Duplicate Detector",
    cmp_r7_m: "Single-title migrate",
    cmp_r7_v: "Batch migrate, Smart Merge, Bulk Auto-Track",
    cta_h2: "Ready to pick up right where you left off?",
    cta_p: "Install Mihon Sync on Android, connect your storage backend, and keep reading on Desktop or Web PWA.",
    cta_dl: "Open Download Center",
    cta_mig: "Mihon Migration Guide",
    footer_desc: "Open-source Mihon fork with zero-server multi-device sync. Maintained by GLC Works.",
    foot_product: "Product",
    foot_docs: "Documentation",
    foot_open: "Open Source",
    footer_disclaimer: "This application hosts zero manga content.",
    dl_kicker: "MULTI-PLATFORM DOWNLOAD CENTER",
    dl_h1: "Download Mihon Sync & MSync",
    dl_lead:
      "Pick the Android build for your device (Standard, Huawei No-GMS, or Clean BYOR), or grab MSync Desktop to read & sync on Linux, macOS, and Windows.",
    ch_stable: "Stable",
    ch_nightly: "Nightly",
    ch_stable_note: "Tested release. Recommended for everyday use.",
    ch_nightly_note: "Latest daily build for trying new features. Installs separately (id.glcode.mihonsync.debug).",
    ch_none: "No release published in this channel yet.",
    dl_primary_title: "Standard APK (ARM64-v8a) · Recommended",
    dl_primary_sub: "Most modern 64-bit Android phones & tablets",
    dl_nogms_title: "No-GMS APK (Huawei / HarmonyOS 2–4)",
    dl_nogms_sub: "Zero Google Play Services & Firebase; keeps OIDC & in-place upgrades working",
    dl_clean_title: "Clean APK (AppGallery / Non-APK BYOR)",
    dl_clean_sub: "Zero APK-installer permissions; runs portable .msync-src.json & Aidoku .aix plugins",
    dl_universal_title: "Universal APK (All CPUs)",
    dl_universal_sub: "Covers ARM64, ARMv7, and x86_64 in one package",
    btn_download: "Download",
    fact_package: "Package ID",
    fact_android: "Minimum Android",
    fact_engine: "Core Engine",
    obtainium_label: "Auto-update via Obtainium:",
    obtainium_preset: "JSON Preset",
    copy_repo: "Copy Repo URL",
    copied: "Copied!",
    dl_github_title: "GitHub Releases ↗",
    upgrade_title: "Upgrading from v0.21.3-sync.1 or sync.2",
    upgrade_note:
      "Uninstall sync.1/sync.2 first because the signing key changed after sync.2. Your cloud-synced library restores automatically after signing in again.",
    qr_heading: "Scan QR from Phone",
    qr_sub: "Reading this on a computer? Pick a variant and scan straight from your phone camera.",
    qr_enlarge: "Enlarge QR",
    qr_modal_title: "Scan to Download APK",
    qr_modal_sub: "Point your Android / Huawei phone camera to download the latest APK directly.",
    qr_close: "Close",
    desk_h2: "Desktop & Web PWA",
    desk_sub:
      "Access the same Mihon Sync library on Linux, macOS, Windows, or iOS/iPadOS Safari. Supports 2-way sync, .mse2 vaults, Suwayomi, Komga, and CORS-free portable plugins.",
    desk_pwa_sub: "Runs directly in iOS Safari, iPadOS, Chrome, or Firefox with zero install.",
    dl_notes_h2: "Latest Release Highlights",
    dl_notes_all: "View full changelog history →",
    loading_date: "Loading latest release…",
    prerelease_tag: "Pre-release",
    release_tag: "Stable release",
    doc_g_start: "Getting Started",
    doc_g_adv: "Advanced",
    doc_g_help: "Help",
    doc_s_start: "Quick Start & APK Variants",
    doc_s_mig: "Migrating from Mihon (.tachibk)",
    doc_s_sync: "Cloud Sync Setup",
    doc_s_vault: "Multi-Profile & Stealth Vaults",
    doc_s_desk: "Desktop & Web PWA",
    doc_s_ext: "Extensions & Portable Plugins",
    doc_s_track: "Trackers & Library Tools",
    doc_s_faq: "FAQ & Troubleshooting",
    doc_s_sec: "Privacy & Security",
    doc_kicker: "DOCUMENTATION & GUIDES",
    doc_h1: "Mihon Sync Guides",
    doc_lead:
      "Everything you need to install Mihon Sync, migrate your existing Mihon library, set up cross-device sync, and troubleshoot common issues.",
    cl_kicker: "RELEASE HISTORY",
    cl_h1: "Changelogs",
    cl_lead:
      "Multi-version release notes fetched live from GitHub Releases for Android Stable, Android Nightly, and MSync Desktop.",
    cl_tab_stable: "Android Stable",
    cl_tab_nightly: "Android Nightly",
    cl_tab_desktop: "MSync Desktop",
    d1_h2: "1. Beginner Install Guide & APK Variants",
    dl_first_title: "First time installing? Follow the 5-Step Setup Guide",
    dl_first_body: 'Covers enabling "Install unknown apps", picking the right storage folder, adding extension repositories, and reading your first chapter.',
    dl_first_btn: "Open 5-Step Install Guide →",
    dl_first_faq: "Extensions Install FAQ",
    d1_p1: "Mihon Sync requires Android 8.0 (API 26) or higher and installs as a separate app (id.glcode.mihonsync), so it never overwrites official Mihon (app.mihon).",
    d1_l1: "Standard ARM64-v8a (Recommended): Best fit for almost all modern 64-bit Android phones & tablets. Smaller download and faster install.",
    d1_l2: "No-GMS (Huawei / HarmonyOS 2–4): Built without Google Play Services or Firebase using the same package ID so GLC OIDC callbacks and in-place upgrades keep working.",
    d1_l3: "Clean (AppGallery / BYOR): Zero external APK-installer permissions; uses portable .msync-src.json and Aidoku .aix sandboxed plugins.",
    d1_l4: "Universal: Bundles all CPU ABIs (ARM64, ARMv7, x86_64) if you are unsure about your device architecture.",
    d1_tip_t: "Automatic Updates",
    d1_tip_b: "Mihon Sync includes an in-app updater (supporting multi-version cumulative changelogs via static feeds). You can also track https://github.com/glc-works/mihon-sync in Obtainium.",
    d2_h2: "2. Migrating from Official Mihon (.tachibk)",
    d2_p1: "Because Mihon Sync preserves 100% compatibility with the .tachibk backup format, your entire library, categories, reading history, page progress, trackers, and extension repos move over in seconds:",
    d2_s1: "In official Mihon, open More → Data and storage → Create backup (or use the latest file in your autobackup folder).",
    d2_s2: "Open Mihon Sync → during onboarding or under Settings → Cloud Sync, tap Migrate from Mihon (.tachibk) and pick that backup file.",
    d2_s3: "Once restored, enable Cloud Sync. Mihon Sync compacts and uploads your library to your cloud storage so tablets, second phones, and Desktop catch up automatically.",
    d3_h2: "3. Cloud Sync Setup (Zero-Server)",
    d3_p1: "Each device writes only to its own folder (devices/<device_id>/) in Gzipped JSONL (< 2 KB per delta) with deterministic Last-Write-Wins (LWW) merging and anti-zombie tombstones.",
    d3_glc_h3: "Option A: 1-Click GLC Account → GLC Drive",
    d3_glc_p: "Open Settings → Cloud Sync → Sign in with GLC Account. Authenticate via OIDC PKCE (account.glcode.id), pick your mailbox/drive if you have multiple, and tap Sync. Disconnecting revokes the refresh token automatically.",
    d3_dav_h3: "Option B: Custom WebDAV (Nextcloud, Koofr, Synology NAS)",
    d3_dav_p: "Enter your HTTPS base folder URL (e.g. https://cloud.example.com/remote.php/dav/files/user/msync/), username, and dedicated App Password instead of your main account password.",
    d3_s3_h3: "Option C: Custom S3-Compatible (Cloudflare R2, MinIO, AWS S3, Backblaze B2)",
    d3_s3_p: "Fill in Endpoint URL, Region (e.g. auto for Cloudflare R2), Bucket, Access Key ID, and Secret Access Key. Requests are signed directly on-device with AWS SigV4.",
    d4_h2: "4. Multi-Profile Vaults & Stealth PIN",
    d4_p1: "Create unlimited library profiles under More → Profiles to separate everyday reading from private or NSFW collections.",
    d4_l1: "Stealth PIN Routing: Enter a private profile's PIN on the lock screen to jump straight into it without ever exposing hidden profile names.",
    d4_l2: "End-to-End Encryption (.mse2): Private profile keys are derived with Argon2id and encrypted with XChaCha20-Poly1305 before uploading to cloud storage.",
    d4_l3: "Cross-Device Pairing: Assign the same custom Sync Namespace ID on Android, Desktop, and Web PWA to keep the same vault synced safely.",
    d4_l4: "Fail-Closed Isolation: Library entries, history, categories, and tracker outboxes never bleed across profiles.",
    d5_h2: "5. MSync Desktop (Tauri v2) & Web PWA",
    d5_p1: "The cross-platform companion glc-works/msync runs the exact same Rust msync-core v0.5.1 engine compiled to WebAssembly (3.9 MB).",
    d5_l1: "Desktop (Linux, macOS, Windows): Uses a CORS-free native HTTP bridge (msync_native_fetch) hardened with SSRF DNS pinning and HTTPS downgrade blocking.",
    d5_l2: "Web PWA (iOS / iPadOS / Browser): Open glc-works.github.io/msync and choose Add to Home Screen.",
    d5_l3: "Suwayomi & Komga: Connect self-hosted manga servers while keeping reading progress synced with Android Mihon Sync.",
    d6_h2: "6. How to Install Extensions & Portable Plugins",
    d6_p1: "Mihon Sync ships with zero bundled manga sources (Bring Your Own Repo / BYOR). Because :source-api, NetworkHelper, and ExtensionLoader remain 100% untouched, you can install community APK extensions or non-APK portable plugins with the steps below:",
    d6_apk_h3: "Option A: Mihon APK Extensions (Standard & Huawei No-GMS Builds)",
    d6_apk_s1: "Open More → Settings → Browse → Extension repos, then tap Add (or click a 1-tap tachiyomi://add-repo?url=... link from a community repository you trust).",
    d6_apk_s2: "Paste the third-party repository's index.min.json URL and tap Add.",
    d6_apk_s3: "Switch to Browse → Extensions and pull down to refresh until the extension list loads.",
    d6_apk_s4: "Find the source you want and tap Install. If Android asks for Install unknown apps permission the first time, grant it and return to finish installing.",
    d6_apk_s5: "When prompted to verify the extension signature, tap Trust so the extension can run.",
    d6_apk_s6: "Open Browse → Sources. If a source is hidden because its language differs from your device language, tap the Filter icon in the top-right and enable its language (e.g. English, Indonesian, Japanese).",
    d6_tip_t: "Xiaomi / MIUI Tip & Automatic Extension Updates",
    d6_tip_b: "If extension installs fail on Xiaomi/MIUI, switch More → Settings → Advanced → Extension installer to Legacy. For prompt-free batch updates on Android 12+, use PackageInstaller or Shizuku.",
    d6_port_h3: "Option B: Non-APK Portable Plugins & Aidoku .aix (Clean BYOR, Desktop & Web PWA)",
    d6_p2: "Ideal for Clean builds (zero APK-installer permissions), MSync Desktop, and Web PWA—and also supported on Standard & No-GMS. Every plugin is SHA-256 verified and runs safely inside a Rust wasmi sandbox.",
    d6_port_s1: "On Android, open More → Settings → Browse → Portable plugin repos (Non-APK). On MSync Desktop / Web PWA, open Sources in the left sidebar.",
    d6_port_s2: "Tap Add signed repo, enter the HTTPS index.json URL of an Ed25519-signed repository (plus optional pinned public key), and tap Verify & add—or tap Import .msync-src.json / Aidoku .aix directly from local storage.",
    d6_port_s3: "Tap Install on any plugin you want. Sources appear immediately under Browse according to your active profile's NSFW policy (SFW profiles automatically hide adult plugins).",
    d6_loc_h3: "Option C: Local Source (Offline Comics Without Extensions)",
    d6_loc_p: "Place your comic archives in <Storage Location>/local/<Series Title>/<Chapter>.cbz (or image folders per chapter), then open Browse → Sources → Local source to read offline.",
    d6_disc_t: "BYOR (Bring Your Own Repo) Notice",
    d6_disc_b: "Mihon Sync does not host, provide, or endorse any third-party extension repository. Only add repositories from community maintainers you trust.",
    d7_h2: "7. Trackers & Smart Library Tools",
    d7_l1: "Import from Tracker: Pull your AniList or MyAnimeList manga list into your device library with source & category pickers.",
    d7_l2: "Bulk Auto-Track: Match multiple series at once with candidate previews and manual override switching.",
    d7_l3: "Library Duplicate Detector: Detect cross-source and cross-language duplicates and merge them with Smart Merge while keeping highest progress.",
    d7_l4: "Batch Source Migration: Migrate multiple series off broken sources at once without losing chapters read or page bookmarks.",
    d8_h2: "8. FAQ & Troubleshooting",
    faq1_title: "Is it safe to install alongside official Mihon?",
    faq1_body: "Yes. Mihon Sync uses package ID id.glcode.mihonsync with its own icon and database, so it never overwrites official Mihon (app.mihon). Nightly uses id.glcode.mihonsync.debug.",
    faq2_title: "Source pages stuck on Cloudflare or failing to load?",
    faq2_body: "Open the manga details screen → tap the WebView (globe) icon in the top-right to complete the normal browser check, then return and refresh chapters. Mihon Sync never attempts automated CAPTCHA bypasses.",
    faq3_title: "Why does bulk library update show a warning?",
    faq3_body: "Limit auto-updated categories under Settings → Library to avoid hitting source rate limits (HTTP 429) or temporary IP blocks. The built-in circuit breaker also isolates failing sources.",
    faq4_title: "Update fails when upgrading from v0.21.3-sync.1 or sync.2?",
    faq4_body: "The official release signing key changed after sync.2 so Android rejects in-place upgrades. Make sure your data is synced to cloud (or create a .tachibk backup), uninstall the old build, and install the latest APK.",
    faq5_title: "Will downloaded chapters appear in my phone's Photo Gallery?",
    faq5_body: "No, as long as a .nomedia file exists in your Mihon Sync downloads folder. If the gallery scanned an older folder, ensure an empty .nomedia file sits at the root of your downloads directory.",
    d9_h2: "9. Privacy & Security",
    d9_box_t: "Mihon Sync Data Principles",
    d9_box_b: "Zero intermediary sync servers, zero reading telemetry, and 100% open-source Apache-2.0 code.",
    priv_1: "Transparent by build variant: No-GMS & Clean builds omit GMS/Firebase completely (zero telemetry), Standard builds include optional opt-in Crashlytics, and the app never collects your reading history.",
    priv_2: "On-device credential encryption: OIDC tokens, WebDAV passwords, and S3 secret keys are protected with AndroidKeyStore AES-256-GCM.",
    priv_3: "Token revocation & full ownership: Disconnect sync anytime to revoke refresh tokens and delete remote files directly from your own storage.",
    nav_faq: "FAQ",
    docs_full_faq_btn: "Open Full FAQ Center (43 Questions) →",
    faq_g_core: "Mihon Sync",
    faq_g_reader: "Reader & Library",
    faq_g_sys: "System & Help",
    faq_c_general: "General",
    faq_c_sync: "Cloud Sync & Multi-Device",
    faq_c_vaults: "Multi-Profile & Vaults",
    faq_c_library: "Library & Smart Updates",
    faq_c_browse: "Browse, Extensions & Local",
    faq_c_downloads: "Downloads",
    faq_c_reader: "Reader",
    faq_c_settings: "Settings, Storage & Issues",
    faq_kicker: "FREQUENTLY ASKED QUESTIONS",
    faq_h1: "Mihon Sync FAQ",
    faq_lead:
      "Detailed handbook-style answers with step-by-step menu paths, cautions, tips, and folder diagrams—modeled after Mihon's docs and tailored for the Mihon Sync ecosystem.",
    faq_count_all: "43 Questions · 8 Categories",
    faq_expand_all: "Expand All",
    faq_collapse_all: "Collapse All",
    faq_to_docs: "5-Step Install Guide →",
    faq_empty_t: "No matching questions",
    faq_empty_b:
      "Try another keyword (such as install, unknown apps, iOS, WebDAV, Cloudflare, .nomedia, Shizuku, or Vault) or clear the search box.",
    faq_more_t: "Still running into an issue?",
    faq_more_b:
      "Check the 5-step beginner install guide on the Docs page, or file a bug report with diagnosis logs on glc-works/mihon-sync GitHub Issues.",
    fq_s1_h2: "1. General",
    fq_g1_q: "Why isn't Mihon Sync on the Google Play Store?",
    fq_g1_a:
      "APK-based extensions conflict with Google Play's content policies, creating constant takedown risk. Standard & No-GMS builds are distributed officially via GitHub Releases (plus Obtainium & our in-app updater). For strict store environments (such as Huawei AppGallery), we provide the Clean (BYOR) variant with zero external APK installer permissions.",
    fq_g2_q: "Is Mihon Sync available for iPhone (iOS / iPadOS) & Desktop?",
    fq_g2_a:
      'Unlike official Mihon which is Android-only, the Mihon Sync ecosystem includes MSync Web PWA (glc-works.github.io/msync) installable directly from iOS/iPadOS Safari ("Add to Home Screen") plus native MSync Desktop (Tauri v2) for Linux, macOS, and Windows. All clients share the same Rust msync-core engine and sync 2-way with Android.',
    fq_g3_q: "What is Mihon Sync Nightly?",
    fq_g3_a:
      "Nightly is the latest daily development build for trying upcoming features early. It uses a separate package ID (id.glcode.mihonsync.debug) so it installs safely alongside Stable. Because it is pre-release software, always keep Cloud Sync or .tachibk auto-backups enabled.",
    fq_g4_q: "Can I read Light Novels or stream Anime?",
    fq_g4_a:
      "Mihon Sync currently focuses on being a rock-solid image-based manga, webtoon, and comic reader—not an anime streamer. Native Novel Reader (EPUB/text) support is tracked as a long-term backlog RFC (#72) once the manga ecosystem is fully mature.",
    fq_g5_q: "How is Mihon Sync different from official Mihon, and can both be installed together?",
    fq_g5_a:
      "Mihon Sync is an independent open-source fork of Mihon adding Zero-Server Cloud Sync, Multi-Profile Encrypted Vaults, Batch Source Migration, Duplicate Detector, Bulk Auto-Track, Huawei No-GMS/Clean builds, and Portable/Aidoku WASM plugins. It uses a separate package ID (id.glcode.mihonsync) and database, so it installs safely side-by-side with official Mihon (app.mihon).",
    fq_s2_h2: "2. Cloud Sync & Multi-Device",
    fq_c1_q: "Is my reading data sent to a developer-hosted server?",
    fq_c1_a:
      "No. Mihon Sync is strictly zero-server. Your devices write tiny Gzipped JSONL deltas (< 2 KB) directly to cloud storage you control (GLC Drive, your own WebDAV like Nextcloud/Synology/Koofr, or S3/Cloudflare R2).",
    fq_c2_q: "What happens if I read the same series offline on 2 devices and sync later?",
    fq_c2_a:
      "Each device writes exclusively to its own remote folder (devices/<device_id>/) so devices never overwrite each other. When back online, the Rust msync-core engine merges operations deterministically (Last-Write-Wins + anti-zombie tombstones) so your latest page progress is preserved.",
    fq_c3_q: "How do I migrate from official Mihon without losing reading history?",
    fq_c3_a:
      "In official Mihon, create a .tachibk backup via More → Data and storage → Create backup. Open Mihon Sync → during onboarding or under Settings → Cloud Sync pick Migrate from Mihon (.tachibk). Once restored, turn on Cloud Sync so your library propagates automatically to your other devices.",
    fq_c4_q: "Should I choose GLC Drive, Custom WebDAV, or S3 / Cloudflare R2?",
    fq_c4_a:
      "Choose GLC Drive for the easiest 1-click OIDC PKCE setup. Choose WebDAV if you already host Nextcloud, Koofr, or a Synology NAS (always use a dedicated App Password). Choose S3/R2 for fast, low-cost personal buckets signed directly on-device with AWS SigV4.",
    fq_s3_h2: "3. Multi-Profile & Stealth Vaults",
    fq_v1_q: "How does Stealth PIN Routing work?",
    fq_v1_a:
      "Assign a dedicated PIN to any private profile under More → Profiles. On the lock screen, typing that private profile's PIN jumps straight into the vault without ever exposing hidden profile names.",
    fq_v2_q: "Is Vault data actually encrypted in cloud storage?",
    fq_v2_a:
      "Yes. Private profile keys are derived on-device with Argon2id and encrypted end-to-end using XChaCha20-Poly1305 into .mse2 bundles before uploading. Categories, history, and tracker outboxes are fail-closed isolated from your main profile.",
    fq_v3_q: "How do I sync the same Vault to Desktop or Web PWA?",
    fq_v3_a:
      "Configure the same custom Sync Namespace ID on your Android private profile and in MSync Desktop/Web PWA, point both to the same cloud backend, and unlock with your vault passphrase/PIN.",
    fq_v4_q: "What if I forget my Vault PIN or passphrase?",
    fq_v4_a:
      "Because .mse2 vaults use zero-knowledge end-to-end encryption on your device, neither any server nor the developers can recover or reset your vault key. Always keep a backup copy of your passphrase in a password manager.",
    fq_s4_h2: "4. Library & Smart Updates",
    fq_l1_q: "Why are some series skipped during Global Update (Smart Updates)?",
    fq_l1_a:
      "Smart Updates reduces load on manga sources by checking only series that meet its criteria: (1) already started with at least 1 chapter read, (2) Ongoing (not Completed), (3) no unread chapters remaining, and (4) enough time elapsed since the last release (hourglass prediction). You can adjust these rules under Settings → Library.",
    fq_l2_q: "Why do I get a warning on bulk library updates or HTTP 429 errors?",
    fq_l2_a:
      'Updating hundreds of titles at once can trigger source rate limits (HTTP 429) or temporary IP bans. Restrict auto-updated categories under Settings → Library (e.g., only your "Reading" category). Mihon Sync also runs a built-in circuit breaker so failing sources never stall healthy ones.',
    fq_l3_q: "How do I clean up duplicate series or migrate many titles at once?",
    fq_l3_a:
      "Use Mihon Sync's built-in Library Duplicate Detector to find cross-language/cross-source duplicates and combine them with 1-tap Smart Merge (keeping highest progress). When a source breaks, use 1-Tap Batch Source Migration to move multiple series at once without losing history or bookmarks.",
    fq_l4_q: "Can I import my reading list from AniList or MyAnimeList?",
    fq_l4_a:
      "Yes! Use Import from Tracker to pull your AniList or MyAnimeList manga list into your library, then use Bulk Auto-Track to link multiple titles in one go with candidate previews and manual override switching.",
    fq_s5_h2: "5. Browse, Extensions & Local Source",
    fq_b0_q: "How do I install extensions or add an extension repository in Mihon Sync?",
    fq_b0_a:
      "For APK extensions (Standard & No-GMS builds): open More → Settings → Browse → Extension repos → Add, paste a trusted third-party index.min.json URL, pull to refresh under Browse → Extensions, and tap Install → Trust. For Clean, Desktop, or Web PWA builds: open More → Settings → Browse → Portable plugin repos (Non-APK) (or Sources in MSync) and add an Ed25519-signed index.json repo or import a .msync-src.json / Aidoku .aix package. See full step-by-step instructions in Docs section 6.",
    fq_b1_q: "Why can't I see sources I already installed?",
    fq_b1_a:
      'Three common causes: (1) The source language differs from your phone language—go to Browse → Sources → tap Filter and enable that language; (2) It is an NSFW source—enable "Show in sources and extensions list" under More → Settings → Browse; (3) In Mihon Sync, non-NSFW profiles strictly hide adult sources, so switch to a profile that allows NSFW.',
    fq_b2_q: "What is the difference between Mihon APK extensions, Portable Plugins, and Aidoku (.aix)?",
    fq_b2_a:
      "Mihon APK extensions (e.g. community repos) work 100% natively on Standard & No-GMS builds with zero :source-api changes. Portable Plugins (Ed25519-signed .msync-src.json) and Aidoku (.aix) packages run inside a sandboxed Rust wasmi runtime so they work across Clean (BYOR), Desktop, and Web PWA.",
    fq_b3_q: "Source pages stuck on Cloudflare or failing to load?",
    fq_b3_a:
      "Open the manga details screen → tap the WebView (globe) icon in the top-right to complete the normal browser check, then go back and refresh chapters. Mihon Sync never attempts automated CAPTCHA or anti-bot bypasses.",
    fq_b4_q: "How do I import Local Source comics and fix blank local covers?",
    fq_b4_a:
      "Place archives in <Storage Location>/local/<Series Title>/<Chapter>.cbz (or image folders). If the folder is missing, create it with a file manager. If a local cover shows blank: verify chapters open normally, remove the series from Library, run More → Settings → Advanced → Clear database (only affects non-library items), then open Browse → Local source and re-add it.",
    fq_s6_h2: "6. Downloads",
    fq_d1_q: "Why can't I download multiple chapters in parallel from the same source?",
    fq_d1_a:
      "Parallel downloads from a single source are intentionally disabled to prevent IP bans caused by burst requests. However, the app downloads in parallel from up to 5 different sources simultaneously.",
    fq_d2_q: "Why did my downloads stop midway or disappear from the app?",
    fq_d2_a:
      "Midway stops are usually caused by network drops or source errors (check the notification). If existing downloads aren't detected, verify your storage/SD card is mounted, check if the source or series title changed on the website, and run More → Settings → Advanced → Reindex downloads.",
    fq_d3_q: "How do I manage the download queue, and can I use Internal + SD Card together?",
    fq_d3_a:
      "Open More → Download queue to cancel items or long-press and drag the = handle to reorder. You must choose a single active storage location; internal storage is strongly recommended over SD cards for speed and reliability on modern Android.",
    fq_d4_q: "Why do downloaded manga pages show up in my phone's Photo Gallery?",
    fq_d4_a:
      "The app places a .nomedia file in your downloads directory by default so galleries skip it. If your gallery still indexed images, manually create an empty file named .nomedia inside downloads (or local for Local Source) and refresh your Gallery app.",
    fq_d5_q: "How are downloaded files organized on the filesystem?",
    fq_d5_a:
      'Chapters are stored as downloads/<Source Name>/<Manga Name>/<Chapter Name> (<6-char hash>).cbz (or prefixed with Scanlator Name). Special characters (* : < > ? \\ | /) are replaced with underscores (_) for OS compatibility. On filesystems with Unicode bugs, enable "Disallow non-English filenames" under Settings → Advanced.',
    fq_s7_h2: "7. Reader",
    fq_r1_q: "Why didn't a page load in the Reader?",
    fq_r1_a:
      "Besides network hiccups, individual images can occasionally fail decoding or expire session tokens. Exit and re-enter the Reader first; if it persists, open the WebView icon to see whether the source site is down or requesting a Cloudflare check.",
    fq_r2_q: "Can I view two pages side-by-side (Dual-Page)?",
    fq_r2_a:
      'Automatic dual-page mode is not yet built into the Android Reader due to inconsistent scanlator page dimensions. For wide double-page spreads, configure "Split wide pages", "Rotate wide pages to fit", and "Automatically zoom into wide images" under Settings → Reader.',
    fq_r3_q: "Does my exact last page sync to other devices?",
    fq_r3_a:
      "Yes. Both read chapters and your exact page position are recorded as CHAPTER_PROGRESS delta operations and synced across Android, MSync Desktop, and Web PWA.",
    fq_s8_h2: "8. Settings, Storage & Troubleshooting",
    fq_t1_q: "Why is taking screenshots blocked inside the app?",
    fq_t1_a:
      "Screen protection is enabled. Turn off Secure Screen under More → Settings → Security and privacy if you want to take screenshots (or set it to Incognito only).",
    fq_t2_q: "What is DNS over HTTPS (DoH) and what are the different Installers?",
    fq_t2_a:
      "DNS over HTTPS (More → Settings → Advanced) encrypts DNS lookups over HTTPS for better privacy and can help with basic ISP DNS blocks. For extension installers: PackageInstaller is primary (bypasses repeated prompts on Android 12+); Legacy is the fallback when PackageInstaller fails (default on MIUI/Xiaomi); Shizuku enables automatic rootless installation.",
    fq_t3_q: "Why shouldn't I pick Downloads/Documents as Storage Location, and what is Scoped Storage?",
    fq_t3_a:
      "Android 11+ enforces Scoped Storage, restricting access to storage roots and system folders like Downloads or Documents. Create a dedicated top-level folder (e.g. /Internal Storage/MihonSync/) and select it—the app automatically creates autobackup/, downloads/, and local/ inside. Because Scoped Storage adds file-access latency, internal storage performs much better than SD cards.",
    fq_t4_q: "Update fails when upgrading from v0.21.3-sync.1 or sync.2?",
    fq_t4_a:
      "The official release signing key changed after sync.2 so Android rejects in-place upgrades. Make sure your library is synced to Cloud Sync (or export a .tachibk backup first), uninstall the old build, and install the latest APK.",
  },
};

const FALLBACK_NOTES = {
  stable: `## What's Changed
* Upgrade Rust \`msync-core\` to \`v0.5.1\` (UniFFI bindings, \`RustCoreBridge.coreInfo()\`, Aidoku hardening & WASM module caching) (#70)
* Prune superseded pushed sync outbox rows to keep the local sync queue lean (#68)
* Add legacy JSON-array fallback compatibility in \`DeltaCodec\` alongside canonical Sync v1 Gzipped JSONL (#68, #70)
* Harden OIDC refresh-token revocation, structured \`RustCoreBridge\` error codes, \`MsyncCloudClient\` DI & URL encoding (#68)`,
  desktop: `## MSync Desktop v0.1.0 (Tauri v2)
* First official cross-platform desktop release for Linux (x86_64), macOS (arm64), and Windows (x86_64)
* Bundled Rust \`msync-core v0.5.1\` WASM engine (3.9 MB) inside self-contained Tauri v2 frontend
* Hardened CORS-free \`msync_native_fetch\` with redirect SSRF blocking, HTTPS downgrade prevention, and DNS IP pinning
* Full Sync v1 compatibility with Mihon Sync \`v0.21.3-sync.42\``,
};

function isEnPath() {
  return /(?:^|\/)en(?:\/|$)/.test(window.location.pathname || "");
}

function getAlternateLangUrl(targetLang) {
  const page = document.body?.dataset?.page;
  const pageMap = {
    home: "",
    download: "download.html",
    docs: "docs.html",
    faq: "faq.html",
    changelogs: "changelogs.html",
  };
  if (!(page in pageMap) || window.location.protocol === "file:") return null;
  const suffix = `${pageMap[page]}${window.location.hash || ""}`;
  if (targetLang === "en" && !isEnPath()) return `./en/${suffix}`;
  if (targetLang === "id" && isEnPath()) return `../${suffix}`;
  return null;
}

function detectDefaultLang() {
  if (isEnPath()) return "en";
  if (document.documentElement?.lang === "id") return "id";
  const saved = localStorage.getItem("mihon_sync_lang");
  if (saved === "id" || saved === "en") return saved;
  if (navigator.language?.toLowerCase().startsWith("id")) return "id";
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    if (/^Asia\/(Jakarta|Makassar|Jayapura|Pontianak)$/i.test(tz)) return "id";
  } catch {
    // Ignore Intl timezone lookup errors.
  }
  return "en";
}

let currentLang = detectDefaultLang();
let currentChannel = "stable";
let currentChangelogStream = "stable";
let currentQrTarget = "arm64";
let androidReleases = [];
let desktopReleases = [];
let latestStableTag = FALLBACK_TAG;
let latestDesktopTag = DESKTOP_FALLBACK_TAG;
let currentQrUrls = {
  arm64: FALLBACK_ARM64_URL,
  nogms: FALLBACK_NOGMS_ARM64_URL,
  clean: FALLBACK_CLEAN_ARM64_URL,
  universal: FALLBACK_UNIVERSAL_URL,
};
let currentDesktopUrls = {
  linux: `${DESKTOP_RELEASES_URL}/download/${DESKTOP_FALLBACK_TAG}/msync-${DESKTOP_FALLBACK_TAG}-linux-x86_64.tar.gz`,
  macos: `${DESKTOP_RELEASES_URL}/download/${DESKTOP_FALLBACK_TAG}/msync-${DESKTOP_FALLBACK_TAG}-macos-arm64.tar.gz`,
  windows: `${DESKTOP_RELEASES_URL}/download/${DESKTOP_FALLBACK_TAG}/msync-${DESKTOP_FALLBACK_TAG}-windows-x86_64.zip`,
  ios: "https://glc-works.github.io/msync/",
};

const DEVICE_ORDER = [
  "android-arm64",
  "android-huawei",
  "android-clean",
  "android-universal",
  "ios",
  "windows",
  "macos",
  "linux",
];

const DEVICE_META = {
  "android-arm64": {
    kind: "apk",
    rowId: "row-arm64",
    id: {
      device: "Android (64-bit)",
      short: "Android · Standard ARM64",
      cta: "Unduh APK Android (ARM64)",
      title: "Standard APK (ARM64-v8a)",
      reason: "Direkomendasikan untuk hampir semua HP & tablet Android modern (Samsung, Xiaomi, Pixel, Oppo, Vivo, dll.).",
      optSub: "Mayoritas HP & tablet Android modern (64-bit)",
    },
    en: {
      device: "Android (64-bit)",
      short: "Android · Standard ARM64",
      cta: "Download Android APK (ARM64)",
      title: "Standard APK (ARM64-v8a)",
      reason: "Recommended for almost all modern 64-bit Android phones & tablets (Samsung, Xiaomi, Pixel, Oppo, etc.).",
      optSub: "Most modern 64-bit Android phones & tablets",
    },
  },
  "android-huawei": {
    kind: "apk",
    rowId: "row-nogms",
    id: {
      device: "Huawei / HarmonyOS",
      short: "Huawei · No-GMS APK",
      cta: "Unduh APK Huawei (No-GMS)",
      title: "No-GMS APK (Huawei / HarmonyOS)",
      reason: "Bebas Google Play Services & Firebase; login OIDC GLC Drive & pembaruan langsung tetap lancar di HP Huawei.",
      optSub: "Huawei / HarmonyOS 2–4 tanpa Google Play Services",
    },
    en: {
      device: "Huawei / HarmonyOS",
      short: "Huawei · No-GMS APK",
      cta: "Download Huawei APK (No-GMS)",
      title: "No-GMS APK (Huawei / HarmonyOS)",
      reason: "Zero Google Play Services & Firebase; keeps GLC OIDC sign-in and in-place upgrades working on Huawei devices.",
      optSub: "Huawei / HarmonyOS 2–4 without Google Play Services",
    },
  },
  "android-clean": {
    kind: "apk",
    rowId: "row-clean",
    id: {
      device: "Android Clean (BYOR)",
      short: "Android · Clean Non-APK",
      cta: "Unduh APK Clean (BYOR)",
      title: "Clean APK (Non-APK BYOR)",
      reason: "Tanpa izin install APK eksternal (ramah AppGallery/EMUI); gunakan Portable Plugins (.msync-src.json) & Aidoku .aix.",
      optSub: "Tanpa izin install APK eksternal (Portable / Aidoku)",
    },
    en: {
      device: "Android Clean (BYOR)",
      short: "Android · Clean Non-APK",
      cta: "Download Clean APK (BYOR)",
      title: "Clean APK (Non-APK BYOR)",
      reason: "Zero external APK installer permissions (AppGallery-friendly); uses Portable Plugins (.msync-src.json) & Aidoku .aix.",
      optSub: "Zero APK-installer permissions (Portable / Aidoku)",
    },
  },
  "android-universal": {
    kind: "apk",
    rowId: "row-universal",
    id: {
      device: "Android (Semua CPU)",
      short: "Android · Universal APK",
      cta: "Unduh APK Universal",
      title: "Universal APK (Semua CPU)",
      reason: "Mencakup ARM64, ARMv7 (32-bit), dan x86_64 dalam satu file—pilih ini jika HP lawas atau ragu dengan arsitektur CPU.",
      optSub: "Untuk HP Android lawas (32-bit) / semua arsitektur CPU",
    },
    en: {
      device: "Android (All CPUs)",
      short: "Android · Universal APK",
      cta: "Download Universal APK",
      title: "Universal APK (All CPUs)",
      reason: "Bundles ARM64, ARMv7 (32-bit), and x86_64 in one package—pick this for older phones or if unsure about CPU ABI.",
      optSub: "Older 32-bit Android phones or unsure CPU ABI",
    },
  },
  ios: {
    kind: "pwa",
    deskCardId: "desk-card-ios",
    id: {
      device: "iPhone / iPad (iOS)",
      short: "iOS · MSync Web PWA",
      cta: "Buka MSync Web PWA ↗",
      title: "MSync Web PWA (iPhone / iPadOS)",
      reason: "Di iPhone/iPad tidak perlu file APK: buka MSync Web PWA di Safari lalu ketuk Share → Add to Home Screen.",
      optSub: "Langsung jalan di Safari iPhone/iPad (Add to Home Screen)",
    },
    en: {
      device: "iPhone / iPad (iOS)",
      short: "iOS · MSync Web PWA",
      cta: "Open MSync Web PWA ↗",
      title: "MSync Web PWA (iPhone / iPadOS)",
      reason: "No APK needed on iPhone/iPad: open MSync Web PWA in Safari and tap Share → Add to Home Screen.",
      optSub: "Runs right in iOS/iPadOS Safari (Add to Home Screen)",
    },
  },
  windows: {
    kind: "desktop",
    deskCardId: "desk-card-windows",
    id: {
      device: "Windows PC",
      short: "Windows · MSync Desktop",
      cta: "Unduh MSync Windows (.zip)",
      title: "MSync Desktop untuk Windows (x86_64)",
      reason: "Aplikasi PC native (Tauri v2 + Rust WASM) yang sinkron 2 arah dengan Android. Mau pasang di HP? Pilih Android di samping.",
      optSub: "Windows x86_64 native (.zip) · sinkron 2 arah",
    },
    en: {
      device: "Windows PC",
      short: "Windows · MSync Desktop",
      cta: "Download MSync Windows (.zip)",
      title: "MSync Desktop for Windows (x86_64)",
      reason: "Native PC client (Tauri v2 + Rust WASM) synced 2-way with Android. Installing on a phone? Switch to Android on the right.",
      optSub: "Windows x86_64 native (.zip) · 2-way sync",
    },
  },
  macos: {
    kind: "desktop",
    deskCardId: "desk-card-macos",
    id: {
      device: "macOS",
      short: "macOS · MSync Desktop",
      cta: "Unduh MSync macOS (arm64)",
      title: "MSync Desktop untuk macOS (Apple Silicon)",
      reason: "Aplikasi Mac native (Tauri v2 + Rust WASM) yang sinkron 2 arah dengan Android. Mau pasang di HP? Pilih Android di samping.",
      optSub: "macOS Apple Silicon (.tar.gz) · sinkron 2 arah",
    },
    en: {
      device: "macOS",
      short: "macOS · MSync Desktop",
      cta: "Download MSync macOS (arm64)",
      title: "MSync Desktop for macOS (Apple Silicon)",
      reason: "Native Mac client (Tauri v2 + Rust WASM) synced 2-way with Android. Installing on a phone? Switch to Android on the right.",
      optSub: "macOS Apple Silicon (.tar.gz) · 2-way sync",
    },
  },
  linux: {
    kind: "desktop",
    deskCardId: "desk-card-linux",
    id: {
      device: "Linux",
      short: "Linux · MSync Desktop",
      cta: "Unduh MSync Linux (.tar.gz)",
      title: "MSync Desktop untuk Linux (x86_64)",
      reason: "Aplikasi Linux native (Tauri v2 + Rust WASM) yang sinkron 2 arah dengan Android. Mau pasang di HP? Pilih Android di samping.",
      optSub: "Linux x86_64 native (.tar.gz) · sinkron 2 arah",
    },
    en: {
      device: "Linux",
      short: "Linux · MSync Desktop",
      cta: "Download MSync Linux (.tar.gz)",
      title: "MSync Desktop for Linux (x86_64)",
      reason: "Native Linux client (Tauri v2 + Rust WASM) synced 2-way with Android. Installing on a phone? Switch to Android on the right.",
      optSub: "Linux x86_64 native (.tar.gz) · 2-way sync",
    },
  },
};

function detectDeviceTarget() {
  const ua = navigator.userAgent || "";
  const platform = navigator.userAgentData?.platform || navigator.platform || "";

  if (/iphone|ipad|ipod/i.test(ua) || (/mac/i.test(platform) && navigator.maxTouchPoints > 1)) {
    return "ios";
  }
  if (/android/i.test(ua) || /android/i.test(platform)) {
    if (/huawei|harmonyos|hmscore|emui|honor/i.test(ua)) return "android-huawei";
    if (/armv7|armeabi|i686|x86(?!_64)/i.test(ua)) return "android-universal";
    return "android-arm64";
  }
  if (/mac/i.test(platform) || /mac os x/i.test(ua)) return "macos";
  if (/win/i.test(platform) || /windows/i.test(ua)) return "windows";
  if (/linux|x11/i.test(platform) || /linux/i.test(ua)) return "linux";
  return "android-arm64";
}

const detectedDeviceId = detectDeviceTarget();
let selectedDeviceId = (() => {
  try {
    const saved = sessionStorage.getItem("mihon_sync_device_override");
    if (saved && DEVICE_META[saved]) return saved;
  } catch {
    // Ignore storage access restrictions.
  }
  return detectedDeviceId;
})();

function getSmartTargetInfo(targetId) {
  const id = DEVICE_META[targetId] ? targetId : "android-arm64";
  const entry = DEVICE_META[id];
  const copy = entry[currentLang] || entry.id;
  let url = currentQrUrls.arm64;
  let ver = latestStableTag;
  let external = false;

  if (id === "android-huawei") url = currentQrUrls.nogms;
  else if (id === "android-clean") url = currentQrUrls.clean;
  else if (id === "android-universal") url = currentQrUrls.universal;
  else if (id === "ios") {
    url = currentDesktopUrls.ios;
    ver = "Web PWA";
    external = true;
  } else if (id === "windows") {
    url = currentDesktopUrls.windows;
    ver = latestDesktopTag;
  } else if (id === "macos") {
    url = currentDesktopUrls.macos;
    ver = latestDesktopTag;
  } else if (id === "linux") {
    url = currentDesktopUrls.linux;
    ver = latestDesktopTag;
  }

  return { id, kind: entry.kind, rowId: entry.rowId, deskCardId: entry.deskCardId, copy, url, ver, external };
}

function renderDevicePickerMenus() {
  const isId = currentLang === "id";
  document.querySelectorAll("[data-device-picker-list]").forEach((menu) => {
    menu.textContent = "";
    DEVICE_ORDER.forEach((id) => {
      const meta = DEVICE_META[id][currentLang] || DEVICE_META[id].id;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "device-opt";
      btn.setAttribute("role", "radio");
      btn.setAttribute("aria-checked", String(id === selectedDeviceId));
      btn.dataset.deviceTarget = id;

      const strong = document.createElement("strong");
      const autoTag = id === detectedDeviceId ? (isId ? " · Perangkat ini" : " · This device") : "";
      strong.textContent = `${meta.title}${autoTag}`;
      const small = document.createElement("small");
      small.textContent = meta.optSub;

      btn.appendChild(strong);
      btn.appendChild(small);
      btn.addEventListener("click", () => {
        selectedDeviceId = id;
        try {
          sessionStorage.setItem("mihon_sync_device_override", id);
        } catch {
          // Ignore storage restrictions.
        }
        renderSmartDeviceUI();
        btn.closest("details")?.removeAttribute("open");
      });
      menu.appendChild(btn);
    });

    if (document.body.dataset.page === "home") {
      const allLink = document.createElement("a");
      allLink.className = "device-picker-footer";
      allLink.href = "./download.html";
      allLink.textContent = isId ? "Lihat semua varian, Nightly & QR Code →" : "See all builds, Nightly & QR Code →";
      menu.appendChild(allLink);
    }
  });
}

function renderSmartDeviceUI() {
  const info = getSmartTargetInfo(selectedDeviceId);
  const isAuto = selectedDeviceId === detectedDeviceId;
  const isId = currentLang === "id";

  const heroCta = document.getElementById("hero-primary-cta");
  const heroLabel = document.getElementById("hero-primary-label");
  const heroVer = document.getElementById("hero-primary-ver");
  const heroDetect = document.getElementById("hero-detect-text");

  if (heroCta) {
    heroCta.href = info.url;
    if (info.external) {
      heroCta.target = "_blank";
      heroCta.rel = "noopener";
    } else {
      heroCta.removeAttribute("target");
      heroCta.removeAttribute("rel");
    }
    heroCta.dataset.smartKind = info.kind;
  }
  if (heroLabel) heroLabel.textContent = info.copy.cta;
  if (heroVer) heroVer.textContent = info.ver;
  if (heroDetect) {
    const prefix = isAuto ? (isId ? "Terdeteksi" : "Detected") : (isId ? "Dipilih" : "Selected");
    heroDetect.textContent = `${prefix}: ${info.copy.short}`;
  }

  const dlBadge = document.getElementById("dl-smart-badge");
  const dlTitle = document.getElementById("dl-smart-title");
  const dlReason = document.getElementById("dl-smart-reason");
  const dlCta = document.getElementById("dl-smart-cta");
  const dlCtaLabel = document.getElementById("dl-smart-cta-label");
  const dlCtaVer = document.getElementById("dl-smart-cta-ver");

  if (dlBadge) {
    dlBadge.textContent = isAuto
      ? isId
        ? `TERDETEKSI: ${info.copy.device.toUpperCase()}`
        : `DETECTED: ${info.copy.device.toUpperCase()}`
      : isId
        ? `DIPILIH: ${info.copy.device.toUpperCase()}`
        : `SELECTED: ${info.copy.device.toUpperCase()}`;
  }
  if (dlTitle) dlTitle.textContent = info.copy.title;
  if (dlReason) dlReason.textContent = info.copy.reason;
  if (dlCta) {
    dlCta.href = info.url;
    if (info.external) {
      dlCta.target = "_blank";
      dlCta.rel = "noopener";
    } else {
      dlCta.removeAttribute("target");
      dlCta.removeAttribute("rel");
    }
    dlCta.dataset.smartKind = info.kind;
  }
  if (dlCtaLabel) dlCtaLabel.textContent = info.copy.cta;
  if (dlCtaVer) dlCtaVer.textContent = info.ver;

  ["row-arm64", "row-nogms", "row-clean", "row-universal"].forEach((rid) => {
    const el = document.getElementById(rid);
    if (el) el.classList.toggle("recommended", info.rowId ? rid === info.rowId : rid === "row-arm64");
  });
  ["desk-card-linux", "desk-card-macos", "desk-card-windows", "desk-card-ios"].forEach((cid) => {
    const el = document.getElementById(cid);
    if (el) el.classList.toggle("recommended", cid === info.deskCardId);
  });

  if (info.kind === "apk" && document.getElementById("qr-preview")) {
    const qrMap = {
      "android-arm64": "arm64",
      "android-huawei": "nogms",
      "android-clean": "clean",
      "android-universal": "universal",
    };
    if (qrMap[info.id]) {
      currentQrTarget = qrMap[info.id];
      renderQr();
    }
  }

  renderDevicePickerMenus();
}

function showPostDownloadHint() {
  const hint = document.getElementById("post-download-hint");
  if (hint) hint.hidden = false;
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function formatDate(iso, lang) {
  if (!iso) return "";
  try {
    return new Intl.DateTimeFormat(lang === "id" ? "id-ID" : "en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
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
    if (key && dict[key]) el.textContent = dict[key];
  });
  const langBtn = document.getElementById("lang-toggle");
  if (langBtn) langBtn.textContent = lang === "id" ? "EN" : "ID";

  const searchInput = document.getElementById("docs-search");
  if (searchInput) {
    searchInput.placeholder = lang === "id" ? "Cari panduan / FAQ… (/)" : "Filter guides / FAQ… (/)";
  }

  const faqSearch = document.getElementById("faq-search");
  if (faqSearch) {
    faqSearch.placeholder = lang === "id" ? "Cari pertanyaan FAQ… (/)" : "Search FAQ questions… (/)";
    faqSearch.dispatchEvent(new Event("input"));
  }

  renderAndroidDownload(pickAndroidRelease(currentChannel));
  renderDesktopDownload(pickDesktopRelease());
  renderChangelogs(currentChangelogStream);
  renderSmartDeviceUI();
}

/** Safe Markdown subset renderer using DOM nodes (no untrusted innerHTML). */
function renderInlineMarkdown(container, text) {
  const tokenRe = /(\*\*[^*]+\*\*|`[^`]+`|https?:\/\/[^\s)]+|#\d+)/g;
  let last = 0;
  let match;
  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > last) {
      container.appendChild(document.createTextNode(text.slice(last, match.index)));
    }
    const tok = match[0];
    if (tok.startsWith("**") && tok.endsWith("**")) {
      const strong = document.createElement("strong");
      strong.textContent = tok.slice(2, -2);
      container.appendChild(strong);
    } else if (tok.startsWith("`") && tok.endsWith("`")) {
      const code = document.createElement("code");
      code.className = "inline-code";
      code.textContent = tok.slice(1, -1);
      container.appendChild(code);
    } else if (/^https?:\/\//.test(tok)) {
      const a = document.createElement("a");
      a.href = tok;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = tok.replace(/^https?:\/\/github\.com\//, "");
      container.appendChild(a);
    } else if (/^#\d+$/.test(tok)) {
      const a = document.createElement("a");
      a.href = `https://github.com/${REPO}/pull/${tok.slice(1)}`;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = tok;
      container.appendChild(a);
    }
    last = match.index + tok.length;
  }
  if (last < text.length) {
    container.appendChild(document.createTextNode(text.slice(last)));
  }
}

function renderMarkdownSafe(targetEl, mdText) {
  if (!targetEl) return;
  targetEl.textContent = "";
  const lines = String(mdText || "").split(/\r?\n/);
  let currentList = null;

  const flushList = () => {
    if (currentList) {
      targetEl.appendChild(currentList);
      currentList = null;
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushList();
      continue;
    }
    if (line.startsWith("### ")) {
      flushList();
      const h4 = document.createElement("h4");
      renderInlineMarkdown(h4, line.slice(4));
      targetEl.appendChild(h4);
    } else if (line.startsWith("## ")) {
      flushList();
      const h3 = document.createElement("h3");
      renderInlineMarkdown(h3, line.slice(3));
      targetEl.appendChild(h3);
    } else if (/^[-*]\s+/.test(line)) {
      if (!currentList) currentList = document.createElement("ul");
      const li = document.createElement("li");
      renderInlineMarkdown(li, line.replace(/^[-*]\s+/, ""));
      currentList.appendChild(li);
    } else {
      flushList();
      const p = document.createElement("p");
      renderInlineMarkdown(p, line);
      targetEl.appendChild(p);
    }
  }
  flushList();
}

function renderQr() {
  const url = currentQrUrls[currentQrTarget] || currentQrUrls.arm64;
  document.querySelectorAll(".qr-tab").forEach((btn) => {
    btn.setAttribute("aria-pressed", String(btn.dataset.qr === currentQrTarget));
  });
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
      // Ignore QR encoding failures cleanly.
    }
  }
}

function pickAndroidRelease(channel) {
  const { tag } = CHANNELS[channel];
  return (
    androidReleases
      .filter((r) => !r.draft && tag.test(r.tag_name) && (channel === "nightly" || !r.prerelease))
      .sort((a, b) => new Date(b.published_at) - new Date(a.published_at))[0] || null
  );
}

function pickDesktopRelease() {
  return (
    desktopReleases
      .filter((r) => !r.draft && /^desktop-v/.test(r.tag_name))
      .sort((a, b) => new Date(b.published_at) - new Date(a.published_at))[0] || null
  );
}

function updateLiveVersionChips(tag) {
  if (!tag) return;
  document.querySelectorAll("[data-live-version]").forEach((el) => {
    el.textContent = tag;
  });
}

function renderAndroidDownload(release) {
  const dict = COPY[currentLang] || COPY.id;
  const stable = currentChannel === "stable";
  const tag = release?.tag_name || (stable ? FALLBACK_TAG : "");
  const assets = Array.isArray(release?.assets) ? release.assets : [];

  if (stable && tag) updateLiveVersionChips(tag);

  const arm64 = assets.find((a) => /-arm64-v8a\.apk$/i.test(a.name) && !/(nogms|clean)/i.test(a.name));
  const universal = assets.find((a) => /-universal\.apk$/i.test(a.name) && !/(nogms|clean)/i.test(a.name));
  const nogmsArm64 =
    assets.find((a) => /nogms_arm64-v8a\.apk$/i.test(a.name)) ||
    assets.find((a) => /nogms_universal\.apk$/i.test(a.name));
  const cleanArm64 =
    assets.find((a) => /clean_arm64-v8a\.apk$/i.test(a.name)) ||
    assets.find((a) => /clean_universal\.apk$/i.test(a.name));
  const primaryAsset = arm64 || universal || assets.find((a) => /\.apk$/i.test(a.name));

  const versionEl = document.getElementById("release-version");
  const dateEl = document.getElementById("release-date");
  const pkgEl = document.getElementById("package-id");
  const noteEl = document.getElementById("channel-note");
  const upgradeEl = document.getElementById("upgrade-note");

  if (pkgEl) pkgEl.textContent = CHANNELS[currentChannel].pkg;
  if (noteEl) noteEl.textContent = stable ? dict.ch_stable_note : dict.ch_nightly_note;
  if (upgradeEl) upgradeEl.hidden = !stable;

  document.querySelectorAll(".channel-btn").forEach((btn) => {
    btn.setAttribute("aria-pressed", String(btn.dataset.channel === currentChannel));
  });

  if (versionEl) {
    const kind = stable ? dict.release_tag : dict.prerelease_tag;
    versionEl.textContent = tag ? `${tag} · ${kind}` : dict.ch_none;
    versionEl.className = `badge-tag ${stable ? "" : "warn"}`.trim();
  }
  if (dateEl) {
    dateEl.textContent = release?.published_at ? formatDate(release.published_at, currentLang) : "";
  }

  const primaryUrl = primaryAsset?.browser_download_url || (stable ? FALLBACK_ARM64_URL : RELEASES_URL);
  const nogmsUrl = nogmsArm64?.browser_download_url || FALLBACK_NOGMS_ARM64_URL;
  const cleanUrl = cleanArm64?.browser_download_url || FALLBACK_CLEAN_ARM64_URL;
  const universalUrl = universal?.browser_download_url || (stable ? FALLBACK_UNIVERSAL_URL : RELEASES_URL);

  const setBtn = (id, url, subId, baseText, asset) => {
    const btn = document.getElementById(id);
    if (btn) btn.href = url;
    const sub = document.getElementById(subId);
    if (sub) {
      sub.textContent = asset?.size ? `${baseText} · ${formatBytes(asset.size)}` : baseText;
    }
  };

  setBtn("btn-download-primary", primaryUrl, "btn-download-primary-sub", dict.dl_primary_sub, primaryAsset);
  setBtn("btn-download-nogms", nogmsUrl, "btn-download-nogms-sub", dict.dl_nogms_sub, nogmsArm64);
  setBtn("btn-download-clean", cleanUrl, "btn-download-clean-sub", dict.dl_clean_sub, cleanArm64);
  setBtn("btn-download-universal", universalUrl, "btn-download-universal-sub", dict.dl_universal_sub, universal);

  const rowNogms = document.getElementById("row-nogms");
  const rowClean = document.getElementById("row-clean");
  if (rowNogms) rowNogms.hidden = !stable;
  if (rowClean) rowClean.hidden = !stable;

  const githubBtn = document.getElementById("btn-release-github");
  if (githubBtn) githubBtn.href = release?.html_url || RELEASES_URL;

  if (stable && tag) latestStableTag = tag;
  currentQrUrls = {
    arm64: primaryUrl,
    nogms: nogmsUrl,
    clean: cleanUrl,
    universal: universalUrl,
  };
  renderQr();

  const assetsContainer = document.getElementById("all-assets");
  if (assetsContainer) {
    assetsContainer.textContent = "";
    assets
      .filter((a) => /\.apk$/i.test(a.name))
      .forEach((asset) => {
        const link = document.createElement("a");
        link.className = "asset-chip";
        link.href = asset.browser_download_url;
        link.addEventListener("click", showPostDownloadHint);
        link.appendChild(document.createTextNode(`${asset.name} `));
        const sm = document.createElement("small");
        sm.textContent = formatBytes(asset.size);
        link.appendChild(sm);
        assetsContainer.appendChild(link);
      });
  }

  const clTitle = document.getElementById("dl-cl-title");
  const clDate = document.getElementById("dl-cl-date");
  const clBody = document.getElementById("dl-cl-body");
  if (clTitle && clBody) {
    clTitle.textContent = release?.name || `Mihon Sync ${tag || FALLBACK_TAG}`;
    if (clDate) clDate.textContent = release?.published_at ? formatDate(release.published_at, currentLang) : "";
    renderMarkdownSafe(clBody, release?.body || FALLBACK_NOTES.stable);
  }
  renderSmartDeviceUI();
}

function renderDesktopDownload(release) {
  const tag = release?.tag_name || DESKTOP_FALLBACK_TAG;
  latestDesktopTag = tag;
  const assets = Array.isArray(release?.assets) ? release.assets : [];

  const verEl = document.getElementById("desktop-version");
  const dateEl = document.getElementById("desktop-date");
  const shaEl = document.getElementById("desktop-sha256");

  if (verEl) verEl.textContent = tag;
  if (dateEl && release?.published_at) dateEl.textContent = formatDate(release.published_at, currentLang);

  const linux = assets.find((a) => /linux-x86_64\.tar\.gz$/i.test(a.name));
  const macos = assets.find((a) => /macos-arm64\.tar\.gz$/i.test(a.name));
  const win = assets.find((a) => /windows-x86_64\.zip$/i.test(a.name));
  const sha = assets.find((a) => /^SHA256SUMS\.txt$/i.test(a.name));

  if (linux?.browser_download_url) currentDesktopUrls.linux = linux.browser_download_url;
  if (macos?.browser_download_url) currentDesktopUrls.macos = macos.browser_download_url;
  if (win?.browser_download_url) currentDesktopUrls.windows = win.browser_download_url;
  if (shaEl && sha) shaEl.href = sha.browser_download_url;

  const updateDesk = (btnId, subId, asset, label) => {
    const btn = document.getElementById(btnId);
    const sub = document.getElementById(subId);
    if (btn && asset) btn.href = asset.browser_download_url;
    if (sub && asset?.size) sub.textContent = `${label} · ${formatBytes(asset.size)}`;
  };

  updateDesk("desk-linux-btn", "desk-linux-sub", linux, "Tauri v2 native binary (.tar.gz)");
  updateDesk("desk-macos-btn", "desk-macos-sub", macos, "Tauri v2 arm64 binary (.tar.gz)");
  updateDesk("desk-win-btn", "desk-win-sub", win, "Tauri v2 executable (.zip)");
  renderSmartDeviceUI();
}

function renderChangelogs(stream) {
  const listEl = document.getElementById("changelog-list");
  if (!listEl) return;

  document.querySelectorAll(".cl-tab").forEach((btn) => {
    btn.setAttribute("aria-pressed", String(btn.dataset.stream === stream));
  });

  const ghLink = document.getElementById("cl-github-link");
  if (ghLink) {
    ghLink.href = stream === "desktop" ? DESKTOP_RELEASES_URL : RELEASES_URL;
  }

  let items = [];
  if (stream === "stable") {
    items = androidReleases
      .filter((r) => !r.draft && !r.prerelease && CHANNELS.stable.tag.test(r.tag_name))
      .slice(0, 15);
  } else if (stream === "nightly") {
    items = androidReleases
      .filter((r) => !r.draft && CHANNELS.nightly.tag.test(r.tag_name))
      .slice(0, 15);
  } else {
    items = desktopReleases.filter((r) => !r.draft && /^desktop-v/.test(r.tag_name)).slice(0, 15);
  }

  if (items.length === 0) {
    items =
      stream === "desktop"
        ? [
            {
              tag_name: DESKTOP_FALLBACK_TAG,
              name: `MSync Desktop ${DESKTOP_FALLBACK_TAG}`,
              html_url: `${DESKTOP_RELEASES_URL}/tag/${DESKTOP_FALLBACK_TAG}`,
              published_at: "",
              body: FALLBACK_NOTES.desktop,
              assets: [],
            },
          ]
        : [
            {
              tag_name: FALLBACK_TAG,
              name: `Mihon Sync ${FALLBACK_TAG}`,
              html_url: `${RELEASES_URL}/tag/${FALLBACK_TAG}`,
              published_at: "",
              body: FALLBACK_NOTES.stable,
              assets: [],
            },
          ];
  }

  listEl.textContent = "";
  for (const rel of items) {
    const card = document.createElement("article");
    card.className = "release-entry";

    const head = document.createElement("div");
    head.className = "release-entry-head";

    const h2 = document.createElement("h2");
    const link = document.createElement("a");
    link.href = rel.html_url || RELEASES_URL;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = rel.name || rel.tag_name;
    h2.appendChild(link);

    const meta = document.createElement("div");
    meta.className = "release-entry-meta";
    const tagChip = document.createElement("span");
    tagChip.className = `badge-tag ${stream === "nightly" ? "warn" : stream === "desktop" ? "ok" : ""}`.trim();
    tagChip.textContent = rel.tag_name;
    meta.appendChild(tagChip);
    if (rel.published_at) {
      const dateSpan = document.createElement("span");
      dateSpan.textContent = formatDate(rel.published_at, currentLang);
      meta.appendChild(dateSpan);
    }

    head.appendChild(h2);
    head.appendChild(meta);
    card.appendChild(head);

    const body = document.createElement("div");
    body.className = "release-notes";
    renderMarkdownSafe(body, rel.body || "");
    card.appendChild(body);

    const dlAssets = (rel.assets || []).filter((a) => /\.(apk|tar\.gz|zip|txt)$/i.test(a.name));
    if (dlAssets.length > 0) {
      const chips = document.createElement("div");
      chips.className = "asset-chips";
      for (const asset of dlAssets) {
        const a = document.createElement("a");
        a.className = "asset-chip";
        a.href = asset.browser_download_url;
        a.appendChild(document.createTextNode(`${asset.name} `));
        const sm = document.createElement("small");
        sm.textContent = formatBytes(asset.size);
        a.appendChild(sm);
        chips.appendChild(a);
      }
      card.appendChild(chips);
    }

    listEl.appendChild(card);
  }
}

async function fetchAllReleases() {
  const headers = { Accept: "application/vnd.github+json" };
  await Promise.allSettled([
    fetch(`https://api.github.com/repos/${REPO}/releases?per_page=40`, { headers })
      .then((r) => (r.ok ? r.json() : []))
      .then((list) => {
        if (Array.isArray(list)) androidReleases = list;
      }),
    fetch(`https://api.github.com/repos/${DESKTOP_REPO}/releases?per_page=15`, { headers })
      .then((r) => (r.ok ? r.json() : []))
      .then((list) => {
        if (Array.isArray(list)) desktopReleases = list;
      }),
  ]);

  const latestStable = pickAndroidRelease("stable");
  if (latestStable?.tag_name) updateLiveVersionChips(latestStable.tag_name);
  renderAndroidDownload(pickAndroidRelease(currentChannel));
  renderDesktopDownload(pickDesktopRelease());
  renderChangelogs(currentChangelogStream);
}

/** Home page interactive Zero-Server Delta Sync simulator. */
function initSyncSimulator() {
  const readBtn = document.getElementById("sim-read-btn");
  const resetBtn = document.getElementById("sim-reset-btn");
  if (!readBtn) return;

  let ch = 204;
  let seq = 42;
  let syncTimer = null;

  const phoneCh = document.getElementById("sim-phone-ch");
  const phoneState = document.getElementById("sim-phone-state");
  const deskCh = document.getElementById("sim-desk-ch");
  const deskState = document.getElementById("sim-desk-state");
  const wireLog = document.getElementById("sim-wire-log");
  const payloadEl = document.getElementById("sim-payload-size");
  const seqEl = document.getElementById("sim-op-seq");

  const renderState = (pending) => {
    const pageStr = currentLang === "id" ? `Ch. ${ch} · Hal. 18/20` : `Ch. ${ch} · Page 18/20`;
    const seqStr = String(seq).padStart(4, "0");
    const kb = (1.08 + ((seq % 7) * 0.06)).toFixed(2);
    if (phoneCh) phoneCh.textContent = pageStr;
    if (phoneState) phoneState.textContent = pending ? "Pushing…" : "Reading";
    if (payloadEl) payloadEl.textContent = `${kb} KB`;
    if (seqEl) seqEl.textContent = `#${seqStr}`;
    if (wireLog) {
      wireLog.textContent = "";
      const addLine = (k, v, cls) => {
        const ks = document.createElement("span");
        ks.className = "wire-key";
        ks.textContent = k;
        const vs = document.createElement("span");
        vs.className = cls || "wire-val";
        vs.textContent = v;
        wireLog.appendChild(ks);
        wireLog.appendChild(vs);
        wireLog.appendChild(document.createTextNode("\n"));
      };
      addLine("PUT ", `devices/pixel-9/ops/op_${seqStr}.jsonl.gz`);
      addLine("op: ", "CHAPTER_PROGRESS", "wire-accent");
      addLine("work: ", "sakamoto-days");
      addLine("chapter: ", `${ch} · page: 18`);
      const st = document.createElement("span");
      st.className = pending ? "wire-accent" : "wire-ok";
      st.textContent = pending
        ? `… uploading ${kb} KB gzipped`
        : `✓ ${kb} KB gzipped · LWW merge ok`;
      wireLog.appendChild(st);
    }
    if (!pending) {
      if (deskCh) deskCh.textContent = pageStr;
      if (deskState) deskState.textContent = "Synced · 180ms";
    } else if (deskState) {
      deskState.textContent = "Pulling…";
    }
  };

  readBtn.addEventListener("click", () => {
    clearTimeout(syncTimer);
    ch += 1;
    seq += 1;
    renderState(true);
    syncTimer = setTimeout(() => renderState(false), 320);
  });

  resetBtn?.addEventListener("click", () => {
    clearTimeout(syncTimer);
    ch = 204;
    seq = 42;
    renderState(false);
  });
}

/** Home page interactive Multi-Profile Vault switcher. */
function initVaultSwitcher() {
  const tabs = document.querySelectorAll(".vault-tab");
  if (!tabs.length) return;

  const profiles = {
    main: {
      path: "devices/<id>/ops/*.jsonl.gz",
      crypto: "Transport TLS + Gzip JSONL",
      auth: "Default (No PIN)",
      scope: "Standard · Shared Trackers",
    },
    private: {
      path: "vaults/<namespace_id>/state.mse2",
      crypto: "Argon2id + XChaCha20-Poly1305 (E2E)",
      auth: "Stealth PIN Routing (Hidden)",
      scope: "Strict Fail-Closed · Isolated Outbox",
    },
  };

  tabs.forEach((btn) => {
    btn.addEventListener("click", () => {
      const mode = btn.dataset.vault === "private" ? "private" : "main";
      tabs.forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
      const p = profiles[mode];
      const set = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.textContent = val;
      };
      set("vault-path", p.path);
      set("vault-crypto", p.crypto);
      set("vault-auth", p.auth);
      set("vault-scope", p.scope);
    });
  });
}

/** Docs page instant filter + scroll-spy sidebar. */
function initDocsTools() {
  const search = document.getElementById("docs-search");
  const sections = Array.from(document.querySelectorAll(".doc-section"));
  const navLinks = Array.from(document.querySelectorAll(".docs-nav a"));
  if (!sections.length) return;

  if (search) {
    search.addEventListener("input", () => {
      const q = search.value.trim().toLowerCase();
      sections.forEach((sec) => {
        const hit = !q || sec.textContent.toLowerCase().includes(q);
        sec.hidden = !hit;
      });
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "/" && document.activeElement?.tagName !== "INPUT") {
        e.preventDefault();
        search.focus();
      }
    });
  }

  if ("IntersectionObserver" in window && navLinks.length) {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const id = entry.target.id;
            navLinks.forEach((a) => {
              a.classList.toggle("active", a.getAttribute("href") === `#${id}`);
            });
          }
        }
      },
      { rootMargin: "-20% 0px -65% 0px" },
    );
    sections.forEach((s) => observer.observe(s));
  }
}

/** Dedicated FAQ page per-question search + expand/collapse all. */
function initFaqTools() {
  const search = document.getElementById("faq-search");
  const content = document.getElementById("faq-content");
  if (!search || !content) return;

  const sections = Array.from(content.querySelectorAll(".doc-section"));
  const items = Array.from(content.querySelectorAll(".faq-item"));
  const countEl = document.getElementById("faq-count");
  const emptyEl = document.getElementById("faq-empty");
  const expandBtn = document.getElementById("faq-expand-all");

  const updateExpandLabel = () => {
    if (!expandBtn) return;
    const dict = COPY[currentLang] || COPY.id;
    const visible = items.filter((it) => !it.hidden);
    const allOpen = visible.length > 0 && visible.every((it) => it.open);
    expandBtn.textContent = allOpen ? dict.faq_collapse_all : dict.faq_expand_all;
  };

  const applyFilter = () => {
    const q = search.value.trim().toLowerCase();
    let matched = 0;
    sections.forEach((sec) => {
      const secItems = Array.from(sec.querySelectorAll(".faq-item"));
      let secHits = 0;
      secItems.forEach((it) => {
        const hit = !q || it.textContent.toLowerCase().includes(q);
        it.hidden = !hit;
        if (hit) {
          secHits += 1;
          matched += 1;
          if (q) it.open = true;
        }
      });
      sec.hidden = secHits === 0;
    });

    if (emptyEl) emptyEl.hidden = matched > 0;
    if (countEl) {
      if (!q) {
        countEl.textContent =
          currentLang === "id"
            ? `${items.length} Pertanyaan · ${sections.length} Kategori`
            : `${items.length} Questions · ${sections.length} Categories`;
      } else {
        countEl.textContent =
          currentLang === "id"
            ? `${matched} cocok dari ${items.length}`
            : `${matched} of ${items.length} matching`;
      }
    }
    updateExpandLabel();
  };

  search.addEventListener("input", applyFilter);
  document.addEventListener("keydown", (e) => {
    if (e.key === "/" && document.activeElement?.tagName !== "INPUT") {
      e.preventDefault();
      search.focus();
    }
  });

  expandBtn?.addEventListener("click", () => {
    const visible = items.filter((it) => !it.hidden);
    const shouldOpen = !visible.every((it) => it.open);
    visible.forEach((it) => {
      it.open = shouldOpen;
    });
    updateExpandLabel();
  });

  items.forEach((it) => it.addEventListener("toggle", updateExpandLabel));
}

function initSmartDevicePicker() {
  const pickers = Array.from(document.querySelectorAll("details.device-picker"));
  if (pickers.length) {
    document.addEventListener("click", (e) => {
      pickers.forEach((p) => {
        if (p.open && !p.contains(e.target)) p.open = false;
      });
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        pickers.forEach((p) => {
          p.open = false;
        });
      }
    });
  }

  document.querySelectorAll("[data-smart-download]").forEach((el) => {
    el.addEventListener("click", () => {
      if (el.dataset.smartKind === "apk") showPostDownloadHint();
    });
  });

  document.querySelectorAll("[data-apk-trigger]").forEach((el) => {
    el.addEventListener("click", showPostDownloadHint);
  });
}

function initThemeAndNav() {
  const saved = localStorage.getItem("mihon_sync_theme") || "light";
  document.documentElement.setAttribute("data-theme", saved === "dark" ? "dark" : "light");

  const themeBtn = document.getElementById("theme-toggle");
  const syncThemeLabel = () => {
    const isDark = document.documentElement.getAttribute("data-theme") === "dark";
    if (themeBtn) themeBtn.textContent = isDark ? "Paper" : "Dark";
  };
  syncThemeLabel();

  themeBtn?.addEventListener("click", () => {
    const isDark = document.documentElement.getAttribute("data-theme") === "dark";
    const next = isDark ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem("mihon_sync_theme", next);
    syncThemeLabel();
  });

  const menuBtn = document.getElementById("menu-toggle");
  const drawer = document.getElementById("mobile-drawer");
  menuBtn?.addEventListener("click", () => {
    const open = drawer?.classList.toggle("open");
    menuBtn.setAttribute("aria-expanded", String(Boolean(open)));
  });
}

document.addEventListener("DOMContentLoaded", () => {
  initThemeAndNav();
  initSmartDevicePicker();
  initSyncSimulator();
  initVaultSwitcher();
  initDocsTools();
  initFaqTools();
  applyCopy(currentLang);
  fetchAllReleases();

  document.getElementById("lang-toggle")?.addEventListener("click", () => {
    const nextLang = currentLang === "id" ? "en" : "id";
    localStorage.setItem("mihon_sync_lang", nextLang);
    const targetUrl = getAlternateLangUrl(nextLang);
    if (targetUrl) {
      window.location.href = targetUrl;
      return;
    }
    currentLang = nextLang;
    applyCopy(currentLang);
  });

  document.querySelectorAll(".channel-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      currentChannel = btn.dataset.channel;
      renderAndroidDownload(pickAndroidRelease(currentChannel));
    });
  });

  document.querySelectorAll(".cl-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      currentChangelogStream = btn.dataset.stream;
      renderChangelogs(currentChangelogStream);
    });
  });

  document.querySelectorAll(".qr-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      currentQrTarget = btn.dataset.qr;
      renderQr();
    });
  });

  const qrModal = document.getElementById("qr-modal");
  const openQr = () => {
    if (qrModal && typeof qrModal.showModal === "function") {
      renderQr();
      qrModal.showModal();
    }
  };
  document.getElementById("btn-qr-open")?.addEventListener("click", openQr);
  document.getElementById("btn-qr-open")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openQr();
    }
  });
  document.getElementById("btn-qr-enlarge")?.addEventListener("click", openQr);
  document.getElementById("btn-qr-close")?.addEventListener("click", () => qrModal?.close());
  qrModal?.addEventListener("click", (e) => {
    if (e.target === qrModal) qrModal.close();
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
