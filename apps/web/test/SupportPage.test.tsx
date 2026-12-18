import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vite-plus/test";
import { SupportPage } from "../src/components/SupportPage";
import { SUPPORT_URLS } from "../src/lib/support";

describe("SupportPage", () => {
  test("renders dedicated Original Mihon support section with official donation & community links in Indonesian", () => {
    render(<SupportPage lang="id" onNavigateCreators={vi.fn()} />);

    expect(screen.getByRole("heading", { name: "Dukung Mihon Original" })).toBeTruthy();

    const patreonLink = screen.getByRole("link", { name: /Dukung via Patreon \(Mihon\)/i });
    expect(patreonLink.getAttribute("href")).toBe(SUPPORT_URLS.upstreamMihonPatreon);
    expect(patreonLink.getAttribute("target")).toBe("_blank");
    expect(patreonLink.getAttribute("rel")).toBe("noopener noreferrer");

    const ocLink = screen.getByRole("link", { name: /Dukung via Open Collective \(Mihon\)/i });
    expect(ocLink.getAttribute("href")).toBe(SUPPORT_URLS.upstreamMihonOpenCollective);

    expect(screen.getByRole("link", { name: /mihonapp\/mihon/i }).getAttribute("href")).toBe(
      SUPPORT_URLS.upstreamMihonRepo,
    );
    expect(screen.getByRole("link", { name: /mihon\.app/i }).getAttribute("href")).toBe(
      SUPPORT_URLS.upstreamMihon,
    );
    expect(screen.getByRole("link", { name: /Discord Resmi Mihon/i }).getAttribute("href")).toBe(
      SUPPORT_URLS.upstreamMihonDiscord,
    );
  });

  test("renders English copy and triggers Creators navigation callback", async () => {
    const user = userEvent.setup();
    const onNavigateCreators = vi.fn();

    render(<SupportPage lang="en" onNavigateCreators={onNavigateCreators} />);

    expect(screen.getByRole("heading", { name: "Support Original Mihon" })).toBeTruthy();
    expect(screen.getByText(/THAT MADE THIS POSSIBLE/i)).toBeTruthy();

    await user.click(screen.getByRole("button", { name: /Support Indie Creators/i }));
    expect(onNavigateCreators).toHaveBeenCalledTimes(1);
  });
});
