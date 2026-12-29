import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test";
import { App } from "../src/App";

const WORK = {
  workId: "wrk_far_down",
  canonicalTitle: "The Player Hides His Past",
  averageRating: 0,
  ratingCount: 0,
  commentCount: 0,
  synopsis: "Ho-young wakes up inside the game he made.",
  tags: ["Action"],
};

function embedWork(work: object) {
  const el = document.createElement("script");
  el.id = "komikumo-route-work";
  el.type = "application/json";
  el.textContent = JSON.stringify(work);
  document.head.appendChild(el);
}

function canonicalHref() {
  return document.head.querySelector('link[rel="canonical"]')?.getAttribute("href");
}

describe("App direct links to /work/:id", () => {
  beforeEach(() => {
    window.history.replaceState({}, "", `/work/${WORK.workId}`);
    document.title = "Sent by the edge worker";
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    document.getElementById("komikumo-route-work")?.remove();
    document.head.querySelector('link[rel="canonical"]')?.remove();
    window.history.replaceState({}, "", "/");
  });

  test("shows the work from the page itself when the API cannot be reached", async () => {
    embedWork(WORK);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    render(<App />);

    expect((await screen.findAllByText(WORK.canonicalTitle)).length).toBeGreaterThan(0);
    await waitFor(() => expect(document.title).toContain(WORK.canonicalTitle));
    expect(canonicalHref()).toBe(`https://komikumo.com/work/${WORK.workId}`);
  });

  test("loads a work that is not on the first catalog page and never claims to be the homepage", async () => {
    let sendWork: (res: Response) => void = () => {};
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = input instanceof Request ? input.url : input.toString();
        if (url.endsWith(`/v1/works/${WORK.workId}`)) {
          return new Promise<Response>((resolve) => {
            sendWork = resolve;
          });
        }
        return Promise.resolve(Response.json({ works: [], genres: [] }));
      }),
    );
    render(<App />);

    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith(
        expect.stringContaining(`/v1/works/${WORK.workId}`),
        expect.anything(),
      ),
    );
    expect(document.title).toBe("Sent by the edge worker");
    expect(canonicalHref()).toBeUndefined();

    sendWork(Response.json(WORK));
    await waitFor(() => expect(document.title).toContain(WORK.canonicalTitle));
    expect(canonicalHref()).toBe(`https://komikumo.com/work/${WORK.workId}`);
  });
});
