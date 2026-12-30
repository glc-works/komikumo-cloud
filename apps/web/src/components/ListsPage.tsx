import { useEffect, useState } from "react";
import type { WorkSummary } from "./CommunityDetail";
import { WorkCover } from "./WorkCover";
import { WorkLink } from "./WorkLink";
import type { Lang } from "../lib/i18n";

export type ListVisibility = "private" | "unlisted" | "public";

export interface UserListSummary {
  listId: string;
  slug: string;
  ownerHandle: string;
  title: string;
  description: string;
  visibility: ListVisibility | string;
  isNsfw: boolean;
  sourceCategoryKey?: string | null;
  itemCount: number;
  followerCount: number;
  previewCovers: string[];
  isOwner: boolean;
  isFollowing: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface UserListItemRecord {
  work: WorkSummary;
  position: number;
  note: string;
  addedAtMs: number;
}

export interface UserListDetailResponse {
  list: UserListSummary;
  items: UserListItemRecord[];
}

export interface MyListsResponse {
  owned: UserListSummary[];
  following: UserListSummary[];
}

export function ListMosaicCover({
  covers,
  title,
  apiBase,
  blurred = false,
  size = "card",
}: {
  covers: string[];
  title: string;
  apiBase: string;
  blurred?: boolean;
  size?: "card" | "hero";
}) {
  const valid = covers.filter(Boolean).slice(0, 4);
  const cls = `list-mosaic list-mosaic-${size}${blurred ? " is-blurred" : ""}`;
  if (valid.length === 0) {
    return (
      <div className={`${cls} list-mosaic-empty`} aria-hidden="true">
        <span>{title.slice(0, 2).toUpperCase() || "MS"}</span>
      </div>
    );
  }
  if (valid.length === 1) {
    return (
      <div className={`${cls} list-mosaic-single`}>
        <WorkCover
          className="list-mosaic-img"
          title={title}
          coverUrl={valid[0]}
          apiBase={apiBase}
        />
      </div>
    );
  }
  return (
    <div className={cls}>
      {valid.map((url, idx) => (
        <div key={`${url}-${idx}`} className="list-mosaic-tile">
          <WorkCover className="list-mosaic-img" title={title} coverUrl={url} apiBase={apiBase} />
        </div>
      ))}
    </div>
  );
}

export function visibilityLabel(visibility: string, lang: Lang): string {
  const isId = lang === "id";
  if (visibility === "public") return isId ? "Publik" : "Public";
  if (visibility === "unlisted") return isId ? "Link Saja" : "Unlisted";
  return isId ? "Privat" : "Private";
}

interface ListsPageProps {
  lang: Lang;
  apiBase: string;
  webReaderUrl: string;
  token: string;
  canSignIn: boolean;
  listSlug: string | null;
  onSelectListSlug: (slug: string | null) => void;
  onSelectWork: (work: WorkSummary) => void;
  onSignIn: () => void;
  onLoadedList?: (list: UserListSummary | null) => void;
  onClonedToLibrary?: () => void;
}

export function ListsPage({
  lang,
  apiBase,
  webReaderUrl,
  token,
  canSignIn,
  listSlug,
  onSelectListSlug,
  onSelectWork,
  onSignIn,
  onLoadedList,
  onClonedToLibrary,
}: ListsPageProps) {
  const isId = lang === "id";
  const [tab, setTab] = useState<"explore" | "mine">("explore");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<"popular" | "recent">("popular");
  const [includeNsfw, setIncludeNsfw] = useState(false);

  const [publicLists, setPublicLists] = useState<UserListSummary[]>([]);
  const [publicTotal, setPublicTotal] = useState(0);
  const [myLists, setMyLists] = useState<MyListsResponse>({ owned: [], following: [] });
  const [loadingList, setLoadingList] = useState(false);

  const [detail, setDetail] = useState<UserListDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [nsfwConfirmed, setNsfwConfirmed] = useState(false);

  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  const [showCreate, setShowCreate] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newVisibility, setNewVisibility] = useState<ListVisibility>("private");
  const [newNsfw, setNewNsfw] = useState(false);

  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [editVisibility, setEditVisibility] = useState<ListVisibility>("private");
  const [editNsfw, setEditNsfw] = useState(false);

  // Load detail when listSlug is active
  useEffect(() => {
    if (!listSlug) {
      setDetail(null);
      setDetailError(null);
      setEditing(false);
      onLoadedList?.(null);
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    setDetailError(null);
    setNsfwConfirmed(false);
    setActionMsg(null);
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    fetch(`${apiBase}/v1/lists/${encodeURIComponent(listSlug)}`, { headers })
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(
            res.status === 404
              ? isId
                ? "List tidak ditemukan atau bersifat privat."
                : "List not found or is private."
              : `HTTP ${res.status}`,
          );
        }
        return (await res.json()) as UserListDetailResponse;
      })
      .then((data) => {
        if (cancelled) return;
        setDetail(data);
        setEditTitle(data.list.title);
        setEditDesc(data.list.description);
        setEditVisibility((data.list.visibility as ListVisibility) || "private");
        setEditNsfw(Boolean(data.list.isNsfw));
        onLoadedList?.(data.list);
      })
      .catch((err) => {
        if (cancelled) return;
        setDetail(null);
        setDetailError(err instanceof Error ? err.message : String(err));
        onLoadedList?.(null);
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [listSlug, apiBase, token, isId, onLoadedList]);

  // Load public explorer lists
  useEffect(() => {
    if (listSlug) return;
    let cancelled = false;
    setLoadingList(true);
    const params = new URLSearchParams();
    if (search.trim()) params.set("q", search.trim());
    params.set("sort", sort);
    if (includeNsfw) params.set("includeNsfw", "true");
    params.set("limit", "36");
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    fetch(`${apiBase}/v1/lists?${params.toString()}`, { headers })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((data: { lists?: UserListSummary[]; total?: number }) => {
        if (cancelled) return;
        setPublicLists(Array.isArray(data.lists) ? data.lists : []);
        setPublicTotal(typeof data.total === "number" ? data.total : 0);
      })
      .catch(() => {
        if (!cancelled) {
          setPublicLists([]);
          setPublicTotal(0);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingList(false);
      });
    return () => {
      cancelled = true;
    };
  }, [listSlug, search, sort, includeNsfw, apiBase, token]);

  // Load viewer's own + followed lists when authenticated
  useEffect(() => {
    if (!token || listSlug) return;
    let cancelled = false;
    fetch(`${apiBase}/v1/me/lists`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((data: MyListsResponse) => {
        if (cancelled) return;
        setMyLists({
          owned: Array.isArray(data.owned) ? data.owned : [],
          following: Array.isArray(data.following) ? data.following : [],
        });
      })
      .catch(() => {
        if (!cancelled) setMyLists({ owned: [], following: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [token, listSlug, apiBase]);

  function copyShareLink(slug: string) {
    const url = `${window.location.origin}/l/${encodeURIComponent(slug)}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedSlug(slug);
    window.setTimeout(() => setCopiedSlug((cur) => (cur === slug ? null : cur)), 2000);
  }

  async function handleCreateList(e: React.FormEvent) {
    e.preventDefault();
    if (!token || !newTitle.trim()) return;
    setBusyAction(true);
    setActionMsg(null);
    try {
      const res = await fetch(`${apiBase}/v1/me/lists`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          title: newTitle.trim(),
          description: newDesc.trim(),
          visibility: newVisibility,
          isNsfw: newNsfw,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const created = (await res.json()) as UserListSummary;
      setMyLists((prev) => ({ ...prev, owned: [created, ...prev.owned] }));
      setNewTitle("");
      setNewDesc("");
      setNewVisibility("private");
      setNewNsfw(false);
      setShowCreate(false);
      onSelectListSlug(created.slug);
    } catch {
      setActionMsg(isId ? "Gagal membuat list baru." : "Failed to create list.");
    } finally {
      setBusyAction(false);
    }
  }

  async function handleToggleFollow() {
    if (!detail) return;
    if (!token) {
      onSignIn();
      return;
    }
    setBusyAction(true);
    try {
      const res = await fetch(
        `${apiBase}/v1/lists/${encodeURIComponent(detail.list.slug)}/follow`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { following: boolean; followerCount: number };
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              list: {
                ...prev.list,
                isFollowing: data.following,
                followerCount: data.followerCount,
              },
            }
          : prev,
      );
      setActionMsg(
        data.following
          ? isId
            ? "Berhasil mengikuti list ini."
            : "Now following this list."
          : isId
            ? "Berhenti mengikuti list ini."
            : "Unfollowed this list.",
      );
    } catch {
      setActionMsg(isId ? "Gagal mengubah status ikuti." : "Failed to update follow status.");
    } finally {
      setBusyAction(false);
    }
  }

  async function handleClone() {
    if (!detail) return;
    if (!token) {
      onSignIn();
      return;
    }
    setBusyAction(true);
    try {
      const res = await fetch(`${apiBase}/v1/lists/${encodeURIComponent(detail.list.slug)}/clone`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ addToLibrary: true }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { list: UserListSummary; addedToLibrary: number };
      onClonedToLibrary?.();
      setActionMsg(
        isId
          ? `Disimpan ke Pustakaku (${data.addedToLibrary} judul baru ditambahkan tanpa perlu pasang source).`
          : `Saved to My Library (${data.addedToLibrary} new titles added — no source install required).`,
      );
    } catch {
      setActionMsg(isId ? "Gagal menyalin list." : "Failed to save list.");
    } finally {
      setBusyAction(false);
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!detail || !token) return;
    setBusyAction(true);
    try {
      const res = await fetch(`${apiBase}/v1/me/lists/${encodeURIComponent(detail.list.listId)}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          title: editTitle.trim() || detail.list.title,
          description: editDesc.trim(),
          visibility: editVisibility,
          isNsfw: editNsfw,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const updated = (await res.json()) as UserListSummary;
      setDetail((prev) => (prev ? { ...prev, list: updated } : prev));
      onLoadedList?.(updated);
      setEditing(false);
      setActionMsg(isId ? "Pengaturan list diperbarui." : "List settings updated.");
    } catch {
      setActionMsg(isId ? "Gagal menyimpan perubahan." : "Failed to save changes.");
    } finally {
      setBusyAction(false);
    }
  }

  async function handleDeleteList() {
    if (!detail || !token) return;
    const confirmed = window.confirm(
      isId
        ? `Hapus list "${detail.list.title}" secara permanen?`
        : `Permanently delete "${detail.list.title}"?`,
    );
    if (!confirmed) return;
    setBusyAction(true);
    try {
      const res = await fetch(`${apiBase}/v1/me/lists/${encodeURIComponent(detail.list.listId)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      onSelectListSlug(null);
    } catch {
      setActionMsg(isId ? "Gagal menghapus list." : "Failed to delete list.");
    } finally {
      setBusyAction(false);
    }
  }

  // Detail view (/l/:slug)
  if (listSlug) {
    if (detailLoading) {
      return (
        <section className="lists-page">
          <div className="empty-state">
            {isId ? "Memuat list bacaan…" : "Loading reading list…"}
          </div>
        </section>
      );
    }

    if (detailError || !detail) {
      return (
        <section className="lists-page">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => onSelectListSlug(null)}
          >
            ← {isId ? "Semua List" : "All Lists"}
          </button>
          <div className="empty-state" style={{ marginTop: "1rem" }}>
            <p>{detailError || (isId ? "List tidak ditemukan." : "List not found.")}</p>
            {!token && canSignIn && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                style={{ marginTop: "0.75rem" }}
                onClick={onSignIn}
              >
                {isId
                  ? "Masuk GL ID (jika list privat milikmu)"
                  : "Sign in with GL ID (if private)"}
              </button>
            )}
          </div>
        </section>
      );
    }

    const { list, items } = detail;
    const shareUrl = `${window.location.origin}/l/${encodeURIComponent(list.slug)}`;
    const openInWebReaderUrl = `${webReaderUrl.replace(/\/$/, "")}/?importList=${encodeURIComponent(list.slug)}`;

    if (list.isNsfw && !nsfwConfirmed) {
      return (
        <section className="lists-page">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => onSelectListSlug(null)}
          >
            ← {isId ? "Kembali ke List" : "Back to Lists"}
          </button>
          <div className="nsfw-gate-card">
            <span className="pill-badge pill-danger">18+ NSFW</span>
            <h2>{list.title}</h2>
            <p>
              {isId
                ? `List ini ditandai sebagai konten dewasa (18+) oleh @${list.ownerHandle}. Pastikan kamu sudah cukup umur sebelum membuka daftar dan sampulnya.`
                : `This list is marked as mature (18+) by @${list.ownerHandle}. Please confirm you are of legal age before viewing its titles and covers.`}
            </p>
            <div className="nsfw-gate-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setNsfwConfirmed(true)}
              >
                {isId ? "Lanjutkan (Saya 18+)" : "Continue (I am 18+)"}
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => onSelectListSlug(null)}
              >
                {isId ? "Kembali" : "Go Back"}
              </button>
            </div>
          </div>
        </section>
      );
    }

    return (
      <section className="lists-page">
        <div className="lists-breadcrumb">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => onSelectListSlug(null)}
          >
            ← {isId ? "Semua List" : "All Lists"}
          </button>
        </div>

        <header className="list-detail-hero">
          <ListMosaicCover
            covers={list.previewCovers}
            title={list.title}
            apiBase={apiBase}
            size="hero"
          />
          <div className="list-detail-meta">
            <div className="list-badges-row">
              <span className={`pill-badge pill-vis-${list.visibility}`}>
                {visibilityLabel(list.visibility, lang)}
              </span>
              {list.isNsfw && <span className="pill-badge pill-danger">18+ NSFW</span>}
              {list.sourceCategoryKey && (
                <span className="pill-badge">
                  {isId ? "Sinkron Kategori GLC" : "Synced GLC Category"}
                </span>
              )}
            </div>
            <h1>{list.title}</h1>
            {list.description && <p className="list-detail-desc">{list.description}</p>}
            <p className="list-detail-stats">
              <strong>@{list.ownerHandle}</strong> · {list.itemCount} {isId ? "judul" : "titles"} ·{" "}
              {list.followerCount} {isId ? "pengikut" : "followers"}
            </p>

            <div className="list-detail-actions">
              <a
                className="btn btn-primary"
                href={openInWebReaderUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                {isId ? "Buka di Komikumo Reader ↗" : "Open in Komikumo Reader ↗"}
              </a>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={busyAction}
                onClick={() => void handleClone()}
              >
                {isId ? "+ Simpan ke Pustakaku" : "+ Save to My Library"}
              </button>
              {!list.isOwner && (
                <button
                  type="button"
                  className={list.isFollowing ? "btn btn-secondary" : "btn btn-ghost"}
                  disabled={busyAction}
                  onClick={() => void handleToggleFollow()}
                >
                  {list.isFollowing
                    ? isId
                      ? `✓ Mengikuti (${list.followerCount})`
                      : `✓ Following (${list.followerCount})`
                    : isId
                      ? `+ Ikuti List (${list.followerCount})`
                      : `+ Follow List (${list.followerCount})`}
                </button>
              )}
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => copyShareLink(list.slug)}
              >
                {copiedSlug === list.slug
                  ? isId
                    ? "✓ Link Disalin"
                    : "✓ Link Copied"
                  : isId
                    ? "Salin Link Share"
                    : "Copy Share Link"}
              </button>
              {list.isOwner && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setEditing((v) => !v)}
                >
                  {editing
                    ? isId
                      ? "Tutup Edit"
                      : "Close Edit"
                    : isId
                      ? "Atur Privasi & Edit"
                      : "Privacy & Edit"}
                </button>
              )}
            </div>

            <p className="list-zero-source-note">
              {isId
                ? "Semua judul & sampul dimuat langsung dari Katalog Komikumo tanpa perlu memasang source. Klik Ikuti List agar aplikasi Komikumo otomatis menambah judul baru setiap pembuat memperbarui list ini."
                : "Every title and cover loads straight from the Komikumo Catalog with zero source setup. Follow this list so Komikumo automatically pulls new titles whenever the curator updates it."}
            </p>
            {actionMsg && <p className="list-action-toast">{actionMsg}</p>}
          </div>
        </header>

        {editing && list.isOwner && (
          <form className="list-edit-panel" onSubmit={(e) => void handleSaveEdit(e)}>
            <h3>{isId ? "Pengaturan & Visibilitas List" : "List Settings & Visibility"}</h3>
            <div className="list-form-grid">
              <label>
                <span>{isId ? "Judul List" : "List Title"}</span>
                <input
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  maxLength={120}
                  required
                />
              </label>
              <label>
                <span>{isId ? "Visibilitas" : "Visibility"}</span>
                <select
                  value={editVisibility}
                  onChange={(e) => setEditVisibility(e.target.value as ListVisibility)}
                >
                  <option value="private">
                    {isId ? "Privat — hanya saya" : "Private — only me"}
                  </option>
                  <option value="unlisted">
                    {isId
                      ? "Link Saja (Unlisted) — siapa pun yang punya link"
                      : "Unlisted — anyone with the link"}
                  </option>
                  <option value="public">
                    {isId
                      ? "Publik — tampil di halaman Jelajah List"
                      : "Public — discoverable on Community Lists"}
                  </option>
                </select>
              </label>
            </div>
            <label className="list-form-full">
              <span>{isId ? "Deskripsi singkat" : "Short description"}</span>
              <textarea
                rows={2}
                value={editDesc}
                onChange={(e) => setEditDesc(e.target.value)}
                maxLength={600}
                placeholder={
                  isId
                    ? "Mis. Manhwa action terbaik tanpa filler…"
                    : "e.g. Best fast-paced action manhwa…"
                }
              />
            </label>
            <label className="list-checkbox-row">
              <input
                type="checkbox"
                checked={editNsfw}
                onChange={(e) => setEditNsfw(e.target.checked)}
              />
              <span>
                {isId
                  ? "Tandai sebagai konten dewasa (18+ / NSFW) — disembunyikan dari jelajah default & muncul konfirmasi usia"
                  : "Mark as mature (18+ / NSFW) — hidden from default explore & shows age gate"}
              </span>
            </label>
            {editVisibility !== "private" && (
              <div className="list-share-preview">
                <code>{shareUrl}</code>
              </div>
            )}
            <div className="list-form-actions">
              <button type="submit" className="btn btn-primary btn-sm" disabled={busyAction}>
                {isId ? "Simpan Pengaturan" : "Save Settings"}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => void handleDeleteList()}
              >
                {isId ? "Hapus List" : "Delete List"}
              </button>
            </div>
          </form>
        )}

        <div className="list-items-section">
          {items.length === 0 ? (
            <div className="empty-state">
              {isId ? "Belum ada judul di dalam list ini." : "No titles in this list yet."}
            </div>
          ) : (
            <ol className="list-items-track">
              {items.map((item, idx) => (
                <li key={item.work.workId} className="list-item-row">
                  <span className="list-item-rank">{String(idx + 1).padStart(2, "0")}</span>
                  <WorkLink
                    workId={item.work.workId}
                    className="list-item-cover-btn"
                    tabIndex={-1}
                    aria-hidden="true"
                    onOpen={() => onSelectWork(item.work)}
                  >
                    <WorkCover
                      className="list-item-cover-img"
                      title={item.work.canonicalTitle}
                      coverUrl={item.work.coverUrl}
                      apiBase={apiBase}
                    />
                  </WorkLink>
                  <div className="list-item-body">
                    <WorkLink
                      workId={item.work.workId}
                      className="list-item-title-btn"
                      onOpen={() => onSelectWork(item.work)}
                    >
                      {item.work.canonicalTitle}
                    </WorkLink>
                    <div className="list-item-sub">
                      {item.work.author && <span>{item.work.author}</span>}
                      {item.work.averageRating > 0 && (
                        <span>★ {item.work.averageRating.toFixed(1)}</span>
                      )}
                      {item.work.status && <span>{item.work.status}</span>}
                    </div>
                    {item.note && <p className="list-item-note">“{item.note}”</p>}
                    {(item.work.tags?.length ?? 0) > 0 && (
                      <div className="list-item-tags">
                        {(item.work.tags ?? []).slice(0, 4).map((tag) => (
                          <span key={tag} className="tag-chip-mini">
                            {tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>
      </section>
    );
  }

  // Explorer view (/lists)
  const visibleMyLists = [...myLists.owned, ...myLists.following];

  return (
    <section className="lists-page">
      <header className="lists-hero-bar">
        <div>
          <h1>{isId ? "List & Kategori Komunitas" : "Community Lists & Shared Categories"}</h1>
          <p className="lists-subtitle">
            {isId
              ? "Bagikan kategori bacaanmu layaknya playlist Spotify — publik, link-saja, atau privat. Teman bisa langsung membuka dan menyimpan daftarnya tanpa perlu memasang source."
              : "Share reading categories like Spotify playlists — public, unlisted, or private. Friends can preview and save every title immediately with zero source setup."}
          </p>
        </div>
        <div className="lists-hero-actions">
          {token ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setShowCreate((v) => !v)}
            >
              {showCreate
                ? isId
                  ? "Tutup Form"
                  : "Close Form"
                : isId
                  ? "+ Buat List Baru"
                  : "+ Create List"}
            </button>
          ) : (
            canSignIn && (
              <button type="button" className="btn btn-primary" onClick={onSignIn}>
                {isId ? "Masuk GL ID untuk Berbagi List" : "Sign in with GL ID to Share Lists"}
              </button>
            )
          )}
        </div>
      </header>

      {showCreate && token && (
        <form className="list-edit-panel" onSubmit={(e) => void handleCreateList(e)}>
          <h3>{isId ? "Buat List Bacaan Baru" : "Create New Reading List"}</h3>
          <div className="list-form-grid">
            <label>
              <span>{isId ? "Judul List" : "List Title"}</span>
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder={
                  isId ? "Mis. Manhwa Regression Terbaik" : "e.g. Best Regression Manhwa"
                }
                maxLength={120}
                required
              />
            </label>
            <label>
              <span>{isId ? "Visibilitas" : "Visibility"}</span>
              <select
                value={newVisibility}
                onChange={(e) => setNewVisibility(e.target.value as ListVisibility)}
              >
                <option value="private">{isId ? "Privat" : "Private"}</option>
                <option value="unlisted">{isId ? "Link Saja (Unlisted)" : "Unlisted"}</option>
                <option value="public">{isId ? "Publik" : "Public"}</option>
              </select>
            </label>
          </div>
          <label className="list-form-full">
            <span>{isId ? "Deskripsi (opsional)" : "Description (optional)"}</span>
            <textarea
              rows={2}
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              maxLength={600}
            />
          </label>
          <label className="list-checkbox-row">
            <input
              type="checkbox"
              checked={newNsfw}
              onChange={(e) => setNewNsfw(e.target.checked)}
            />
            <span>{isId ? "Konten dewasa (18+ / NSFW)" : "Mature content (18+ / NSFW)"}</span>
          </label>
          <div className="list-form-actions">
            <button type="submit" className="btn btn-primary btn-sm" disabled={busyAction}>
              {isId ? "Buat List" : "Create List"}
            </button>
          </div>
        </form>
      )}

      <div className="lists-toolbar">
        <div className="lists-tabs">
          <button
            type="button"
            className={tab === "explore" ? "tab-pill active" : "tab-pill"}
            onClick={() => setTab("explore")}
          >
            {isId ? `Jelajah Publik (${publicTotal})` : `Public Explore (${publicTotal})`}
          </button>
          {token && (
            <button
              type="button"
              className={tab === "mine" ? "tab-pill active" : "tab-pill"}
              onClick={() => setTab("mine")}
            >
              {isId
                ? `List & Kategori Saya (${visibleMyLists.length})`
                : `My Lists & Categories (${visibleMyLists.length})`}
            </button>
          )}
        </div>

        {tab === "explore" && (
          <div className="lists-filters">
            <input
              type="search"
              className="lists-search-input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={isId ? "Cari list atau @kurator…" : "Search lists or @curator…"}
            />
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as "popular" | "recent")}
              aria-label={isId ? "Urutkan list" : "Sort lists"}
            >
              <option value="popular">{isId ? "Terpopuler" : "Most Popular"}</option>
              <option value="recent">{isId ? "Baru Diperbarui" : "Recently Updated"}</option>
            </select>
            <label className="lists-nsfw-toggle">
              <input
                type="checkbox"
                checked={includeNsfw}
                onChange={(e) => setIncludeNsfw(e.target.checked)}
              />
              <span>{isId ? "Tampilkan 18+" : "Show 18+"}</span>
            </label>
          </div>
        )}
      </div>

      {tab === "explore" ? (
        loadingList ? (
          <div className="empty-state">{isId ? "Memuat list komunitas…" : "Loading lists…"}</div>
        ) : publicLists.length === 0 ? (
          <div className="empty-state">
            <p>
              {isId
                ? "Belum ada list publik yang cocok. Login GL ID dan ubah salah satu kategorimu ke Publik untuk jadi yang pertama!"
                : "No public lists match yet. Sign in with GL ID and flip one of your categories to Public to be the first!"}
            </p>
          </div>
        ) : (
          <div className="lists-grid">
            {publicLists.map((list) => (
              <article key={list.listId} className="list-card">
                <button
                  type="button"
                  className="list-card-cover-wrap"
                  onClick={() => onSelectListSlug(list.slug)}
                >
                  <ListMosaicCover
                    covers={list.previewCovers}
                    title={list.title}
                    apiBase={apiBase}
                    blurred={list.isNsfw}
                  />
                  {list.isNsfw && <span className="list-card-nsfw-pill">18+</span>}
                </button>
                <div className="list-card-body">
                  <button
                    type="button"
                    className="list-card-title"
                    onClick={() => onSelectListSlug(list.slug)}
                  >
                    {list.title}
                  </button>
                  {list.description && <p className="list-card-desc">{list.description}</p>}
                  <div className="list-card-foot">
                    <span>
                      @{list.ownerHandle} · {list.itemCount} {isId ? "judul" : "titles"} ·{" "}
                      {list.followerCount} {isId ? "pengikut" : "followers"}
                    </span>
                    <button
                      type="button"
                      className="btn-link-inline"
                      onClick={() => copyShareLink(list.slug)}
                    >
                      {copiedSlug === list.slug
                        ? isId
                          ? "✓ Disalin"
                          : "✓ Copied"
                        : isId
                          ? "Bagikan"
                          : "Share"}
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )
      ) : visibleMyLists.length === 0 ? (
        <div className="empty-state">
          <p>
            {isId
              ? "Belum ada list atau kategori tersinkron. Sinkronkan dari aplikasi Komikumo dengan Akun GL atau buat list baru di atas."
              : "No synced categories or lists yet. Sync from Komikumo with your GL Account or create a new list above."}
          </p>
        </div>
      ) : (
        <div className="lists-grid">
          {visibleMyLists.map((list) => (
            <article key={list.listId} className="list-card">
              <button
                type="button"
                className="list-card-cover-wrap"
                onClick={() => onSelectListSlug(list.slug)}
              >
                <ListMosaicCover
                  covers={list.previewCovers}
                  title={list.title}
                  apiBase={apiBase}
                  blurred={list.isNsfw}
                />
                <span className={`list-card-vis-pill pill-vis-${list.visibility}`}>
                  {visibilityLabel(list.visibility, lang)}
                </span>
                {list.isNsfw && <span className="list-card-nsfw-pill">18+</span>}
              </button>
              <div className="list-card-body">
                <button
                  type="button"
                  className="list-card-title"
                  onClick={() => onSelectListSlug(list.slug)}
                >
                  {list.title}
                </button>
                {list.description && <p className="list-card-desc">{list.description}</p>}
                <div className="list-card-foot">
                  <span>
                    {list.isOwner
                      ? isId
                        ? "Milikku"
                        : "Owned"
                      : `${isId ? "Diikuti" : "Following"} · @${list.ownerHandle}`}{" "}
                    · {list.itemCount} {isId ? "judul" : "titles"} · {list.followerCount}{" "}
                    {isId ? "pengikut" : "followers"}
                  </span>
                  <button
                    type="button"
                    className="btn-link-inline"
                    onClick={() => copyShareLink(list.slug)}
                  >
                    {copiedSlug === list.slug
                      ? isId
                        ? "✓ Disalin"
                        : "✓ Copied"
                      : isId
                        ? "Salin Link"
                        : "Copy Link"}
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
