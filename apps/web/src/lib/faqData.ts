export interface FaqItem {
  id: string;
  qId: string;
  aId: string;
  qEn: string;
  aEn: string;
}

export const FAQ_ITEMS: FaqItem[] = [
  {
    id: "name-origin",
    qId: "Dari mana asal nama Komikumo?",
    aId: "Komikumo (コミクモ) menggabungkan kata Komik dan Kumo (awan dalam bahasa Jepang) — melambangkan rumah baca Manga, Manhwa, Manhua, dan komik yang ringan serta tersinkron mulus di semua perangkat. Sebelumnya proyek ini dikenal sebagai MSync (berakar dari fork independen Mihon dengan sinkronisasi lintas perangkat).",
    qEn: "Where does the name Komikumo come from?",
    aEn: "Komikumo (コミクモ) combines Komik (comics) and Kumo (Japanese for cloud) — representing a calm, lightweight home for Manga, Manhwa, Manhua, and comics that stays effortlessly synced across every screen. Formerly known as MSync, it began as an independent fork of Mihon built around zero-server multi-device sync.",
  },
  {
    id: "side-by-side",
    qId: "Apakah Komikumo (Android) bisa dipasang bersamaan dengan Mihon resmi?",
    aId: "Bisa. Komikumo Android memakai package ID id.glcode.mihonsync sehingga tidak menimpa Mihon resmi (app.mihon). Kamu bisa mengekspor cadangan .tachibk dari Mihon resmi dan memulihkannya langsung di Komikumo.",
    qEn: "Can Komikumo (Android) be installed alongside official Mihon?",
    aEn: "Yes. Komikumo for Android uses package ID id.glcode.mihonsync so it installs cleanly side-by-side with official Mihon (app.mihon). Export a .tachibk backup from official Mihon and restore it directly in Komikumo.",
  },
  {
    id: "copyright-hosting",
    qId: "Apakah komikumo.com menghosting manga pihak ketiga atau berafiliasi dengan repo ekstensi?",
    aId: "Tidak sama sekali. Kami tidak menghosting manga komersial pihak ketiga dan tidak menyediakan, merekomendasikan, maupun berafiliasi dengan repositori ekstensi pihak ketiga mana pun. Halaman Katalog hanya menyimpan metadata katalog (judul, sinopsis, indeks nomor/judul chapter, rating, dan diskusi teks). Satu-satunya gambar komik yang dihosting adalah karya orisinal yang diunggah langsung oleh pemegang hak ciptanya di Komikumo Creators — lengkap dengan mekanisme pelaporan & takedown DMCA otomatis.",
    qEn: "Does komikumo.com host third-party manga or affiliate with external extension repositories?",
    aEn: "No. We never host third-party commercial manga and do not provide, endorse, or affiliate with any external extension repositories. The Catalog hub stores metadata only (titles, synopses, chapter number/title index, ratings, and text discussions). The only comic images hosted are original works uploaded directly by their rights holders on Komikumo Creators, protected by automated DMCA reporting and takedown.",
  },
  {
    id: "byor-extensions",
    qId: "Bagaimana cara kerja sumber bacaan & Bring Your Own Repo (BYOR)?",
    aId: "Komikumo tidak menyertakan sumber konten bawaan selain karya orisinal Komikumo Creators dan berkas lokal (.cbz/.cbr/.pdf). Pengguna bebas menghubungkan server pribadi (OPDS, WebDAV, Suwayomi, Komga), feed webcomic RSS/Atom, mengimpor plugin portabel (.msync-src.json), atau menambahkan URL repositori pihak ketiga secara mandiri di perangkat masing-masing.",
    qEn: "How do reading sources and Bring Your Own Repo (BYOR) work?",
    aEn: "Komikumo ships with zero bundled third-party content sources beyond original Komikumo Creators works and local archives (.cbz/.cbr/.pdf). Users may connect self-hosted servers (OPDS, WebDAV, Suwayomi, Komga), RSS/Atom webcomic feeds, custom portable plugins (.msync-src.json), or external repositories independently on their own device.",
  },
  {
    id: "ios-pwa",
    qId: "Bagaimana cara pakai di iPhone / iPad (iOS / iPadOS)?",
    aId: "Kami tidak merilis aplikasi berbayar di Apple App Store. Akses resmi iOS & Browser adalah Komikumo Web Reader (PWA) di https://app.komikumo.com/ — buka di Safari, ketuk Share, lalu pilih Add to Home Screen.",
    qEn: "How do I use Komikumo on iPhone / iPad (iOS / iPadOS)?",
    aEn: "We do not publish any paid app on the Apple App Store. Official iOS & browser access is Komikumo Web Reader (PWA) at https://app.komikumo.com/ — open it in Safari, tap Share, and choose Add to Home Screen.",
  },
  {
    id: "apk-variants",
    qId: "Apa bedanya varian APK standard, clean, dan nogms?",
    aId: "standard cocok untuk mayoritas pengguna Android dengan laporan crash dan statistik penggunaan yang bisa dimatikan. clean bebas Firebase & telemetri. nogms bebas Google Play Services dan Firebase, cocok untuk GrapheneOS, LineageOS tanpa GApps, atau perangkat Huawei.",
    qEn: "What is the difference between standard, clean, and nogms APKs?",
    aEn: "standard targets most Android devices with crash reports and usage stats that you can turn off. clean removes Firebase & telemetry completely. nogms removes both Google Play Services and Firebase for GrapheneOS, de-Googled LineageOS, and Huawei devices.",
  },
  {
    id: "zero-server-sync",
    qId: "Kenapa sinkronisasi tidak butuh server khusus?",
    aId: "Setiap perangkat hanya menulis file delta terkompresi (< 2 KB) ke foldernya sendiri (devices/<device_id>/) di GLC Drive, WebDAV, atau S3/R2 milikmu. Karena setiap perangkat hanya menulis ke foldernya sendiri, tidak terjadi write-race dan tidak perlu server sync terpusat.",
    qEn: "How does multi-device sync work without a central sync server?",
    aEn: "Each device only writes compressed delta files (< 2 KB) to its own folder (devices/<device_id>/) on your GLC Drive, WebDAV, or S3/R2 storage. Because peers never overwrite each other's files, there are no write races and no central sync server is needed.",
  },
  {
    id: "private-vault",
    qId: "Apakah isi Private Vault atau akun login sumber pihak ketiga dikirim ke server?",
    aId: "Tidak pernah. Profil Private Vault & konten NSFW terisolasi fail-closed dan diblokir dari katalog publik. Kredensial login sumber pihak ketiga (cookie/token) juga disimpan 100% lokal di perangkatmu dan hanya dikirim ke host HTTPS resmi milik sumber tersebut.",
    qEn: "Are Private Vault entries or third-party source logins ever sent to our servers?",
    aEn: "Never. Private Vault profiles and NSFW entries are fail-closed isolated and blocked from the public catalog. Any third-party source login credentials (cookies/tokens) stay 100% local on your device and are sent strictly to that source's declared HTTPS hosts.",
  },
];
