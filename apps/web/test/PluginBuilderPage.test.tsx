import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import { PluginBuilderPage } from "../src/components/PluginBuilderPage";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("PluginBuilderPage URL auto-detect & AI prompt assistant", () => {
  test("auto-detects CMS from pasted site URL without requiring manual template selection", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          baseUrl: "https://komikawan.id",
          detectedTemplate: "mangathemesia",
          confidence: "high",
          siteName: "Komik Awan",
          lang: "id",
          mangaUrlDirectory: "/komik",
          extraHosts: ["cdn.komikawan.id"],
          botChallenge: false,
          httpStatus: 200,
          signals: ["ts_reader", "themesia"],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    render(<PluginBuilderPage lang="id" apiBase="https://api.komikumo.com" />);

    const urlInput = screen.getByLabelText(/Tempel link situs komik/i);
    await user.type(urlInput, "komikawan.id/komik/test");
    await user.click(screen.getByRole("button", { name: /Deteksi Otomatis/i }));

    await waitFor(() => {
      expect(screen.getByText(/Siap dipakai: Komik Awan/i)).toBeTruthy();
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.komikumo.com/v1/plugins/inspect-site",
      expect.objectContaining({ method: "POST" }),
    );
    expect(screen.getByRole("button", { name: /Unduh Plugin/i })).toBeTruthy();
  });

  test("copies AI prompt and validates fenced JSON pasted back from AI", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    render(<PluginBuilderPage lang="id" apiBase="https://api.komikumo.com" />);

    await user.type(screen.getByLabelText(/Tempel link situs komik/i), "https://customkomik.id");
    await user.click(screen.getByRole("button", { name: /Salin Prompt untuk AI/i }));

    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText.mock.calls[0]?.[0]).toContain("https://customkomik.id");
    expect(writeText.mock.calls[0]?.[0]).toContain("manifest.allowedHosts");

    const aiBox = screen.getByRole("textbox", { name: /Tempel JSON hasil AI/i });
    const fencedJson = [
      "```json",
      JSON.stringify({
        kind: "declarative_html",
        manifest: { name: "Custom Komik", lang: "id", allowedHosts: ["img.customkomik.id"] },
        baseUrl: "https://customkomik.id",
        search: { item: ".card", title: ".title", url: "a[href]" },
        chapters: { item: ".ch li", name: "a", url: "a[href]" },
        pages: { image: ".reader img", imageAttr: "data-src" },
      }),
      "```",
    ].join("\n");

    await user.click(aiBox);
    await user.paste(fencedJson);

    expect(screen.getByText("Custom Komik")).toBeTruthy();
    expect(screen.getByText(/id\.custom-komik/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Unduh \.msync-src\.json/i })).toBeTruthy();
  });
});
