import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vite-plus/test";
import { DownloadPage } from "../src/components/DownloadPage";
import {
  FALLBACK_MSYNC_RELEASES,
  FALLBACK_NIGHTLY_FEED,
  FALLBACK_STABLE_FEED,
  pickApkVariants,
  selectChannelFeedFromGitHubReleases,
} from "../src/lib/releases";

describe("DownloadPage & Nightly release channel", () => {
  test("switches cleanly between Stable and Nightly metadata, package ID, and APK links", async () => {
    const user = userEvent.setup();
    const onChannelChange = vi.fn();

    const { rerender } = render(
      <DownloadPage
        lang="id"
        channel="stable"
        onChannelChange={onChannelChange}
        feed={FALLBACK_STABLE_FEED}
        msyncReleases={FALLBACK_MSYNC_RELEASES}
        onNavigateDocs={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("heading", { name: `Mihon Sync ${FALLBACK_STABLE_FEED.tag_name}` }),
    ).toBeTruthy();
    expect(screen.getByText(/id\.glcode\.mihonsync —/)).toBeTruthy();
    expect(screen.getByRole("link", { name: /Unduh Clean APK/i })).toBeTruthy();

    await user.click(screen.getByRole("tab", { name: "Nightly" }));
    expect(onChannelChange).toHaveBeenCalledWith("nightly");

    rerender(
      <DownloadPage
        lang="id"
        channel="nightly"
        onChannelChange={onChannelChange}
        feed={FALLBACK_NIGHTLY_FEED}
        msyncReleases={FALLBACK_MSYNC_RELEASES}
        onNavigateDocs={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("heading", { name: `Mihon Sync Nightly ${FALLBACK_NIGHTLY_FEED.tag_name}` }),
    ).toBeTruthy();
    expect(screen.getAllByText(/id\.glcode\.mihonsync\.debug/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/ikon ungu-indigo berlabel NIGHTLY/i)).toBeTruthy();

    const nightlyArm64 = screen.getByRole("link", {
      name: new RegExp(`Unduh Nightly ${FALLBACK_NIGHTLY_FEED.tag_name}`, "i"),
    });
    expect(nightlyArm64.getAttribute("href")).toContain(
      `mihon-sync-${FALLBACK_NIGHTLY_FEED.tag_name}-arm64-v8a.apk`,
    );
    expect(screen.queryByRole("link", { name: /Unduh Clean APK/i })).toBeNull();
  });

  test("selectChannelFeedFromGitHubReleases picks latest stable vs r* nightly prerelease accurately", () => {
    const mockGitHubReleases = [
      { tag_name: "update-feed", prerelease: true, draft: false, assets: [] },
      {
        tag_name: "r8421",
        name: "Mihon Sync Nightly r8421",
        prerelease: true,
        draft: false,
        published_at: "2026-12-18T12:00:00Z",
        assets: [
          {
            name: "mihon-sync-r8421-arm64-v8a.apk",
            size: 52_000_000,
            browser_download_url: "https://example.com/mihon-sync-r8421-arm64-v8a.apk",
          },
        ],
      },
      {
        tag_name: "v0.21.3-sync.58",
        name: "Mihon Sync v0.21.3-sync.58",
        prerelease: false,
        draft: false,
        published_at: "2026-12-17T01:07:54Z",
        assets: [
          {
            name: "mihon-sync-v0.21.3-sync.58-arm64-v8a.apk",
            size: 51_000_000,
            browser_download_url: "https://example.com/mihon-sync-v0.21.3-sync.58-arm64-v8a.apk",
          },
        ],
      },
    ];

    const nightly = selectChannelFeedFromGitHubReleases(mockGitHubReleases, "nightly");
    expect(nightly?.tag_name).toBe("r8421");
    expect(pickApkVariants(nightly!).arm64.browser_download_url).toContain("r8421");
    expect(pickApkVariants(nightly!).cleanArm64).toBeNull();

    const stable = selectChannelFeedFromGitHubReleases(mockGitHubReleases, "stable");
    expect(stable?.tag_name).toBe("v0.21.3-sync.58");
    expect(pickApkVariants(stable!).arm64.browser_download_url).toContain("v0.21.3-sync.58");
  });
});
