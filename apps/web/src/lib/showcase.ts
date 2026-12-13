import type { CommentRecord, ReviewRecord, WorkSummary } from "../components/CommunityDetail";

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
    coverUrl: "/assets/covers/c1.webp",
    tags: ["Action", "Comedy", "Weekly"],
    averageRating: 4.9,
    ratingCount: 142,
    commentCount: 38,
    isPreview: true,
  },
  {
    workId: "preview-kagurabachi",
    canonicalTitle: "Kagurabachi",
    author: "Takeru Hokazono",
    coverUrl: "/assets/covers/c2.webp",
    tags: ["Action", "Fantasy", "Shonen"],
    averageRating: 4.8,
    ratingCount: 118,
    commentCount: 29,
    isPreview: true,
  },
  {
    workId: "preview-frieren",
    canonicalTitle: "Sousou no Frieren",
    author: "Kanehito Yamada & Tsukasa Abe",
    coverUrl: "/assets/covers/c3.webp",
    tags: ["Adventure", "Drama", "Fantasy"],
    averageRating: 4.9,
    ratingCount: 204,
    commentCount: 54,
    isPreview: true,
  },
  {
    workId: "preview-vagabond",
    canonicalTitle: "Vagabond",
    author: "Takehiko Inoue",
    coverUrl: "/assets/covers/c4.webp",
    tags: ["Seinen", "Historical", "Art"],
    averageRating: 5.0,
    ratingCount: 186,
    commentCount: 41,
    isPreview: true,
  },
  {
    workId: "preview-dandadan",
    canonicalTitle: "Dandadan",
    author: "Yukinobu Tatsu",
    coverUrl: "/assets/covers/c5.webp",
    tags: ["Action", "Sci-Fi", "Comedy"],
    averageRating: 4.8,
    ratingCount: 95,
    commentCount: 24,
    isPreview: true,
  },
  {
    workId: "preview-omniscient-reader",
    canonicalTitle: "Omniscient Reader's Viewpoint",
    author: "singNsong & Sleepy-C",
    coverUrl: "/assets/covers/c6.webp",
    tags: ["Webtoon", "Action", "Fantasy"],
    averageRating: 4.9,
    ratingCount: 164,
    commentCount: 47,
    isPreview: true,
  },
];

export const SHOWCASE_REVIEWS: Record<string, ReviewRecord[]> = {
  "preview-sakamoto-days": [
    {
      workId: "preview-sakamoto-days",
      authorHandle: "@rei_reader",
      stars: 5,
      review: "Koreografi panel aksinya selalu rapi. Enak banget dibaca lanjut antara HP dan tablet lewat delta sync.",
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
      review: "Cerita tenang tapi ngena banget. Cocok dibaca santai sebelum tidur dengan mode malam.",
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
