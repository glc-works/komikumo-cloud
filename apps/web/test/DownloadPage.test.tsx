import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vite-plus/test";
import { DownloadPage } from "../src/components/DownloadPage";
import {
  FALLBACK_MSYNC_RELEASES,
  FALLBACK_NIGHTLY_FEED,
  FALLBACK_STABLE_FEED,
  pickApkVariants,
  selectChannelFeedFromGitHubReleases,
  WEB_READER_URL,
} from "../src/lib/releases";

function renderDownload(
  overrides: Partial<{
    lang: "id" | "en";
    channel: "stable" | "nightly";
    feed: typeof FALLBACK_STABLE_FEED;
  }> = {},
) {
  const onChannelChange = vi.fn();
  const channel = overrides.channel ?? "stable";
  const feed =
    overrides.feed ?? (channel === "nightly" ? FALLBACK_NIGHTLY_FEED : FALLBACK_STABLE_FEED);
  const result = render(
    <DownloadPage
      lang={overrides.lang ?? "id"}
      channel={channel}
      onChannelChange={onChannelChange}
      feed={feed}
      stableFeed={FALLBACK_STABLE_FEED}
      msyncReleases={FALLBACK_MSYNC_RELEASES}
      onNavigateDocs={vi.fn()}
    />,
  );
  return { ...result, onChannelChange };
}

describe("DownloadPage & Nightly release channel", () => {
  test("switches cleanly between Stable and Nightly metadata, package ID, and APK links", async () => {
    const user = userEvent.setup();
    const { rerender, onChannelChange } = renderDownload();

    expect(
      screen.getByRole("heading", { name: `Komikumo Android ${FALLBACK_STABLE_FEED.tag_name}` }),
    ).toBeTruthy();
    expect(screen.getByText(/id\.glcode\.mihonsync —/)).toBeTruthy();
    expect(screen.getByRole("link", { name: /Unduh Clean APK/i })).toBeTruthy();
    expect(screen.queryByText(/Mihon Sync/)).toBeNull();

    await user.click(screen.getByRole("tab", { name: "Nightly" }));
    expect(onChannelChange).toHaveBeenCalledWith("nightly");

    rerender(
      <DownloadPage
        lang="id"
        channel="nightly"
        onChannelChange={onChannelChange}
        feed={FALLBACK_NIGHTLY_FEED}
        stableFeed={FALLBACK_STABLE_FEED}
        msyncReleases={FALLBACK_MSYNC_RELEASES}
        onNavigateDocs={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("heading", {
        name: `Komikumo Android Nightly ${FALLBACK_NIGHTLY_FEED.tag_name}`,
      }),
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

  test("highlights the three main platforms above secondary Android variants", () => {
    renderDownload();

    const platforms = screen.getByRole("region", { name: /platform utama/i });
    expect(within(platforms).getByRole("heading", { name: /Komikumo Android/i })).toBeTruthy();
    expect(
      within(platforms).getByRole("heading", { name: /Komikumo Desktop \(Tauri v2\)/i }),
    ).toBeTruthy();
    expect(
      within(platforms).getByRole("heading", { name: /Komikumo Web Reader \(PWA\)/i }),
    ).toBeTruthy();
    expect(within(platforms).getByText("ANDROID · DESKTOP · WEB READER PWA")).toBeTruthy();

    const recommended = within(platforms).getAllByText("DIREKOMENDASIKAN");
    expect(recommended).toHaveLength(1);

    const androidCta = within(platforms).getByRole("link", { name: /Unduh arm64-v8a APK/i });
    expect(androidCta.className).toContain("btn-primary");
    expect(androidCta.getAttribute("href")).toContain(
      `mihon-sync-${FALLBACK_STABLE_FEED.tag_name}-arm64-v8a.apk`,
    );

    const desktopCta = within(platforms).getByRole("link", {
      name: new RegExp(`Unduh Komikumo Desktop \\(${FALLBACK_MSYNC_RELEASES.desktopTag}\\)`, "i"),
    });
    expect(desktopCta.getAttribute("href")).toBe(FALLBACK_MSYNC_RELEASES.desktopReleaseUrl);

    const webCta = within(platforms).getByRole("link", { name: /Buka Web Reader/i });
    expect(webCta.getAttribute("href")).toBe(WEB_READER_URL);

    const secondary = screen.getByRole("region", { name: /varian android/i });
    expect(within(secondary).queryByText("DIREKOMENDASIKAN")).toBeNull();
    expect(within(secondary).queryByText("ANDROID · DESKTOP · WEB READER PWA")).toBeNull();
    expect(within(secondary).getByRole("link", { name: /Unduh Clean APK/i }).className).toContain(
      "btn-secondary",
    );
    expect(within(secondary).getByRole("link", { name: /Unduh No-GMS APK/i }).className).toContain(
      "btn-secondary",
    );
    expect(within(secondary).getByRole("link", { name: /Universal APK/i })).toBeTruthy();
    expect(within(secondary).getByRole("link", { name: /armeabi-v7a/i })).toBeTruthy();
    expect(
      within(secondary).getByRole("button", { name: /Salin URL Preset/i }).className,
    ).toContain("btn-secondary");

    const exp = screen.getByRole("region", { name: /Komikumo Exp/i });
    expect(within(exp).queryByText(/DIREKOMENDASIKAN/)).toBeNull();
    expect(within(exp).queryByText(/Komikumo Android Experimental/)).toBeNull();
    const fullApk = within(exp).getByRole("link", { name: /Unduh Full APK/i });
    expect(fullApk.className).toContain("btn-secondary");
    expect(fullApk.getAttribute("href")).toBe(FALLBACK_MSYNC_RELEASES.androidFullApkUrl);
    expect(within(exp).getByText(/id\.glcode\.msync/)).toBeTruthy();

    expect(screen.getByText("msync-exp")).toBeTruthy();
    expect(screen.queryByText("msync-experimental")).toBeNull();
  });

  test("selectChannelFeedFromGitHubReleases picks latest stable vs r* nightly prerelease accurately", () => {
    const mockGitHubReleases = [
      { tag_name: "update-feed", prerelease: true, draft: false, assets: [] },
      {
        tag_name: "r8421",
        name: "Komikumo Nightly r8421",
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
        name: "Komikumo v0.21.3-sync.58",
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

  test("renders inline release highlights and links to full changelogs", async () => {
    const user = userEvent.setup();
    const onNavigateChangelogs = vi.fn();

    render(
      <DownloadPage
        lang="id"
        channel="stable"
        onChannelChange={vi.fn()}
        feed={FALLBACK_STABLE_FEED}
        stableFeed={{
          ...FALLBACK_STABLE_FEED,
          body: "- Fitur statistik baca baru\n- Perbaikan isolasi kategori profil",
        }}
        msyncReleases={FALLBACK_MSYNC_RELEASES}
        onNavigateDocs={vi.fn()}
        onNavigateChangelogs={onNavigateChangelogs}
      />,
    );

    expect(screen.getByText("Fitur statistik baca baru")).toBeTruthy();
    expect(screen.getByText("Perbaikan isolasi kategori profil")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Semua Changelog →" }));
    expect(onNavigateChangelogs).toHaveBeenCalledTimes(1);
  });
});
