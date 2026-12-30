import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  ListsPage,
  type UserListDetailResponse,
  type UserListSummary,
} from "../src/components/ListsPage";

const SAMPLE_LIST: UserListSummary = {
  listId: "lst_sports1",
  slug: "sports-terbaik-a1b2c3",
  ownerHandle: "dexa",
  title: "Sports Terbaik",
  description: "Pilihan manga olahraga terbaik",
  visibility: "public",
  isNsfw: false,
  sourceCategoryKey: "default:sports",
  itemCount: 2,
  followerCount: 12,
  previewCovers: ["/v1/media/covers/cov_1"],
  isOwner: false,
  isFollowing: false,
  createdAtMs: 1_700_000_000_000,
  updatedAtMs: 1_700_000_000_000,
};

const NSFW_DETAIL: UserListDetailResponse = {
  list: {
    ...SAMPLE_LIST,
    listId: "lst_nsfw1",
    slug: "koleksi-18-plus",
    title: "Koleksi 18+ Pilihan",
    isNsfw: true,
    visibility: "unlisted",
  },
  items: [
    {
      work: {
        workId: "wrk_1",
        canonicalTitle: "Solo Leveling",
        averageRating: 4.8,
        ratingCount: 10,
        commentCount: 2,
        author: "Chugong",
        status: "completed",
        tags: ["Manhwa", "Action"],
        chapterCount: 200,
      },
      position: 0,
      note: "Wajib baca",
      addedAtMs: 1_700_000_000_000,
    },
  ],
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ListsPage", () => {
  it("loads public lists with includeNsfw=false by default and toggles 18+ on opt-in", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({ lists: [SAMPLE_LIST], total: 1 }),
    } as Response);

    render(
      <ListsPage
        lang="id"
        apiBase="https://api.example.test"
        webReaderUrl="https://msync.glcode.id/reader"
        token=""
        canSignIn={true}
        listSlug={null}
        onSelectListSlug={vi.fn()}
        onSelectWork={vi.fn()}
        onSignIn={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("Sports Terbaik")).toBeTruthy();
    });
    expect(screen.getByText(/12 pengikut/i)).toBeTruthy();
    expect(String(fetchMock.mock.calls[0]?.[0])).not.toContain("includeNsfw=true");

    fireEvent.click(screen.getByLabelText(/Tampilkan 18\+/i));
    await waitFor(() => {
      expect(fetchMock.mock.calls.some((c) => String(c[0]).includes("includeNsfw=true"))).toBe(
        true,
      );
    });
  });

  it("gates 18+ NSFW list detail until viewer confirms age, then allows following with live follower count", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/follow")) {
        return {
          ok: true,
          json: async () => ({ following: true, followerCount: 13 }),
        } as Response;
      }
      return {
        ok: true,
        json: async () => NSFW_DETAIL,
      } as Response;
    });

    render(
      <ListsPage
        lang="id"
        apiBase="https://api.example.test"
        webReaderUrl="https://msync.glcode.id/reader"
        token="dev:tester-1"
        canSignIn={true}
        listSlug="koleksi-18-plus"
        onSelectListSlug={vi.fn()}
        onSelectWork={vi.fn()}
        onSignIn={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(/Lanjutkan \(Saya 18\+\)/i)).toBeTruthy();
    });
    expect(screen.queryByText("Solo Leveling")).toBeNull();

    fireEvent.click(screen.getByText(/Lanjutkan \(Saya 18\+\)/i));
    await waitFor(() => {
      expect(screen.getByRole("link", { name: "Solo Leveling" })).toHaveAttribute(
        "href",
        expect.stringMatching(/^\/work\//),
      );
    });
    expect(screen.getByText(/tanpa perlu memasang source/i)).toBeTruthy();
    const followBtn = screen.getByRole("button", { name: /\+ Ikuti List \(12\)/i });
    fireEvent.click(followBtn);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /✓ Mengikuti \(13\)/i })).toBeTruthy();
    });
  });
});
