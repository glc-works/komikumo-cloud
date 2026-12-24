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

/** What an unreviewed submission would add. For a new title, `titles[0]` is its name. */
export interface CatalogProposalChanges {
  titles: string[];
  author?: string;
  synopsis?: string;
  status?: string;
  releaseYear?: number;
  coverUrl?: string;
  tags: string[];
  externalIds?: Record<string, string | number | null>;
  chapters: Array<{ chapterNumber: number; chapterTitle?: string }>;
}

export interface CatalogProposal {
  id: string;
  workId?: string;
  workTitle?: string;
  submitCount: number;
  createdAtMs: number;
  changes: CatalogProposalChanges;
}

export interface CatalogProposals {
  total: number;
  proposals: CatalogProposal[];
}

export type AdminResult<T> =
  | { kind: "ok"; data: T }
  | { kind: "signed-out" }
  | { kind: "denied"; accountId: string };

export async function fetchAdmin<T>(
  apiBase: string,
  path: "overview" | "telemetry" | "proposals",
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

export async function decideProposal(
  apiBase: string,
  id: string,
  decision: "approve" | "reject",
  token: string,
): Promise<"done" | "conflict"> {
  const res = await fetch(`${apiBase}/v1/admin/proposals/${encodeURIComponent(id)}/${decision}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });
  // 404 means it was already decided, for example in another tab.
  if (res.ok || res.status === 404) return "done";
  if (res.status === 409) return "conflict";
  throw new Error(`Admin API HTTP ${res.status}`);
}
