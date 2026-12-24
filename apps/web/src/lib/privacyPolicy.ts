import type { Lang } from "./i18n.ts";

/** Privacy policy of the web reader, Komikumo Exp and the desktop app. */
export const READER_PRIVACY_URL = "https://app.komikumo.com/privacy.html";
export const PRIVACY_EFFECTIVE_DATE = "2026-12-23";

interface LocalText {
  id: string;
  en: string;
}

export interface PrivacyPoint {
  label: LocalText;
  text: LocalText;
}

export interface PrivacySection {
  id: string;
  title: LocalText;
  /** A short sentence shown in bold before the first paragraph. */
  lead?: LocalText;
  paragraphs: LocalText[];
  points?: PrivacyPoint[];
}

export const PRIVACY_INTRO: LocalText = {
  id: "Halaman ini berlaku untuk situs komikumo.com serta aplikasi Android Komikumo stable dan nightly. Web reader, Komikumo Exp, dan aplikasi Desktop punya kebijakan sendiri.",
  en: "This page covers the komikumo.com site and the stable and nightly Komikumo Android apps. The web reader, Komikumo Exp and the desktop app have their own policy.",
};

export const PRIVACY_SECTIONS: PrivacySection[] = [
  {
    id: "basics",
    title: { id: "1. Tanpa iklan, tanpa jual data", en: "1. No ads, no selling data" },
    paragraphs: [
      {
        id: "Komikumo bebas iklan dan tidak menjual atau menyewakan data Anda. Anda bisa membaca tanpa akun. Pustaka, riwayat, dan progres baca di aplikasi tersimpan di perangkat Anda. Jika Anda mengaktifkan sinkronisasi, isinya juga disalin ke penyimpanan yang Anda pilih. Bagian di bawah menjelaskan apa lagi yang dikirim dan cara mematikannya.",
        en: "Komikumo has no ads and does not sell or rent your data. You can read without an account. The library, history and reading progress in the apps are stored on your device. If you turn on sync, they are also copied to the storage you choose. The sections below say what else is sent and how to turn it off.",
      },
    ],
  },
  {
    id: "website",
    title: { id: "2. Situs komikumo.com", en: "2. The komikumo.com site" },
    paragraphs: [
      {
        id: "Kami menghitung kunjungan dan unduhan memakai Umami, alat statistik yang kami jalankan sendiri di analytics.glcode.id. Situs ini tidak memasang cookie untuk statistik.",
        en: "We count visits and downloads with Umami, a statistics tool that we host ourselves at analytics.glcode.id. This site sets no cookies for statistics.",
      },
    ],
    points: [
      {
        label: { id: "Yang dikirim", en: "What is sent" },
        text: {
          id: "jenis halaman yang dibuka (misalnya katalog, halaman judul, atau unduhan), bahasa browser, dan nama berkas rilis yang Anda unduh. Judul, daftar, kreator, atau pencarian yang Anda buka tidak ikut dikirim.",
          en: "the kind of page you open (such as the catalog, a title page or downloads), your browser language, and the name of a release file you download. Which title, list or creator you opened, and what you searched for, is not sent.",
        },
      },
      {
        label: { id: "Yang juga terlihat server kami", en: "What our server also sees" },
        text: {
          id: "alamat IP dan jenis browser Anda, seperti pada situs lain. Umami memakainya untuk memperkirakan lokasi dan membedakan pengunjung, dan tidak menyimpan alamat IP itu.",
          en: "your IP address and browser type, as with any website. Umami uses them to estimate your location and to tell visitors apart, and does not save the IP address.",
        },
      },
      {
        label: { id: "Cara mematikan", en: "How to turn it off" },
        text: {
          id: "nyalakan Do Not Track atau Global Privacy Control di browser Anda. Setelah itu tidak ada yang dihitung.",
          en: "turn on Do Not Track or Global Privacy Control in your browser. Nothing is counted then.",
        },
      },
      {
        label: { id: "Jika Anda masuk akun", en: "If you sign in" },
        text: {
          id: "rating, komentar, status baca, dan daftar yang Anda buat di sini disimpan di akun Anda. Orang lain bisa melihat komentar, rating, dan daftar yang Anda buat publik.",
          en: "the ratings, comments, reading status and lists you make here are saved to your account. Other people can see your comments and ratings, and the lists you make public.",
        },
      },
      {
        label: { id: "Layanan lain", en: "Other services" },
        text: {
          id: "situs ini dijalankan lewat Cloudflare, yang bisa mengukur kecepatan halaman, memuat huruf dari Google Fonts, dan memuat gambar sampul dari situs asalnya. Info rilis diambil dari GitHub. Layanan itu melihat alamat IP Anda.",
          en: "this site runs on Cloudflare, which may measure how fast pages load, loads fonts from Google Fonts, and loads cover images from the sites that host them. Release information comes from GitHub. Those services see your IP address.",
        },
      },
    ],
  },
  {
    id: "android-stats",
    title: {
      id: "3. Statistik dan laporan crash di Android",
      en: "3. Usage stats and crash reports on Android",
    },
    paragraphs: [
      {
        id: "Bagian ini berlaku untuk APK standard dan nightly. APK clean dan nogms tidak mengirim statistik maupun laporan crash.",
        en: "This section is about the standard and nightly APKs. The clean and nogms APKs send no usage stats and no crash reports.",
      },
    ],
    points: [
      {
        label: { id: "Google Firebase", en: "Google Firebase" },
        text: {
          id: "Analytics memberi tahu kami berapa orang yang membuka aplikasi, dan Crashlytics mengirim laporan saat ada error. Google menerima ID acak untuk pemasangan ini, kapan aplikasi dibuka, bagian aplikasi yang terbuka (misalnya pembaca), versi aplikasi, model perangkat, versi Android, bahasa, dan perkiraan lokasi, dan memprosesnya untuk kami.",
          en: "Analytics tells us how many people open the app, and Crashlytics sends a report when something goes wrong. Google receives a random ID for this installation, when the app is opened, which part of the app was open (such as the reader), app version, device model, Android version, language and approximate location, and processes them for us.",
        },
      },
      {
        label: { id: "Laporan crash", en: "Crash reports" },
        text: {
          id: "berisi pesan error teknis dan letaknya di dalam kode. Kami tidak menambahkan judul atau riwayat baca, tetapi pesan otomatis bisa memuat nama ekstensi atau alamat yang sedang dibuka aplikasi.",
          en: "hold the technical error message and where in the code it happened. We do not add titles or reading history, but an automatic message can name an extension or an address the app was trying to open.",
        },
      },
      {
        label: { id: "Umami", en: "Umami" },
        text: {
          id: "versi yang memakainya mengirim satu hitungan aplikasi dibuka, paling sering sekali dalam 12 jam, berisi versi dan varian aplikasi, versi Android, bahasa, dan jenis penyimpanan sinkronisasi (GLC Drive, WebDAV, S3, atau tidak ada). Tidak ada judul, akun, atau ID perangkat, dan tidak dikirim saat Private Vault terbuka. Server kami juga melihat alamat IP Anda dan memakainya dengan cara yang sama seperti di situs.",
          en: "versions that use it send one count that the app was opened, at most once every 12 hours, with the app version and variant, Android version, language, and the kind of sync storage (GLC Drive, WebDAV, S3 or none). It holds no titles, account or device ID, and is not sent while a Private Vault is open. Our server also sees your IP address and uses it the same way as on the site.",
        },
      },
      {
        label: { id: "Cara mematikan", en: "How to turn it off" },
        text: {
          id: 'keduanya aktif sejak awal. Buka Pengaturan → Keamanan dan privasi, lalu matikan "Izinkan analitik" dan "Kirim log kerusakan". Yang pertama juga mematikan hitungan Umami.',
          en: 'both are on by default. Open Settings → Security and privacy and turn off "Allow analytics" and "Send crash logs". The first one also turns off the Umami count.',
        },
      },
    ],
  },
  {
    id: "normalization",
    title: { id: "4. Smart Library Normalization", en: "4. Smart Library Normalization" },
    lead: {
      id: "Kami tidak peduli apa yang Anda baca. Itu kebebasan Anda.",
      en: "We don't care what you read. It's your freedom.",
    },
    paragraphs: [
      {
        id: "Seri yang sama sering punya nama berbeda di tiap sumber dan bahasa. Smart Library Normalization mencocokkan nama-nama itu dengan detail judul yang dikirim pembaca. Kami memakainya untuk membangun layanan normalisasi kami.",
        en: "The same series often has a different name in every source and language. Smart Library Normalization matches those names, and it does that with details of titles that readers send us. We use them to build our normalization service.",
      },
    ],
    points: [
      {
        label: { id: "Kapan fitur ini aktif", en: "When it is on" },
        text: {
          id: "versi terbaru bertanya ke semua orang, termasuk yang sudah memakai aplikasi sebelum pertanyaan ini ada. Fitur ini tidak mengirim apa pun sebelum Anda menjawab atau jika Anda menolak. Jika Anda sudah pernah mematikannya, fitur ini tetap mati dan Anda tidak ditanya. Di versi yang belum punya pertanyaan ini, fitur ini aktif kecuali Anda mematikannya, jadi mungkin sudah ada judul yang terkirim dari versi itu.",
          en: "newer versions ask everyone, including people who already used the app before this question existed. The feature sends nothing before you answer, and nothing if you say no. If you had already turned it off, it stays off and you are not asked. In versions without this question the feature is on unless you turn it off, so titles may already have been sent from them.",
        },
      },
      {
        label: { id: "Yang dikirim", en: "What is sent" },
        text: {
          id: "untuk judul di pustaka Anda: judul, pengarang, deskripsi, status terbit, tautan sampul, tag, ID di tracker, ID sumber tempat Anda membacanya, serta daftar chapter berisi nomor, nama, dan tanggal. Posisi baca dan chapter yang sudah Anda baca tidak dikirim.",
          en: "for the titles in your library: the title, author, description, publication status, cover link, tags, tracker IDs, the ID of the source you read it from, and a chapter list with numbers, names and dates. Your reading position and which chapters you have read are not sent.",
        },
      },
      {
        label: { id: "Cara penyimpanannya", en: "How it is stored" },
        text: {
          id: "tanpa nama, akun, atau perangkat Anda. Judulnya bisa muncul di katalog publik komikumo.com, tanpa keterangan siapa yang mengirimnya. Alamat IP Anda dipakai untuk membatasi jumlah permintaan dan tidak disimpan bersama judul.",
          en: "without your name, account or device. Titles can appear in the public catalog on komikumo.com, and nothing there says who sent them. Your IP address is used to limit how many requests one connection can make and is not saved with the titles.",
        },
      },
      {
        label: { id: "Jika Anda masuk akun", en: "If you are signed in" },
        text: {
          id: "nama kategori Anda dan judul di dalamnya juga disimpan di akun Anda sebagai daftar privat.",
          en: "your category names and the titles in them are also saved to your account as private lists.",
        },
      },
      {
        label: { id: "Yang tidak ikut dikirim", en: "What is left out" },
        text: {
          id: "judul bertanda dewasa dan semua isi Private Vault. Versi terbaru juga tidak mengirim isi profil yang disembunyikan atau dikunci. Pengecualiannya, jika Anda sendiri membagikan sebuah kategori sebagai daftar, semua judul di dalamnya dikirim.",
          en: "titles tagged as adult and everything in a Private Vault. Newer versions also leave out every profile that is hidden or locked. The exception is a category you share as a list yourself: every title in it is sent.",
        },
      },
      {
        label: { id: "Rating dan komentar", en: "Ratings and comments" },
        text: {
          id: "selama fitur ini aktif, membuka tab Komunitas sebuah judul atau komentar chapter akan mencari judul itu, sehingga detailnya dikirim ke server kami. Ini juga berlaku di mode penyamaran.",
          en: "while the feature is on, opening a title's Community tab or the chapter comments looks that title up, which sends its details to our server. This also happens in incognito mode.",
        },
      },
      {
        label: { id: "Cara mematikan", en: "How to turn it off" },
        text: {
          id: "buka pengaturan Cloud Sync di aplikasi, lalu matikan Smart Library Normalization. Sejak itu pengiriman berhenti. Judul yang sudah terkirim tetap ada di katalog, dan kami tidak bisa mencari judul yang berasal dari satu orang karena tidak terhubung ke siapa pun.",
          en: "open the Cloud Sync settings in the app and turn off Smart Library Normalization. Sending stops from then on. Titles you already sent stay in the catalog, and we cannot find the ones that came from one person, because they are not linked to anyone.",
        },
      },
    ],
  },
  {
    id: "other-services",
    title: {
      id: "5. Layanan lain yang dihubungi aplikasi Android",
      en: "5. Other services the Android apps contact",
    },
    paragraphs: [
      {
        id: "Layanan berikut bukan milik kami. Mereka melihat alamat IP Anda dan mengikuti kebijakan mereka sendiri.",
        en: "These services are not ours. They see your IP address and follow their own policies.",
      },
    ],
    points: [
      {
        label: { id: "Rekomendasi", en: "Recommendations" },
        text: {
          id: "halaman Untukmu mengirim beberapa genre dan paling banyak tiga judul dari pustaka Anda ke AniList untuk mencari seri serupa. Tab judul serupa mengirim judul yang sedang Anda lihat. Untukmu tidak mengirimnya dari Private Vault.",
          en: "the For You page sends a few genres and up to three titles from your library to AniList to find similar series. The Similar tab sends the title you are looking at. For You does not do this in a Private Vault.",
        },
      },
      {
        label: { id: "Sumber dan tracker", en: "Sources and trackers" },
        text: {
          id: "sumber yang Anda pasang menerima pencarian Anda dan halaman yang Anda buka. Tracker yang Anda hubungkan menerima progres baca Anda.",
          en: "the sources you install receive your searches and the pages you open. The trackers you connect receive your reading progress.",
        },
      },
    ],
  },
  {
    id: "contact",
    title: { id: "6. Penghapusan data dan kontak", en: "6. Deleting data and contact" },
    paragraphs: [
      {
        id: "Menghapus data aplikasi atau mencopotnya akan menghapus catatan di perangkat Anda. Yang tersimpan di akun, di penyimpanan sinkronisasi, atau di katalog pada bagian 4 tidak ikut terhapus. Untuk pertanyaan privasi, buka issue di github.com/glc-works/komikumo-android.",
        en: "Clearing the app's data or uninstalling it deletes the records on your device. It does not delete what is saved to your account, your sync storage or the catalog in section 4. For privacy questions, open an issue at github.com/glc-works/komikumo-android.",
      },
    ],
  },
];

export function privacyText(text: LocalText, lang: Lang): string {
  return lang === "id" ? text.id : text.en;
}
