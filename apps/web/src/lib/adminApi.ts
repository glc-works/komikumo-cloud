export type AdminChapterSort = "recent" | "most";

export interface AdminChapterRow {
  workId: string;
  title: string;
  chapterNumber: number;
  commentCount: number;
  hiddenCount: number;
  lastCommentAtMs: number;
}

export interface AdminOverview {
  visibleComments: number;
  hiddenComments: number;
  deletedComments: number;
  reportedComments: number;
  commenters: number;
  activeAccounts: number;
  commentedWorks: number;
  commentedChapters: number;
  chapters: AdminChapterRow[];
}

export interface AdminTelemetrySite {
  label: string;
  available: boolean;
  visitors: number;
  visits: number;
  pageviews: number;
  events: Array<{ name: string; count: number }>;
}

export interface AdminTelemetry {
  configured: boolean;
  days: number;
  sites: AdminTelemetrySite[];
}

export type AdminResult<T> =
  | { kind: "ok"; data: T }
  | { kind: "signed-out" }
  | { kind: "denied"; accountId: string };

export async function fetchAdmin<T>(
  apiBase: string,
  path: "overview" | "telemetry",
  params: Record<string, string>,
  token: string,
  signal?: AbortSignal,
): Promise<AdminResult<T>> {
  const query = new URLSearchParams(params).toString();
  const res = await fetch(`${apiBase}/v1/admin/${path}?${query}`, {
    signal,
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 401) return { kind: "signed-out" };
  if (res.status === 403) {
    const body = (await res.json()) as { accountId?: string };
    return { kind: "denied", accountId: body.accountId ?? "" };
  }
  if (!res.ok) throw new Error(`Admin API HTTP ${res.status}`);
  return { kind: "ok", data: (await res.json()) as T };
}
