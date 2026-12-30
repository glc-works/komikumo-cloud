import type {
  CommentRecord,
  ReviewRecord,
  WorkChapterMetadata,
  WorkSummary,
} from "../components/CommunityDetail";

export interface CuratedWork extends WorkSummary {
  coverUrl: string;
  author: string;
  tags: string[];
  isPreview?: boolean;
}

export const SHOWCASE_WORKS: CuratedWork[] = [
  {
    workId: "preview-sakamoto-days",
    canonicalTitle: "Sakamoto Days",
    author: "Yuto Suzuki",
    synopsis:
      "Taro Sakamoto, pembunuh bayaran paling ditakuti di dunia bawah, memutuskan pensiun demi keluarga dan mengelola minimarket — namun masa lalunya terus memburunya.",
    status: "ongoing",
    releaseYear: 2020,
    coverUrl: "/assets/covers/c1.webp",
    tags: ["Action", "Comedy", "Weekly"],
    averageRating: 4.9,
    ratingCount: 142,
    commentCount: 38,
    chapterCount: 204,
    latestChapter: 204,
    isPreview: true,
  },
  {
    workId: "preview-kagurabachi",
    canonicalTitle: "Kagurabachi",
    author: "Takeru Hokazono",
    synopsis:
      "Chihiro muda menempa pedang bersama ayahnya yang legendaris hingga sebuah tragedi merenggut nyawa sang ayah dan enam katana terpesona miliknya.",
    status: "ongoing",
    releaseYear: 2023,
    coverUrl: "/assets/covers/c2.webp",
    tags: ["Action", "Fantasy", "Shonen"],
    averageRating: 4.8,
    ratingCount: 118,
    commentCount: 29,
    chapterCount: 72,
    latestChapter: 72,
    isPreview: true,
  },
  {
    workId: "preview-frieren",
    canonicalTitle: "Sousou no Frieren",
    author: "Kanehito Yamada & Tsukasa Abe",
    synopsis:
      "Setelah mengalahkan Raja Iblis, penyihir elf Frieren memulai perjalanan baru untuk memahami makna waktu, kenangan, dan kehidupan manusia yang singkat.",
    status: "ongoing",
    releaseYear: 2020,
    coverUrl: "/assets/covers/c3.webp",
    tags: ["Adventure", "Drama", "Fantasy"],
    averageRating: 4.9,
    ratingCount: 204,
    commentCount: 54,
    chapterCount: 130,
    latestChapter: 130,
    isPreview: true,
  },
  {
    workId: "preview-vagabond",
    canonicalTitle: "Vagabond",
    author: "Takehiko Inoue",
    synopsis:
      "Adaptasi epik perjalanan Shinmen Takezo menjadi pendekar pedang legendaris Miyamoto Musashi di era Sengoku Jepang.",
    status: "hiatus",
    releaseYear: 1998,
    coverUrl: "/assets/covers/c4.webp",
    tags: ["Seinen", "Historical", "Art"],
    averageRating: 5.0,
    ratingCount: 186,
    commentCount: 41,
    chapterCount: 327,
    latestChapter: 327,
    isPreview: true,
  },
  {
    workId: "preview-dandadan",
    canonicalTitle: "Dandadan",
    author: "Yukinobu Tatsu",
    synopsis:
      "Momo yang percaya hantu dan Okarun yang percaya alien saling menantang untuk membuktikan keyakinan masing-masing — dan berakhir terjebak dalam kekacauan supranatural.",
    status: "ongoing",
    releaseYear: 2021,
    coverUrl: "/assets/covers/c5.webp",
    tags: ["Action", "Sci-Fi", "Comedy"],
    averageRating: 4.8,
    ratingCount: 95,
    commentCount: 24,
    chapterCount: 188,
    latestChapter: 188,
    isPreview: true,
  },
  {
    workId: "preview-omniscient-reader",
    canonicalTitle: "Omniscient Reader's Viewpoint",
    author: "singNsong & Sleepy-C",
    synopsis:
      "Kim Dokja adalah satu-satunya pembaca yang menamatkan novel web apokaliptik sepanjang 3.149 bab — tepat ketika dunia nyata mendadak berubah mengikuti alur novel tersebut.",
    status: "ongoing",
    releaseYear: 2020,
    coverUrl: "/assets/covers/c6.webp",
    tags: ["Webtoon", "Action", "Fantasy"],
    averageRating: 4.9,
    ratingCount: 164,
    commentCount: 47,
    chapterCount: 252,
    latestChapter: 252,
    isPreview: true,
  },
];

export const SHOWCASE_CHAPTERS: Record<string, WorkChapterMetadata[]> = {
  "preview-sakamoto-days": [
    {
      chapterNumber: 204,
      volumeNumber: 21,
      chapterTitle: "Pergerakan The Order",
      publishedAtMs: 1742083200000,
      commentCount: 2,
    },
    {
      chapterNumber: 203,
      volumeNumber: 21,
      chapterTitle: "Penjara Bawah Tanah JAA",
      publishedAtMs: 1741478400000,
      commentCount: 0,
    },
    {
      chapterNumber: 202,
      volumeNumber: 21,
      chapterTitle: "Duel di Koridor",
      publishedAtMs: 1740873600000,
      commentCount: 0,
    },
    {
      chapterNumber: 2,
      volumeNumber: 1,
      chapterTitle: "Aturan Keluarga Sakamoto",
      publishedAtMs: 1606521600000,
      commentCount: 0,
    },
    {
      chapterNumber: 1,
      volumeNumber: 1,
      chapterTitle: "Pembunuh Bayaran Legendaris",
      publishedAtMs: 1605916800000,
      commentCount: 0,
    },
  ],
  "preview-kagurabachi": [
    {
      chapterNumber: 72,
      volumeNumber: 8,
      chapterTitle: "Hotel Bloodshed",
      publishedAtMs: 1742083200000,
      commentCount: 0,
    },
    {
      chapterNumber: 71,
      volumeNumber: 8,
      chapterTitle: "Samura & Kontrak Abadi",
      publishedAtMs: 1741478400000,
      commentCount: 0,
    },
    {
      chapterNumber: 1,
      volumeNumber: 1,
      chapterTitle: "Tugas yang Harus Diselesaikan",
      publishedAtMs: 1694995200000,
      commentCount: 0,
    },
  ],
  "preview-frieren": [
    {
      chapterNumber: 130,
      volumeNumber: 14,
      chapterTitle: "Jejak di Ibu Kota Kekaisaran",
      publishedAtMs: 1741478400000,
      commentCount: 1,
    },
    {
      chapterNumber: 129,
      volumeNumber: 14,
      chapterTitle: "Bayangan Pasukan Khusus",
      publishedAtMs: 1740873600000,
      commentCount: 0,
    },
    {
      chapterNumber: 1,
      volumeNumber: 1,
      chapterTitle: "Akhir dari Perjalanan",
      publishedAtMs: 1588032000000,
      commentCount: 0,
    },
  ],
  "preview-vagabond": [
    {
      chapterNumber: 327,
      volumeNumber: 37,
      chapterTitle: "Pria Bernama Tadaoki",
      publishedAtMs: 1432166400000,
      commentCount: 0,
    },
    {
      chapterNumber: 326,
      volumeNumber: 37,
      chapterTitle: "Sawah Musim Semi",
      publishedAtMs: 1429574400000,
      commentCount: 0,
    },
    {
      chapterNumber: 1,
      volumeNumber: 1,
      chapterTitle: "Shinmen Takezo",
      publishedAtMs: 905990400000,
      commentCount: 0,
    },
  ],
  "preview-dandadan": [
    {
      chapterNumber: 188,
      volumeNumber: 20,
      chapterTitle: "Serangan Koga",
      publishedAtMs: 1742083200000,
      commentCount: 0,
    },
    {
      chapterNumber: 1,
      volumeNumber: 1,
      chapterTitle: "Begitulah Cinta Dimulai, Ya Kan?",
      publishedAtMs: 1617667200000,
      commentCount: 0,
    },
  ],
  "preview-omniscient-reader": [
    {
      chapterNumber: 252,
      volumeNumber: null,
      chapterTitle: "Skenario Raja Iblis — Bagian Akhir",
      publishedAtMs: 1742083200000,
      commentCount: 0,
    },
    {
      chapterNumber: 251,
      volumeNumber: null,
      chapterTitle: "Konstelasi yang Mengawasi",
      publishedAtMs: 1741478400000,
      commentCount: 0,
    },
    {
      chapterNumber: 1,
      volumeNumber: null,
      chapterTitle: "Tiga Cara Bertahan Hidup di Dunia yang Hancur",
      publishedAtMs: 1590451200000,
      commentCount: 0,
    },
  ],
};

export const isShowcaseWork = (workId: string): boolean =>
  SHOWCASE_WORKS.some((w) => w.workId === workId);

export const SHOWCASE_REVIEWS: Record<string, ReviewRecord[]> = {
  "preview-sakamoto-days": [
    {
      workId: "preview-sakamoto-days",
      authorHandle: "@rei_reader",
      stars: 5,
      review:
        "Koreografi panel aksinya selalu rapi. Enak banget dibaca lanjut antara HP dan tablet lewat delta sync.",
      updatedAtMs: 1797120000000,
    },
  ],
  "preview-kagurabachi": [
    {
      workId: "preview-kagurabachi",
      authorHandle: "@koma_fan",
      stars: 5,
      review: "Pacing cepat dan panel double-spread-nya tajam di Web Reader layar lebar.",
      updatedAtMs: 1797110000000,
    },
  ],
  "preview-frieren": [
    {
      workId: "preview-frieren",
      authorHandle: "@shiori_id",
      stars: 5,
      review:
        "Cerita tenang tapi ngena banget. Cocok dibaca santai sebelum tidur dengan mode malam.",
      updatedAtMs: 1797100000000,
    },
  ],
};

export const SHOWCASE_COMMENTS: Record<string, CommentRecord[]> = {
  "preview-sakamoto-days": [
    {
      id: "prev-c1",
      workId: "preview-sakamoto-days",
      chapterNumber: 204,
      authorHandle: "@naka",
      body: "Transisi panel di halaman 12–15 gila sih, berasa nonton film laga.",
      isSpoiler: false,
      createdAtMs: 1797120000000,
    },
    {
      id: "prev-c2",
      workId: "preview-sakamoto-days",
      chapterNumber: 204,
      authorHandle: "@yori",
      body: "Twist akhir bab soal Order bikin penasaran kelanjutannya minggu depan!",
      isSpoiler: true,
      createdAtMs: 1797118000000,
    },
  ],
  "preview-frieren": [
    {
      id: "prev-c3",
      workId: "preview-frieren",
      chapterNumber: 130,
      authorHandle: "@arata",
      body: "Flashback Himmel selalu sukses bikin mata berkaca-kaca.",
      isSpoiler: false,
      createdAtMs: 1797100000000,
    },
  ],
};
