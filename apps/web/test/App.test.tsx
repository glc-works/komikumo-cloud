import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test";
import { App } from "../src/App";
import { setStoredToken } from "../src/oidc";

function makeWork(workId: string, canonicalTitle: string) {
  return {
    workId,
    canonicalTitle,
    averageRating: 0,
    ratingCount: 0,
    commentCount: 0,
    synopsis: `${canonicalTitle} synopsis.`,
    tags: ["Action"],
  };
}

const FIRST = makeWork("wrk_first", "The Player Hides His Past");
const SIMILAR = makeWork("wrk_similar", "A Similar Story");
const NOT_FOUND = () => new Response("", { status: 404 });

const EMPTY_ANSWER = { works: [], genres: [], comments: [], reviews: [], chapters: [] };

type Handler = (init?: RequestInit) => Response | Promise<Response>;

/** Answers API paths from `routes`; everything else is an empty catalog. */
function mockApi(routes: Record<string, Handler>) {
  const calls: { path: string; headers: Headers }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : input.toString());
      const path = url.pathname;
      calls.push({ path, headers: new Headers(init?.headers) });
      const isTrendingShelf =
        url.searchParams.get("sort") === "trending" && url.searchParams.get("limit") === "6";
      const handler = (isTrendingShelf && routes[`${path}?sort=trending`]) || routes[path];
      return handler ? handler(init) : Response.json(EMPTY_ANSWER);
    }),
  );
  return {
    workCalls: (id: string) => calls.filter((c) => c.path === `/v1/works/${id}`),
  };
}

function embedWork(work: object) {
  const el = document.createElement("script");
  el.id = "komikumo-route-work";
  el.type = "application/json";
  el.textContent = JSON.stringify(work);
  document.head.appendChild(el);
}

const canonicalHref = () =>
  document.head.querySelector('link[rel="canonical"]')?.getAttribute("href");
const robots = () => document.head.querySelector('meta[name="robots"]')?.getAttribute("content");
const findTitle = (name: string) => screen.findByRole("heading", { level: 2, name });

/** What the browser does on Back: change the address, then tell the page. */
function goBackTo(path: string) {
  act(() => {
    window.history.replaceState({}, "", path);
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
}

describe("App links to /work/:id", () => {
  beforeEach(() => {
    window.history.replaceState({}, "", `/work/${FIRST.workId}`);
    document.head.innerHTML = '<meta name="robots" content="sent by the edge worker" />';
    document.title = "Sent by the edge worker";
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    setStoredToken("");
    document.head.innerHTML = "";
    window.history.replaceState({}, "", "/");
  });

  test("shows the work from the page itself when the API cannot be reached", async () => {
    embedWork(FIRST);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    render(<App />);

    expect(await findTitle(FIRST.canonicalTitle)).toBeInTheDocument();
    expect(document.title).toContain(FIRST.canonicalTitle);
    expect(canonicalHref()).toBe(`https://komikumo.com/work/${FIRST.workId}`);
  });

  test("loads a work that is not in the catalog and never claims to be the homepage", async () => {
    let sendWork: (res: Response) => void = () => {};
    const api = mockApi({
      [`/v1/works/${FIRST.workId}`]: () =>
        new Promise<Response>((resolve) => {
          sendWork = resolve;
        }),
    });
    render(<App />);

    await waitFor(() => expect(api.workCalls(FIRST.workId)).toHaveLength(1));
    expect(document.title).toBe("Sent by the edge worker");
    expect(canonicalHref()).toBeUndefined();

    sendWork(Response.json(FIRST));
    expect(await findTitle(FIRST.canonicalTitle)).toBeInTheDocument();
    expect(canonicalHref()).toBe(`https://komikumo.com/work/${FIRST.workId}`);
  });

  test("a missing work says so and keeps the server's noindex head", async () => {
    mockApi({ [`/v1/works/${FIRST.workId}`]: NOT_FOUND });
    render(<App />);

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(robots()).toBe("sent by the edge worker");
    expect(canonicalHref()).toBeUndefined();
  });

  test("Back from a similar title shows the first title again", async () => {
    const user = userEvent.setup();
    embedWork(FIRST);
    mockApi({
      [`/v1/works/${FIRST.workId}`]: () => Response.json(FIRST),
      [`/v1/works/${FIRST.workId}/details`]: () =>
        Response.json({ workId: FIRST.workId, similarWorks: [SIMILAR] }),
    });
    render(<App />);
    await findTitle(FIRST.canonicalTitle);

    const link = await screen.findByRole("link", { name: new RegExp(SIMILAR.canonicalTitle) });
    expect(link).toHaveAttribute("href", `/work/${SIMILAR.workId}`);
    await user.click(link);
    expect(await findTitle(SIMILAR.canonicalTitle)).toBeInTheDocument();
    expect(window.location.pathname).toBe(`/work/${SIMILAR.workId}`);

    goBackTo(`/work/${FIRST.workId}`);
    expect(await findTitle(FIRST.canonicalTitle)).toBeInTheDocument();
    await waitFor(() => expect(canonicalHref()).toBe(`https://komikumo.com/work/${FIRST.workId}`));
  });

  test("closing the title returns to the homepage and its own head", async () => {
    const user = userEvent.setup();
    embedWork(FIRST);
    mockApi({});
    render(<App />);
    await findTitle(FIRST.canonicalTitle);

    await user.keyboard("{Escape}");
    await waitFor(() => expect(window.location.pathname).toBe("/"));
    expect(screen.queryByRole("heading", { level: 2, name: FIRST.canonicalTitle })).toBeNull();
    expect(canonicalHref()).toBe("https://komikumo.com/");
  });

  test("a merged work opens under its new address without repeated requests", async () => {
    const merged = makeWork("wrk_new", "Merged Title");
    const api = mockApi({ [`/v1/works/${FIRST.workId}`]: () => Response.json(merged) });
    render(<App />);

    expect(await findTitle(merged.canonicalTitle)).toBeInTheDocument();
    await waitFor(() => expect(canonicalHref()).toBe("https://komikumo.com/work/wrk_new"));
    expect(api.workCalls(FIRST.workId)).toHaveLength(1);
  });

  test("signed-in readers see the title at once, then the copy with their own rating", async () => {
    setStoredToken("reader-token");
    embedWork(FIRST);
    let sendWork: (res: Response) => void = () => {};
    const api = mockApi({
      [`/v1/works/${FIRST.workId}`]: () =>
        new Promise<Response>((resolve) => {
          sendWork = resolve;
        }),
    });
    render(<App />);

    expect(await findTitle(FIRST.canonicalTitle)).toBeInTheDocument();
    await waitFor(() => expect(api.workCalls(FIRST.workId)).toHaveLength(1));
    sendWork(Response.json({ ...FIRST, userRating: 4, averageRating: 4, ratingCount: 731 }));
    expect(await screen.findByText("(731)")).toBeInTheDocument();
  });

  test("a rating saved during a slow page request stays on screen", async () => {
    setStoredToken("reader-token");
    embedWork(FIRST);
    let sendWork: (res: Response) => void = () => {};
    const api = mockApi({
      [`/v1/works/${FIRST.workId}`]: () =>
        new Promise<Response>((resolve) => {
          sendWork = resolve;
        }),
      [`/v1/works/${FIRST.workId}/rating`]: () =>
        Response.json({ ...FIRST, userRating: 5, averageRating: 5, ratingCount: 732 }),
    });
    render(<App />);

    await findTitle(FIRST.canonicalTitle);
    await waitFor(() => expect(api.workCalls(FIRST.workId)).toHaveLength(1));
    const form = document.querySelector("form.stack");
    if (!form) throw new Error("no rating form");
    fireEvent.submit(form);
    expect(await screen.findByText("(732)")).toBeInTheDocument();

    await act(async () => sendWork(Response.json({ ...FIRST, ratingCount: 731 })));
    expect(screen.getByText("(732)")).toBeInTheDocument();
  });

  test("a trending copy never replaces the title that is already open", async () => {
    embedWork({ ...FIRST, ratingCount: 731 });
    mockApi({
      "/v1/works": () => Response.json({ works: [] }),
      "/v1/works?sort=trending": () => Response.json({ works: [FIRST] }),
    });
    render(<App />);

    // The trending shelf is on screen, so its copy has arrived.
    await waitFor(() =>
      expect(screen.getAllByRole("link", { name: new RegExp(FIRST.canonicalTitle) })).toHaveLength(
        1,
      ),
    );
    expect(screen.getByText("(731)")).toBeInTheDocument();
  });

  test("signed-in readers keep the title when their request fails", async () => {
    setStoredToken("reader-token");
    embedWork(FIRST);
    const api = mockApi({
      [`/v1/works/${FIRST.workId}`]: () => new Response("", { status: 429 }),
    });
    render(<App />);

    expect(await findTitle(FIRST.canonicalTitle)).toBeInTheDocument();
    await waitFor(() => expect(api.workCalls(FIRST.workId)).toHaveLength(1));
    expect(api.workCalls(FIRST.workId)[0].headers.get("authorization")).toBe("Bearer reader-token");
    expect(await findTitle(FIRST.canonicalTitle)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("catalog cards are links that crawlers and new tabs can follow", async () => {
    window.history.replaceState({}, "", "/");
    mockApi({ "/v1/works": () => Response.json({ works: [FIRST] }) });
    render(<App />);

    const catalog = await screen.findByRole("main");
    const card = await within(catalog).findByRole("link", {
      name: new RegExp(FIRST.canonicalTitle),
    });
    expect(card).toHaveAttribute("href", `/work/${FIRST.workId}`);
  });
});
