import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vite-plus/test";
import { CommunityDetail, type WorkSummary } from "../src/components/CommunityDetail";

const LABELS = {
  worksHeading: "Katalog",
  emptyWorks: "Kosong",
  tabOverview: "Ringkasan",
  tabChapters: "Chapter",
  tabDiscussions: "Diskusi",
  closeDetail: "Tutup",
  scoreDistHeading: "Distribusi Skor",
  similarWorksHeading: "Serupa di Katalog",
  rateHeading: "Beri Rating",
  reviewPlaceholder: "Tulis ulasan",
  saveRating: "Simpan",
  signInPrompt: "Masuk dulu",
  previewReadOnly: "Pratinjau",
  reviewsHeading: "Ulasan",
  discussionsHeading: "Diskusi",
  commentSortNew: "Terbaru",
  commentSortTop: "Teratas",
  inlineSpoilerHint: "Spoiler",
  chaptersHeading: "Chapter",
  chaptersSearchPlaceholder: "Cari chapter",
  chaptersSortNewest: "Terbaru",
  chaptersSortOldest: "Terlama",
  chaptersEmpty: "Belum ada chapter",
  chaptersNotice: "Hanya metadata chapter",
  openInMsyncBtn: "Buka di Komikumo",
  continueReadingBtn: "Lanjut Baca",
  saveToLibrary: "Simpan ke Pustaka",
  removeFromLibrary: "Hapus",
  statusReading: "Sedang Dibaca",
  statusPlan: "Rencana Baca",
  statusCompleted: "Selesai",
  statusOnHold: "Ditunda",
  statusDropped: "Berhenti",
  libraryFilterFav: "Favorit",
  aliasesHeading: "Judul Lain",
  trackersHeading: "Tracker",
  officialLinksHeading: "Tautan Resmi",
  clearChapterFilter: "Hapus filter",
  chapterFilterPlaceholder: "Chapter",
  commentPlaceholder: "Komentar",
  chapterNumPlaceholder: "No",
  spoilerLabel: "Spoiler",
  postComment: "Kirim",
  spoilerBtn: "Tampilkan",
  statComments: "komentar",
};

describe("CommunityDetail", () => {
  test("cleans markdown synopsis, collapses >8 tags, updates document.title, and renders structured details", async () => {
    const user = userEvent.setup();
    document.title = "Komikumo — Katalog";

    const work: WorkSummary = {
      workId: "wrk_chiikawa",
      canonicalTitle: "Chiikawa",
      author: "Nagano",
      synopsis:
        "**Year:** 2020 · **Views:** 147.9K --- Chiikawa is a *small* and **cute** creature.\n\n**Links:** - [AniList](https://anilist.co/manga/140855)",
      status: "ongoing",
      releaseYear: 2020,
      averageRating: 4.8,
      ratingCount: 15,
      commentCount: 3,
      latestChapter: 1246,
      chapterCount: 1000,
      tags: [
        "Manga",
        "Comedy",
        "Slice of Life",
        "Seinen",
        "Gourmet",
        "Animals",
        "Cats",
        "Otters",
        "Fantasy",
        "Adventure",
      ],
    };

    const { unmount } = render(
      <CommunityDetail
        selected={work}
        onClose={() => {}}
        onSelectWork={() => {}}
        details={{
          workId: "wrk_chiikawa",
          aliases: [{ title: "ちいかわ", kind: "anilist_native" }],
          trackerListings: [
            {
              tracker: "anilist",
              remoteId: "140855",
              listedTitle: "Chiikawa",
              url: "https://anilist.co/manga/140855",
            },
          ],
          officialLinks: [
            { site: "Official", url: "https://example.com/chiikawa", lang: "Japanese" },
          ],
        }}
        token=""
        isPreviewMode={false}
        webReaderUrl="https://msync-app.glcode.id"
        apiBase="https://msync-api.glcode.id"
        chapters={[]}
        stars={5}
        setStars={() => {}}
        reviewText=""
        setReviewText={() => {}}
        reviews={[]}
        comments={[]}
        commentSort="new"
        setCommentSort={() => {}}
        onVoteComment={() => {}}
        chapterFilter=""
        setChapterFilter={() => {}}
        commentBody=""
        setCommentBody={() => {}}
        commentChapter=""
        setCommentChapter={() => {}}
        commentSpoiler={false}
        setCommentSpoiler={() => {}}
        revealed={{}}
        onReveal={() => {}}
        onRateSubmit={(e) => e.preventDefault()}
        onCommentSubmit={(e) => e.preventDefault()}
        labels={LABELS}
      />,
    );

    // Dynamic page title while sheet is open
    expect(document.title).toBe("Chiikawa — Komikumo");

    // Cleaned synopsis with zero raw markdown markers or scraped footer
    expect(screen.getByText("Chiikawa is a small and cute creature.")).toBeInTheDocument();
    expect(screen.queryByText(/\*\*Year:\*\*/)).not.toBeInTheDocument();
    expect(screen.queryByText(/147\.9K/)).not.toBeInTheDocument();

    // Header shows consistent latest chapter (Ch. 1246)
    expect(screen.getByText("Ch. 1246")).toBeInTheDocument();

    // Tags collapsed to 8 + '+2' toggle button
    const moreBtn = screen.getByRole("button", { name: "+2" });
    expect(screen.queryByText("Adventure")).not.toBeInTheDocument();
    await user.click(moreBtn);
    expect(screen.getByText("Adventure")).toBeInTheDocument();

    // Structured details render cleanly
    expect(screen.getByText("ちいかわ")).toBeInTheDocument();
    expect(screen.getByText("AniList")).toBeInTheDocument();

    // Restores previous document.title on close/unmount
    unmount();
    expect(document.title).toBe("Komikumo — Katalog");
  });
});
