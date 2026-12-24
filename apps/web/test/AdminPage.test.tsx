import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import { AdminPage } from "../src/components/AdminPage";
import type { AdminOverview, AdminTelemetry } from "../src/lib/adminApi";

const OVERVIEW: AdminOverview = {
  visibleComments: 41,
  hiddenComments: 1,
  deletedComments: 2,
  reportedComments: 3,
  commenters: 12,
  activeAccounts: 57,
  commentedWorks: 9,
  commentedChapters: 30,
  chapters: [
    {
      workId: "wrk_1",
      title: "Blue Lock",
      chapterNumber: 10.5,
      commentCount: 4,
      hiddenCount: 1,
      lastCommentAtMs: 1_700_000_000_000,
    },
  ],
};

const TELEMETRY: AdminTelemetry = {
  configured: true,
  days: 30,
  sites: [
    {
      label: "Android",
      available: true,
      visitors: 77,
      visits: 88,
      pageviews: 99,
      events: [{ name: "app_open", count: 123 }],
    },
    { label: "Web", available: false, visitors: 0, visits: 0, pageviews: 0, events: [] },
  ],
};

const RELEASES = [
  {
    tag_name: "v1.0",
    published_at: "2026-12-21T00:00:00Z",
    assets: [{ name: "app.apk", download_count: 18 }],
  },
];

function json(body: unknown, status = 200): Response {
  return { ok: status < 400, status, json: async () => body } as Response;
}

function mockApi(overrides: { overview?: Response; telemetry?: Response; msync?: Response } = {}) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url.includes("/v1/admin/overview")) return overrides.overview ?? json(OVERVIEW);
    if (url.includes("/v1/admin/telemetry")) return overrides.telemetry ?? json(TELEMETRY);
    if (url.includes("/v1/admin/proposals")) return json({ total: 0, proposals: [] });
    if (url.includes("/komikumo-android/")) return json(RELEASES);
    return overrides.msync ?? json([]);
  });
}

function renderPage(token = "tok") {
  const props = { onSignIn: vi.fn(), onOpenWork: vi.fn() };
  render(<AdminPage lang="id" apiBase="https://api.test" token={token} canSignIn {...props} />);
  return props;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("AdminPage", () => {
  test("asks for sign-in without calling the API when signed out", async () => {
    const fetchMock = mockApi();
    const { onSignIn } = renderPage("");

    await userEvent.click(screen.getByRole("button", { name: "Masuk GLC ID" }));
    expect(onSignIn).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("shows a non-admin their own account ID and no data", async () => {
    const fetchMock = mockApi({ overview: json({ accountId: "acct-123" }, 403) });
    renderPage();

    expect(await screen.findByText("acct-123")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Komentar" })).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test("shows commented chapters, downloads, and telemetry", async () => {
    const fetchMock = mockApi();
    const { onOpenWork } = renderPage();

    await userEvent.click(await screen.findByRole("link", { name: "Blue Lock" }));
    expect(onOpenWork).toHaveBeenCalledWith("wrk_1");
    expect(screen.getByText("10.5")).toBeTruthy();
    expect(screen.getByText("(+1 disembunyikan)")).toBeTruthy();

    expect(await screen.findByText("v1.0")).toBeTruthy();
    expect(screen.getAllByText("18")).toHaveLength(2);
    expect(screen.getByText(/bukan jumlah orang/i)).toBeTruthy();

    expect(await screen.findByText("app_open")).toBeTruthy();
    expect(screen.getByText("77")).toBeTruthy();
    expect(screen.getByText(/Umami tidak bisa dibaca/i)).toBeTruthy();

    const overviewCall = fetchMock.mock.calls.find((c) => String(c[0]).includes("/overview"));
    expect(overviewCall?.[1]?.headers).toEqual({ Authorization: "Bearer tok" });
  });

  test("changes sort, page, and telemetry range", async () => {
    const fetchMock = mockApi();
    renderPage();
    const requested = (part: string) =>
      fetchMock.mock.calls.some((c) => String(c[0]).includes(part));

    await userEvent.click(await screen.findByRole("button", { name: "Berikutnya" }));
    await waitFor(() => expect(requested("sort=recent&limit=25&offset=25")).toBe(true));

    await userEvent.click(screen.getByRole("button", { name: "Terbanyak" }));
    await waitFor(() => expect(requested("sort=most&limit=25&offset=0")).toBe(true));

    await userEvent.click(screen.getByRole("button", { name: "7 hari" }));
    await waitFor(() => expect(requested("telemetry?days=7")).toBe(true));
  });

  test("says so when Umami is not connected and when GitHub data is partial", async () => {
    mockApi({
      telemetry: json({ configured: false, days: 30, sites: [] }),
      msync: json({}, 403),
    });
    renderPage();

    expect(await screen.findByText(/Umami belum disambungkan/i)).toBeTruthy();
    expect(await screen.findByText(/angka ini belum lengkap/i)).toBeTruthy();
  });

  test("keeps the page and offers a retry when another chapter page fails", async () => {
    mockApi();
    renderPage();
    const next = await screen.findByRole("button", { name: "Berikutnya" });
    await screen.findByText("app_open");

    mockApi({ overview: json({}, 500) });
    await userEvent.click(next);
    expect(await screen.findByText(/gagal diperbarui/i)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Blue Lock" })).toBeTruthy();
    expect(screen.getByText("app_open")).toBeTruthy();

    mockApi();
    await userEvent.click(screen.getByRole("button", { name: "Coba lagi" }));
    await waitFor(() => expect(screen.queryByText(/gagal diperbarui/i)).toBeNull());
  });

  test("offers a retry when the overview fails", async () => {
    mockApi({ overview: json({}, 500) });
    renderPage();

    const retry = await screen.findByRole("button", { name: "Coba lagi" });
    mockApi();
    await userEvent.click(retry);
    expect(await screen.findByRole("link", { name: "Blue Lock" })).toBeTruthy();
  });
});
