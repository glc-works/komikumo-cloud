import type { WorkSummary } from "../components/CommunityDetail";

/** Element the edge worker writes into `/work/:id` pages; keep in sync with `worker/edge-worker.mjs`. */
const ROUTE_WORK_ELEMENT_ID = "komikumo-route-work";

function toWorkSummary(value: unknown): WorkSummary | null {
  if (!value || typeof value !== "object") return null;
  const work = value as Partial<WorkSummary>;
  if (typeof work.workId !== "string" || typeof work.canonicalTitle !== "string") return null;
  return {
    ...work,
    workId: work.workId,
    canonicalTitle: work.canonicalTitle,
    averageRating: work.averageRating ?? 0,
    ratingCount: work.ratingCount ?? 0,
    commentCount: work.commentCount ?? 0,
  };
}

/** The work the edge worker already looked up for this page, so a direct link needs no API call. */
export function readEmbeddedWork(): WorkSummary | null {
  const text = document.getElementById(ROUTE_WORK_ELEMENT_ID)?.textContent;
  if (!text) return null;
  try {
    return toWorkSummary(JSON.parse(text));
  } catch {
    return null;
  }
}

export function isSameWork(a: WorkSummary | null, b: WorkSummary): boolean {
  return a !== null && JSON.stringify(a) === JSON.stringify(b);
}

export async function fetchWork(
  apiBase: string,
  workId: string,
  init: RequestInit,
): Promise<WorkSummary | null> {
  const res = await fetch(`${apiBase}/v1/works/${encodeURIComponent(workId)}`, init);
  return res.ok ? toWorkSummary(await res.json()) : null;
}
