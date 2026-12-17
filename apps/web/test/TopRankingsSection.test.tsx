import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import { TopRankingsSection } from "../src/components/TopRankingsSection";

const LABELS = {
  formatAll: "Semua Format",
  formatManga: "Manga (JP)",
  formatManhwa: "Manhwa (KR)",
  formatManhua: "Manhua (CN)",
};

describe("TopRankingsSection", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test("shows initial skeleton rows without collapsing to null and filters Sports -> Football cleanly", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/v1/genres?parent=sports")) {
        return new Response(
          JSON.stringify({
            genres: [
              { tag: "football", count: 5 },
              { tag: "basketball", count: 3 },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/v1/rankings") && url.includes("subgenre=football")) {
        return new Response(
          JSON.stringify({
            genre: "sports",
            subgenre: "football",
            rankings: [
              {
                rank: 1,
                work: {
                  workId: "wrk_bluelock",
                  canonicalTitle: "Blue Lock",
                  averageRating: 4.9,
                  ratingCount: 12,
                  commentCount: 4,
                  status: "ongoing",
                  releaseYear: 2018,
                  tags: ["Sports", "Football"],
                  coverUrl: "/v1/media/covers/cov_11111111111111111111111111111111",
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({
          rankings: [
            {
              rank: 1,
              work: {
                workId: "wrk_berserk",
                canonicalTitle: "BERSERK",
                averageRating: 5.0,
                ratingCount: 30,
                commentCount: 10,
                status: "ongoing",
                releaseYear: 1989,
                tags: ["Action", "Fantasy"],
                coverUrl: "/v1/media/covers/cov_22222222222222222222222222222222",
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const { container } = render(
      <TopRankingsSection
        lang="id"
        apiBase="https://msync-api.glcode.id"
        authHeaders={{}}
        apiOffline={false}
        genres={[
          { tag: "action", count: 100 },
          { tag: "sports", count: 12 },
          { tag: "empty-genre", count: 0 },
        ]}
        fallbackWorks={[]}
        selectedWorkId={null}
        renderStatusDot={() => null}
        onSelectWork={() => {}}
        onBrowseGenre={() => {}}
        labels={LABELS}
      />,
    );

    // Initial render must show skeletons rather than returning null
    expect(container.querySelectorAll(".rankings-skeleton-row").length).toBe(10);

    // Loaded default Top 10 entry appears with eager thumbnail
    expect(await screen.findByText("BERSERK")).toBeInTheDocument();
    const thumb = container.querySelector(".rankings-thumb img") as HTMLImageElement;
    expect(thumb?.getAttribute("loading")).toBe("eager");

    // 0-count genre is not rendered in the tab rail
    expect(screen.queryByRole("tab", { name: /Empty Genre/i })).not.toBeInTheDocument();

    // Switch to Sports -> populated sub-genres Football & Basketball appear, 0-count Volleyball does not
    await user.click(screen.getByRole("tab", { name: /Sports/i }));
    const footballChip = await screen.findByRole("button", { name: /Football/i });
    expect(screen.queryByRole("button", { name: /Volleyball/i })).not.toBeInTheDocument();

    await user.click(footballChip);
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Top 10 Sports · Football" })).toBeInTheDocument();
    });
    expect(await screen.findByText("Blue Lock")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalled();
  });
});
