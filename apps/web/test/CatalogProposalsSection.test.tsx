import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import { CatalogProposalsSection } from "../src/components/CatalogProposalsSection";
import type { CatalogProposal } from "../src/lib/adminApi";

const ALIAS: CatalogProposal = {
  id: "prop_1",
  workId: "wrk_1",
  workTitle: "One Piece",
  submitCount: 3,
  createdAtMs: 1,
  changes: { titles: ["Naruto"], tags: [], chapters: [] },
};
const NEW_TITLE: CatalogProposal = {
  id: "prop_2",
  submitCount: 1,
  createdAtMs: 1,
  changes: {
    titles: ["Bleach"],
    author: "Tite Kubo",
    tags: ["Action"],
    externalIds: { anilist: 30012, mal: null },
    chapters: Array.from({ length: 7 }, (_, i) => ({ chapterNumber: i + 1 })),
  },
};

function mockApi(decision: number) {
  let pending = [ALIAS, NEW_TITLE];
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const id = /proposals\/(\w+)\//.exec(String(input))?.[1];
    if (init?.method !== "POST") {
      const body = { total: pending.length, proposals: pending };
      return { ok: true, status: 200, json: async () => body } as Response;
    }
    if (decision < 400) pending = pending.filter((p) => p.id !== id);
    return { ok: decision < 400, status: decision } as Response;
  });
}

function renderSection() {
  render(<CatalogProposalsSection lang="id" apiBase="https://api.test" token="tok" />);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("CatalogProposalsSection", () => {
  test("shows what each proposal would change", async () => {
    mockApi(204);
    renderSection();

    const alias = await screen.findByRole("article", { name: "One Piece" });
    expect(within(alias).getByText("Naruto")).toBeTruthy();
    expect(within(alias).getByText(/judul yang sudah ada, dikirim 3 kali/)).toBeTruthy();

    const added = screen.getByRole("article", { name: "Bleach" });
    expect(within(added).getByText("Tite Kubo")).toBeTruthy();
    expect(within(added).getByText("anilist 30012")).toBeTruthy();
    expect(within(added).getByText("1, 2, 3, 4, 5, dan 2 lagi")).toBeTruthy();
    expect(within(added).queryByText("Judul lain")).toBeNull();
  });

  test("sends the decision and removes the proposal", async () => {
    const fetchMock = mockApi(204);
    renderSection();
    const alias = await screen.findByRole("article", { name: "One Piece" });

    await userEvent.click(within(alias).getByRole("button", { name: "Tolak" }));
    await waitFor(() => expect(screen.queryByRole("article", { name: "One Piece" })).toBeNull());
    expect(screen.getByRole("heading", { name: "Usulan katalog (1)" })).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith("https://api.test/v1/admin/proposals/prop_1/reject", {
      method: "POST",
      headers: { Authorization: "Bearer tok" },
    });
  });

  test("keeps the proposal and explains a conflict", async () => {
    mockApi(409);
    renderSection();
    const added = await screen.findByRole("article", { name: "Bleach" });

    await userEvent.click(within(added).getByRole("button", { name: "Setujui" }));
    expect(await within(added).findByText(/ID-nya sudah dipakai judul lain/)).toBeTruthy();
    expect(within(added).getByRole("button", { name: "Setujui" })).toHaveProperty(
      "disabled",
      false,
    );
  });
});
