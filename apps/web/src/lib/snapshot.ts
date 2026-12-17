export interface SyncLibraryEntry {
  title: string;
  author?: string;
  chaptersRead: number;
  totalChapters: number;
  isNsfw?: boolean;
  category?: string;
}

interface SyncOpLike {
  type?: string;
  opType?: string;
  mangaKey?: string;
  workId?: string;
  title?: string;
  author?: string;
  favorite?: boolean;
  read?: boolean;
  chapterUrl?: string;
  chapterNumber?: number;
  profileId?: string;
  isNsfw?: boolean;
}

function replaySyncOps(ops: SyncOpLike[]): SyncLibraryEntry[] {
  const works = new Map<
    string,
    {
      title: string;
      author?: string;
      deleted: boolean;
      favorite: boolean;
      isNsfw: boolean;
      readChapters: Set<string>;
      seenChapters: Set<string>;
    }
  >();

  for (const op of ops) {
    if (!op || typeof op !== "object") continue;
    const kind = String(op.type ?? op.opType ?? "").toUpperCase();
    const key = String(op.mangaKey ?? op.workId ?? op.title ?? "").trim();
    if (!key) continue;

    let rec = works.get(key);
    if (!rec) {
      rec = {
        title: String(op.title ?? key).trim(),
        author: typeof op.author === "string" && op.author.trim() ? op.author.trim() : undefined,
        deleted: false,
        favorite: true,
        isNsfw: Boolean(op.isNsfw || (op.profileId && op.profileId !== "default")),
        readChapters: new Set(),
        seenChapters: new Set(),
      };
      works.set(key, rec);
    }

    if (typeof op.title === "string" && op.title.trim()) rec.title = op.title.trim();
    if (typeof op.author === "string" && op.author.trim()) rec.author = op.author.trim();
    if (op.isNsfw || (op.profileId && op.profileId !== "default")) rec.isNsfw = true;

    if (kind === "MANGA_DELETE") {
      rec.deleted = true;
    } else if (kind === "MANGA_UPSERT") {
      rec.deleted = false;
      if (typeof op.favorite === "boolean") rec.favorite = op.favorite;
    } else if (kind === "MANGA_FAVORITE") {
      if (typeof op.favorite === "boolean") rec.favorite = op.favorite;
    } else if (kind === "CHAPTER_PROGRESS") {
      const chKey = String(op.chapterUrl ?? op.chapterNumber ?? "");
      if (chKey) {
        rec.seenChapters.add(chKey);
        if (op.read) rec.readChapters.add(chKey);
        else rec.readChapters.delete(chKey);
      }
    }
  }

  const out: SyncLibraryEntry[] = [];
  for (const rec of works.values()) {
    if (rec.deleted || !rec.title) continue;
    out.push({
      title: rec.title,
      author: rec.author,
      chaptersRead: rec.readChapters.size,
      totalChapters: Math.max(rec.seenChapters.size, rec.readChapters.size),
      isNsfw: rec.isNsfw,
    });
  }
  return out;
}

export function parseSnapshotEntries(raw: unknown): SyncLibraryEntry[] {
  if (Array.isArray(raw)) {
    const looksLikeOps = raw.some(
      (item) => item && typeof item === "object" && ("type" in item || "opType" in item),
    );
    if (looksLikeOps) {
      return replaySyncOps(raw as SyncOpLike[]);
    }
  }
  if (!raw || typeof raw !== "object") return [];
  const obj = raw as Record<string, unknown>;
  const list = Array.isArray(obj.mangas)
    ? obj.mangas
    : Array.isArray(obj.library)
      ? obj.library
      : Array.isArray(obj.entries)
        ? obj.entries
        : Array.isArray(obj.ops)
          ? null
          : [];
  if (list === null && Array.isArray(obj.ops)) {
    return replaySyncOps(obj.ops as SyncOpLike[]);
  }
  const out: SyncLibraryEntry[] = [];
  for (const item of list ?? []) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const title = String(rec.title ?? rec.canonicalTitle ?? "").trim();
    if (!title) continue;
    const chapters = Array.isArray(rec.chapters) ? rec.chapters : [];
    const readCount =
      typeof rec.chaptersRead === "number"
        ? rec.chaptersRead
        : chapters.filter((c) => Boolean((c as Record<string, unknown>)?.read)).length;
    out.push({
      title,
      author: typeof rec.author === "string" ? rec.author : undefined,
      chaptersRead: readCount,
      totalChapters: typeof rec.totalChapters === "number" ? rec.totalChapters : chapters.length,
      isNsfw: Boolean(rec.isNsfw || rec.nsfw || rec.profileType === "private_vault"),
      category: typeof rec.category === "string" ? rec.category : undefined,
    });
  }
  return out;
}

export function parseSnapshotText(text: string): SyncLibraryEntry[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith("[")) {
    return parseSnapshotEntries(JSON.parse(trimmed) as unknown);
  }
  // Support both single JSON object snapshots and Sync v1 JSONL (one JSON object per line).
  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 1) {
    const parsed = JSON.parse(lines[0]) as unknown;
    if (
      parsed &&
      typeof parsed === "object" &&
      ("type" in (parsed as Record<string, unknown>) ||
        "opType" in (parsed as Record<string, unknown>))
    ) {
      return replaySyncOps([parsed as SyncOpLike]);
    }
    return parseSnapshotEntries(parsed);
  }
  try {
    return parseSnapshotEntries(JSON.parse(trimmed) as unknown);
  } catch {
    const ops: SyncOpLike[] = [];
    for (const line of lines) {
      ops.push(JSON.parse(line) as SyncOpLike);
    }
    return replaySyncOps(ops);
  }
}

export async function parseSnapshotBytes(bytes: Uint8Array): Promise<SyncLibraryEntry[]> {
  if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) {
    if (typeof DecompressionStream === "undefined") {
      throw new Error("Browser does not support GZIP DecompressionStream");
    }
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream("gzip"));
    const decompressed = await new Response(stream).text();
    return parseSnapshotText(decompressed);
  }
  const text = new TextDecoder("utf-8").decode(bytes);
  return parseSnapshotText(text);
}
