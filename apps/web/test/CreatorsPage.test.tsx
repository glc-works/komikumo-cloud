import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import { CreatorsPage } from "../src/components/CreatorsPage";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("CreatorsPage", () => {
  test("says what to do when the upload space is full", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
      if (init?.method === "POST") return { ok: false, status: 507 } as Response;
      return { ok: true, status: 200, json: async () => ({ series: [] }) } as Response;
    });
    const user = userEvent.setup();
    render(
      <CreatorsPage
        lang="id"
        apiBase="https://api.test"
        token="tok"
        creatorSlug={null}
        onSelectSlug={() => {}}
        onSignIn={() => {}}
      />,
    );

    await user.click(screen.getByRole("button", { name: /Studio Saya/ }));
    await user.type(screen.getByLabelText(/Judul Komik/), "Pendekar Langit");
    await user.upload(
      screen.getByLabelText(/Cover/),
      new File(["x"], "cover.png", { type: "image/png" }),
    );
    await user.click(screen.getByRole("checkbox", { name: /komik ini adalah karya/ }));
    await user.click(screen.getByRole("button", { name: /Buat Seri/ }));

    expect(await screen.findByText(/Ruang upload kamu sudah penuh/)).toBeTruthy();
    const posts = fetchMock.mock.calls.filter(([, init]) => init?.method === "POST");
    expect(posts).toHaveLength(1);
  });
});
