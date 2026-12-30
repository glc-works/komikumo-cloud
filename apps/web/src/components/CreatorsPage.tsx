import { useEffect, useMemo, useState } from "react";
import type { Lang } from "../lib/i18n";
import {
  isSupportedImageFile,
  prepareImageForUpload,
  resolveCreatorMediaUrl,
  sortFilesNaturally,
} from "../lib/creatorUpload";
import { WEB_READER_URL } from "../lib/releases";
import { UiSelect } from "./UiSelect";

export interface CreatorSeriesSummary {
  seriesId: string;
  slug: string;
  workId: string;
  authorHandle: string;
  title: string;
  synopsis: string;
  lang: string;
  status: string;
  tags: string[];
  coverUrl: string | null;
  supportUrl?: string | null;
  isNsfw: boolean;
  visibility: string;
  chapterCount: number;
  readCount: number;
  followerCount?: number;
  viewerFollowing?: boolean;
  isOwner: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

function supportPlatformLabel(url: string, isId: boolean): string {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "").toLowerCase();
    if (host.includes("trakteer")) return isId ? "Dukung via Trakteer ↗" : "Support on Trakteer ↗";
    if (host.includes("saweria")) return isId ? "Dukung via Saweria ↗" : "Support on Saweria ↗";
    if (host.includes("karyakarsa"))
      return isId ? "Dukung via KaryaKarsa ↗" : "Support on KaryaKarsa ↗";
    if (host.includes("ko-fi")) return isId ? "Dukung via Ko-fi ↗" : "Support on Ko-fi ↗";
    if (host.includes("patreon")) return isId ? "Dukung via Patreon ↗" : "Support on Patreon ↗";
    if (host.includes("buymeacoffee")) return isId ? "Buy Me a Coffee ↗" : "Buy Me a Coffee ↗";
    return isId ? `Dukung Kreator (${host}) ↗` : `Support Creator (${host}) ↗`;
  } catch {
    return isId ? "Dukung Kreator ↗" : "Support Creator ↗";
  }
}

export interface CreatorChapterSummary {
  chapterId: string;
  seriesId: string;
  chapterNumber: number;
  title: string;
  pageCount: number;
  visibility: string;
  createdAtMs: number;
}

interface CreatorSeriesDetail {
  series: CreatorSeriesSummary;
  chapters: CreatorChapterSummary[];
}

interface Props {
  lang: Lang;
  apiBase: string;
  token: string;
  creatorSlug: string | null;
  onSelectSlug: (slug: string | null) => void;
  onSignIn: () => void;
}

export function CreatorsPage({ lang, apiBase, token, creatorSlug, onSelectSlug, onSignIn }: Props) {
  const isId = lang === "id";
  const [subTab, setSubTab] = useState<"browse" | "studio">("browse");

  const [seriesList, setSeriesList] = useState<CreatorSeriesSummary[]>([]);
  const [mySeries, setMySeries] = useState<CreatorSeriesSummary[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [searchQ, setSearchQ] = useState("");
  const [filterLang, setFilterLang] = useState("all");
  const [sortBy, setSortBy] = useState<"latest" | "popular">("latest");
  const [showNsfw, setShowNsfw] = useState(false);
  const [followingOnly, setFollowingOnly] = useState(false);

  const [detail, setDetail] = useState<CreatorSeriesDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [togglingFollow, setTogglingFollow] = useState(false);
  const [activeChapter, setActiveChapter] = useState<CreatorChapterSummary | null>(null);
  const [readerPages, setReaderPages] = useState<string[]>([]);
  const [loadingPages, setLoadingPages] = useState(false);

  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedShare, setCopiedShare] = useState(false);

  // Create Series form state
  const [newTitle, setNewTitle] = useState("");
  const [newSynopsis, setNewSynopsis] = useState("");
  const [newLang, setNewLang] = useState("id");
  const [newStatus, setNewStatus] = useState<"ongoing" | "completed" | "hiatus">("ongoing");
  const [newTags, setNewTags] = useState("action, fantasy");
  const [newSupportUrl, setNewSupportUrl] = useState("");
  const [newIsNsfw, setNewIsNsfw] = useState(false);
  const [newVisibility, setNewVisibility] = useState<"published" | "draft">("published");
  const [newAttested, setNewAttested] = useState(false);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [submittingSeries, setSubmittingSeries] = useState(false);

  // Upload Chapter form state
  const [chapterSeriesId, setChapterSeriesId] = useState("");
  const [chapterNum, setChapterNum] = useState("1");
  const [chapterTitle, setChapterTitle] = useState("");
  const [chapterFiles, setChapterFiles] = useState<File[]>([]);
  const [chapterAttested, setChapterAttested] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<string | null>(null);
  const [submittingChapter, setSubmittingChapter] = useState(false);

  const authHeaders = useMemo<Record<string, string>>(() => {
    const h: Record<string, string> = {};
    if (token) h.Authorization = `Bearer ${token}`;
    return h;
  }, [token]);

  async function fetchPublicSeries() {
    setLoadingList(true);
    setErrorMsg(null);
    try {
      const params = new URLSearchParams();
      if (searchQ.trim()) params.set("q", searchQ.trim());
      if (filterLang !== "all") params.set("lang", filterLang);
      if (showNsfw) params.set("nsfw", "true");
      if (followingOnly && token) params.set("following", "true");
      params.set("sort", sortBy);
      const res = await fetch(`${apiBase}/v1/creators/series?${params.toString()}`, {
        headers: authHeaders,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { series: CreatorSeriesSummary[] };
      setSeriesList(Array.isArray(data.series) ? data.series : []);
    } catch (err) {
      setErrorMsg(
        isId
          ? `Belum bisa memuat katalog kreator (${err instanceof Error ? err.message : "offline"}). Pastikan server Komikumo API sudah aktif.`
          : `Could not load creator catalog (${err instanceof Error ? err.message : "offline"}).`,
      );
    } finally {
      setLoadingList(false);
    }
  }

  async function fetchMySeries() {
    if (!token) {
      setMySeries([]);
      setFollowingOnly(false);
      return;
    }
    try {
      const res = await fetch(`${apiBase}/v1/creators/series?mine=true`, {
        headers: authHeaders,
      });
      if (!res.ok) return;
      const data = (await res.json()) as { series: CreatorSeriesSummary[] };
      const list = Array.isArray(data.series) ? data.series : [];
      setMySeries(list);
      if (list.length > 0 && !list.some((s) => s.seriesId === chapterSeriesId)) {
        setChapterSeriesId(list[0].seriesId);
      }
    } catch {
      // ignore
    }
  }

  async function fetchSeriesDetail(slugOrId: string) {
    setLoadingDetail(true);
    setErrorMsg(null);
    setActiveChapter(null);
    setReaderPages([]);
    try {
      const res = await fetch(`${apiBase}/v1/creators/series/${encodeURIComponent(slugOrId)}`, {
        headers: authHeaders,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as CreatorSeriesDetail;
      setDetail(data);
    } catch (err) {
      setDetail(null);
      setErrorMsg(
        isId
          ? `Seri tidak ditemukan atau tidak tersedia (${err instanceof Error ? err.message : "error"}).`
          : `Series not found or unavailable (${err instanceof Error ? err.message : "error"}).`,
      );
    } finally {
      setLoadingDetail(false);
    }
  }

  useEffect(() => {
    void fetchPublicSeries();
  }, [searchQ, filterLang, sortBy, showNsfw, followingOnly, token]);

  useEffect(() => {
    void fetchMySeries();
  }, [token]);

  useEffect(() => {
    if (creatorSlug) {
      void fetchSeriesDetail(creatorSlug);
    } else {
      setDetail(null);
      setActiveChapter(null);
      setReaderPages([]);
    }
  }, [creatorSlug, token]);

  async function uploadSingleMedia(file: File): Promise<string> {
    const prepared = await prepareImageForUpload(file);
    const res = await fetch(`${apiBase}/v1/creators/media`, {
      method: "POST",
      headers: {
        ...authHeaders,
        "Content-Type": prepared.type || file.type || "application/octet-stream",
      },
      body: prepared,
    });
    if (res.status === 507) {
      throw new Error(
        isId
          ? "Ruang upload kamu sudah penuh. Hapus seri yang tidak dipakai lagi, lalu coba lagi."
          : "Your upload space is full. Delete a series you no longer need, then try again.",
      );
    }
    if (!res.ok) {
      throw new Error(`Upload gagal (HTTP ${res.status})`);
    }
    const data = (await res.json()) as { assetId: string };
    return data.assetId;
  }

  async function handleCreateSeries(ev: React.FormEvent) {
    ev.preventDefault();
    if (!token) {
      onSignIn();
      return;
    }
    if (!newAttested) {
      setErrorMsg(
        isId
          ? "Wajib mencentang pernyataan karya orisinal & hak cipta sebelum menerbitkan."
          : "You must attest that this is your original work before publishing.",
      );
      return;
    }
    const cleanSupport = newSupportUrl.trim();
    if (cleanSupport && !cleanSupport.startsWith("https://")) {
      setErrorMsg(
        isId
          ? "Link dukungan kreator wajib diawali https:// (mis. https://trakteer.id/username)."
          : "Creator support URL must start with https:// (e.g. https://ko-fi.com/username).",
      );
      return;
    }
    setSubmittingSeries(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      let coverAssetId: string | undefined;
      if (coverFile) {
        setStatusMsg(isId ? "Mengunggah cover…" : "Uploading cover…");
        coverAssetId = await uploadSingleMedia(coverFile);
      }
      const tags = newTags
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await fetch(`${apiBase}/v1/creators/series`, {
        method: "POST",
        headers: {
          ...authHeaders,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: newTitle.trim(),
          synopsis: newSynopsis.trim(),
          lang: newLang.trim() || "id",
          status: newStatus,
          tags,
          coverAssetId,
          supportUrl: cleanSupport || null,
          isNsfw: newIsNsfw,
          originalWorkAttested: true,
          visibility: newVisibility,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const created = (await res.json()) as CreatorSeriesSummary;
      setNewTitle("");
      setNewSynopsis("");
      setNewSupportUrl("");
      setCoverFile(null);
      setNewAttested(false);
      setChapterSeriesId(created.seriesId);
      setStatusMsg(
        isId
          ? `Seri "${created.title}" berhasil dibuat! Sekarang unggah chapter pertamamu.`
          : `Series "${created.title}" created! Now upload your first chapter.`,
      );
      await Promise.all([fetchMySeries(), fetchPublicSeries()]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to create series");
    } finally {
      setSubmittingSeries(false);
    }
  }

  async function handleToggleFollow(seriesId: string) {
    if (!token) {
      onSignIn();
      return;
    }
    if (togglingFollow) return;
    setTogglingFollow(true);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `${apiBase}/v1/creators/series/${encodeURIComponent(seriesId)}/follow`,
        {
          method: "POST",
          headers: authHeaders,
        },
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as {
        seriesId: string;
        authorHandle: string;
        following: boolean;
        followerCount: number;
      };
      setDetail((prev) =>
        prev && prev.series.seriesId === seriesId
          ? {
              ...prev,
              series: {
                ...prev.series,
                viewerFollowing: data.following,
                followerCount: data.followerCount,
              },
            }
          : prev,
      );
      setSeriesList((prev) =>
        prev.map((s) =>
          s.authorHandle === data.authorHandle
            ? { ...s, viewerFollowing: data.following, followerCount: data.followerCount }
            : s,
        ),
      );
      setStatusMsg(
        data.following
          ? isId
            ? `Mengikuti @${data.authorHandle}!`
            : `Now following @${data.authorHandle}!`
          : isId
            ? `Berhenti mengikuti @${data.authorHandle}.`
            : `Unfollowed @${data.authorHandle}.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to update follow status");
    } finally {
      setTogglingFollow(false);
    }
  }

  async function handleUploadChapter(ev: React.FormEvent) {
    ev.preventDefault();
    if (!token) {
      onSignIn();
      return;
    }
    if (!chapterSeriesId) {
      setErrorMsg(
        isId ? "Buat atau pilih seri terlebih dahulu." : "Create or select a series first.",
      );
      return;
    }
    if (!chapterAttested) {
      setErrorMsg(
        isId
          ? "Wajib mencentang pernyataan karya orisinal sebelum mengunggah chapter."
          : "You must attest that this chapter is your original work.",
      );
      return;
    }
    if (chapterFiles.length === 0) {
      setErrorMsg(
        isId ? "Pilih minimal 1 gambar halaman chapter." : "Select at least 1 chapter page image.",
      );
      return;
    }

    setSubmittingChapter(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const assetIds: string[] = [];
      for (let i = 0; i < chapterFiles.length; i++) {
        setUploadProgress(
          isId
            ? `Mengunggah halaman ${i + 1}/${chapterFiles.length}…`
            : `Uploading page ${i + 1}/${chapterFiles.length}…`,
        );
        const assetId = await uploadSingleMedia(chapterFiles[i]);
        assetIds.push(assetId);
      }
      setUploadProgress(isId ? "Menerbitkan chapter…" : "Publishing chapter…");
      const num = Number.parseFloat(chapterNum);
      const res = await fetch(
        `${apiBase}/v1/creators/series/${encodeURIComponent(chapterSeriesId)}/chapters`,
        {
          method: "POST",
          headers: {
            ...authHeaders,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            chapterNumber: Number.isFinite(num) ? num : 1,
            title: chapterTitle.trim() || `Chapter ${Number.isFinite(num) ? num : 1}`,
            pageAssetIds: assetIds,
            originalWorkAttested: true,
            visibility: "published",
          }),
        },
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setChapterTitle("");
      setChapterFiles([]);
      setChapterAttested(false);
      setChapterNum(String((Number.isFinite(num) ? num : 1) + 1));
      setStatusMsg(
        isId
          ? "Chapter berhasil diterbitkan! Pembaca kini langsung bisa membacanya di Web & Komikumo App."
          : "Chapter published! Readers can now read it immediately on Web & Komikumo App.",
      );
      await Promise.all([fetchMySeries(), fetchPublicSeries()]);
      const targetSeries = mySeries.find((s) => s.seriesId === chapterSeriesId);
      if (targetSeries) {
        onSelectSlug(targetSeries.slug);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to publish chapter");
    } finally {
      setSubmittingChapter(false);
      setUploadProgress(null);
    }
  }

  async function openChapterReader(chapter: CreatorChapterSummary) {
    setLoadingPages(true);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `${apiBase}/v1/creators/chapters/${encodeURIComponent(chapter.chapterId)}/pages`,
        { headers: authHeaders },
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { pageUrls: string[] };
      const urls = (data.pageUrls || []).map((u) => resolveCreatorMediaUrl(apiBase, u));
      setActiveChapter(chapter);
      setReaderPages(urls);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not load chapter pages");
    } finally {
      setLoadingPages(false);
    }
  }

  async function handleReportSeries(seriesId: string) {
    if (!token) {
      onSignIn();
      return;
    }
    const reason = window.prompt(
      isId
        ? "Alasan laporan (mis. pelanggaran hak cipta / DMCA / bukan karya orisinal):"
        : "Report reason (e.g. copyright infringement / DMCA / re-upload):",
      "copyright infringement",
    );
    if (reason === null) return;
    try {
      const res = await fetch(
        `${apiBase}/v1/creators/series/${encodeURIComponent(seriesId)}/report`,
        {
          method: "POST",
          headers: { ...authHeaders, "Content-Type": "application/json" },
          body: JSON.stringify({ reason }),
        },
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setStatusMsg(
        isId
          ? "Laporan diterima. Terima kasih sudah menjaga kebersihan Komikumo Creators."
          : "Report received. Thank you for keeping Komikumo Creators clean.",
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to report series");
    }
  }

  async function handleDeleteSeries(seriesId: string) {
    if (
      !window.confirm(
        isId
          ? "Hapus seri ini beserta semua chapternya?"
          : "Delete this series and all its chapters?",
      )
    ) {
      return;
    }
    try {
      const res = await fetch(`${apiBase}/v1/creators/series/${encodeURIComponent(seriesId)}`, {
        method: "DELETE",
        headers: authHeaders,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setStatusMsg(isId ? "Seri dihapus." : "Series deleted.");
      onSelectSlug(null);
      await Promise.all([fetchMySeries(), fetchPublicSeries()]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to delete series");
    }
  }

  async function handleCopyShareUrl(slug: string) {
    const shareUrl = `${window.location.origin}/creators/${encodeURIComponent(slug)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedShare(true);
      window.setTimeout(() => setCopiedShare(false), 2000);
    } catch {
      // ignore
    }
  }

  function moveChapterFile(index: number, delta: number) {
    setChapterFiles((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  }

  // Inline Webtoon Reader view when reading a chapter directly on the shareable page
  if (detail && activeChapter) {
    const chIdx = detail.chapters.findIndex((c) => c.chapterId === activeChapter.chapterId);
    const prevChapter =
      chIdx >= 0 && chIdx + 1 < detail.chapters.length ? detail.chapters[chIdx + 1] : null;
    const nextChapter = chIdx > 0 ? detail.chapters[chIdx - 1] : null;
    return (
      <div className="page-stack">
        <section className="panel">
          <div className="section-head wrap-head" style={{ marginBottom: 0 }}>
            <div>
              <button
                type="button"
                className="btn-ghost btn-sm"
                onClick={() => {
                  setActiveChapter(null);
                  setReaderPages([]);
                }}
              >
                ← {detail.series.title}
              </button>
              <h2 style={{ margin: "6px 0 0" }}>
                Ch. {activeChapter.chapterNumber} — {activeChapter.title}
              </h2>
            </div>
            <div className="dl-actions" style={{ marginTop: 0 }}>
              {prevChapter && (
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  onClick={() => void openChapterReader(prevChapter)}
                >
                  ‹ Ch. {prevChapter.chapterNumber}
                </button>
              )}
              {nextChapter && (
                <button
                  type="button"
                  className="btn-primary btn-sm"
                  onClick={() => void openChapterReader(nextChapter)}
                >
                  Ch. {nextChapter.chapterNumber} ›
                </button>
              )}
            </div>
          </div>
        </section>

        <section
          className="panel"
          style={{
            padding: "12px",
            background: "#0b0d12",
            display: "grid",
            justifyItems: "center",
            gap: "4px",
          }}
        >
          {loadingPages ? (
            <p className="muted">{isId ? "Memuat halaman…" : "Loading pages…"}</p>
          ) : (
            readerPages.map((url, idx) => (
              <img
                key={url}
                src={url}
                alt={`Page ${idx + 1}`}
                loading={idx < 3 ? "eager" : "lazy"}
                style={{ width: "100%", maxWidth: "820px", height: "auto", display: "block" }}
              />
            ))
          )}
        </section>

        <section
          className="panel"
          style={{
            display: "flex",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "10px",
            alignItems: "center",
          }}
        >
          <button
            type="button"
            className="btn-ghost"
            onClick={() => {
              setActiveChapter(null);
              setReaderPages([]);
            }}
          >
            ← {isId ? "Daftar Chapter" : "Chapter List"}
          </button>
          <div className="dl-actions" style={{ marginTop: 0 }}>
            {detail.series.supportUrl && (
              <a
                className="btn-secondary"
                href={detail.series.supportUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                {supportPlatformLabel(detail.series.supportUrl, isId)}
              </a>
            )}
            {prevChapter && (
              <button
                type="button"
                className="btn-secondary"
                onClick={() => void openChapterReader(prevChapter)}
              >
                ‹ {isId ? "Chapter Sebelumnya" : "Previous Chapter"}
              </button>
            )}
            {nextChapter && (
              <button
                type="button"
                className="btn-primary"
                onClick={() => void openChapterReader(nextChapter)}
              >
                {isId ? "Chapter Berikutnya" : "Next Chapter"} ›
              </button>
            )}
          </div>
        </section>
      </div>
    );
  }

  // Public Shareable Series Detail View (`/creators/<slug>`)
  if (creatorSlug) {
    const shareUrl = `${window.location.origin}/creators/${encodeURIComponent(creatorSlug)}`;
    const msyncDeepLink = `${WEB_READER_URL}?creator=${encodeURIComponent(creatorSlug)}`;
    return (
      <div className="page-stack">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "10px",
          }}
        >
          <button type="button" className="btn-ghost btn-sm" onClick={() => onSelectSlug(null)}>
            ← {isId ? "Kembali ke Komikumo Creators" : "Back to Komikumo Creators"}
          </button>
          {detail?.series && (
            <button
              type="button"
              className="btn-ghost btn-sm"
              onClick={() => void handleReportSeries(detail.series.seriesId)}
            >
              {isId ? "Laporkan Hak Cipta / DMCA" : "Report Copyright / DMCA"}
            </button>
          )}
        </div>

        {statusMsg && (
          <div className="panel" style={{ borderColor: "var(--accent)" }}>
            {statusMsg}
          </div>
        )}
        {errorMsg && (
          <div className="panel" style={{ borderColor: "var(--danger)", color: "var(--danger)" }}>
            {errorMsg}
          </div>
        )}

        {loadingDetail || !detail ? (
          <section className="panel">
            <p className="muted">
              {loadingDetail
                ? isId
                  ? "Memuat seri…"
                  : "Loading series…"
                : isId
                  ? "Seri tidak ditemukan."
                  : "Series not found."}
            </p>
          </section>
        ) : (
          <>
            <section className="panel">
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "minmax(140px, 210px) 1fr",
                  gap: "20px",
                  alignItems: "start",
                }}
              >
                <div
                  style={{
                    borderRadius: "12px",
                    overflow: "hidden",
                    background: "var(--surface-2)",
                    aspectRatio: "3 / 4",
                  }}
                >
                  {detail.series.coverUrl ? (
                    <img
                      src={resolveCreatorMediaUrl(apiBase, detail.series.coverUrl)}
                      alt={detail.series.title}
                      style={{
                        width: "100%",
                        height: "100%",
                        objectFit: "cover",
                        display: "block",
                      }}
                    />
                  ) : (
                    <div style={{ padding: "20px", fontWeight: 700, fontSize: "1.1rem" }}>
                      {detail.series.title}
                    </div>
                  )}
                </div>

                <div style={{ display: "grid", gap: "10px" }}>
                  <div
                    style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}
                  >
                    <span className="pill">Komikumo Original</span>
                    <span className="pill">{detail.series.lang.toUpperCase()}</span>
                    <span className="pill">{detail.series.status.toUpperCase()}</span>
                    {detail.series.isNsfw && <span className="badge accent">18+</span>}
                  </div>
                  <h1 style={{ margin: 0 }}>{detail.series.title}</h1>
                  <p className="muted" style={{ margin: 0 }}>
                    {isId ? "Karya oleh" : "Created by"}{" "}
                    <strong>@{detail.series.authorHandle}</strong> · {detail.chapters.length}{" "}
                    chapter · {detail.series.readCount} {isId ? "bacaan" : "reads"} ·{" "}
                    {detail.series.followerCount ?? 0} {isId ? "pengikut" : "followers"}
                  </p>
                  {detail.series.tags.length > 0 && (
                    <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                      {detail.series.tags.map((tag) => (
                        <span key={tag} className="pill">
                          #{tag}
                        </span>
                      ))}
                    </div>
                  )}
                  <p style={{ margin: "4px 0", lineHeight: 1.6 }}>
                    {detail.series.synopsis || (isId ? "Belum ada sinopsis." : "No synopsis yet.")}
                  </p>

                  <div className="dl-actions">
                    {detail.chapters.length > 0 && (
                      <button
                        type="button"
                        className="btn-primary"
                        onClick={() =>
                          void openChapterReader(detail.chapters[detail.chapters.length - 1])
                        }
                      >
                        {isId ? "Baca dari Ch. Pertama" : "Read First Chapter"}
                      </button>
                    )}
                    {!detail.series.isOwner && (
                      <button
                        type="button"
                        className={detail.series.viewerFollowing ? "btn-secondary" : "btn-ghost"}
                        disabled={togglingFollow}
                        onClick={() => void handleToggleFollow(detail.series.seriesId)}
                      >
                        {detail.series.viewerFollowing
                          ? isId
                            ? `✓ Mengikuti (${detail.series.followerCount ?? 0})`
                            : `✓ Following (${detail.series.followerCount ?? 0})`
                          : isId
                            ? `+ Ikuti Kreator (${detail.series.followerCount ?? 0})`
                            : `+ Follow Creator (${detail.series.followerCount ?? 0})`}
                      </button>
                    )}
                    {detail.series.supportUrl && (
                      <a
                        className="btn-secondary"
                        href={detail.series.supportUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {supportPlatformLabel(detail.series.supportUrl, isId)}
                      </a>
                    )}
                    <a
                      className="btn-secondary"
                      href={msyncDeepLink}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {isId ? "Buka & Sync di Komikumo App ↗" : "Open & Sync in Komikumo App ↗"}
                    </a>
                    <button
                      type="button"
                      className="btn-ghost"
                      onClick={() => void handleCopyShareUrl(detail.series.slug)}
                    >
                      {copiedShare
                        ? isId
                          ? "Link Tersalin!"
                          : "Link Copied!"
                        : isId
                          ? "Salin Link Share"
                          : "Copy Share Link"}
                    </button>
                    {detail.series.isOwner && (
                      <button
                        type="button"
                        className="btn-ghost"
                        onClick={() => {
                          setChapterSeriesId(detail.series.seriesId);
                          setSubTab("studio");
                          onSelectSlug(null);
                        }}
                      >
                        + {isId ? "Upload Chapter" : "Upload Chapter"}
                      </button>
                    )}
                  </div>
                  <code className="code-block" style={{ fontSize: "0.78rem" }}>
                    {shareUrl}
                  </code>
                </div>
              </div>
            </section>

            <section className="panel">
              <h2 style={{ marginTop: 0 }}>
                {isId
                  ? `Daftar Chapter (${detail.chapters.length})`
                  : `Chapters (${detail.chapters.length})`}
              </h2>
              {detail.chapters.length === 0 ? (
                <p className="muted">
                  {isId
                    ? "Kreator belum mengunggah chapter pertama."
                    : "No chapters published yet."}
                </p>
              ) : (
                <div style={{ display: "grid", gap: "8px" }}>
                  {detail.chapters.map((ch) => (
                    <div
                      key={ch.chapterId}
                      className="dl-card"
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: "12px",
                        padding: "12px 14px",
                      }}
                    >
                      <div>
                        <strong>
                          Ch. {ch.chapterNumber} — {ch.title}
                        </strong>
                        <div className="muted" style={{ fontSize: "0.82rem" }}>
                          {ch.pageCount} {isId ? "halaman" : "pages"} ·{" "}
                          {new Date(ch.createdAtMs).toLocaleDateString()}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn-primary btn-sm"
                        onClick={() => void openChapterReader(ch)}
                      >
                        {isId ? "Baca" : "Read"}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="page-stack">
      <section className="panel">
        <div className="section-head wrap-head">
          <div>
            <h1>
              {isId
                ? "Terbitkan Komik Orisinalmu Tanpa Perlu Buat Website"
                : "Publish Your Original Manga Without Building a Website"}
            </h1>
            <p className="muted">
              {isId
                ? "Masuk pakai akun GL ID gratis, unggah cover & halaman chapter gambarmu, cantumkan link Trakteer/Saweria/Ko-fi, dan otomatis bisa dibaca di Komikumo Web, Desktop, dan Android lengkap dengan rating & komentar per chapter."
                : "Sign in with your free GL ID, upload your cover & chapter pages, add your Trakteer/Ko-fi/Patreon tip link, and reach readers directly inside Komikumo Web, Desktop, and Android with ratings & chapter comments."}
            </p>
          </div>
          <div className="tabs">
            <button
              type="button"
              className={subTab === "browse" ? "tab active" : "tab"}
              onClick={() => setSubTab("browse")}
            >
              {isId ? "Katalog Kreator" : "Creator Catalog"}
            </button>
            <button
              type="button"
              className={subTab === "studio" ? "tab active" : "tab"}
              onClick={() => setSubTab("studio")}
            >
              {isId ? "Studio Saya (Upload)" : "My Studio (Upload)"}
            </button>
          </div>
        </div>
      </section>

      {statusMsg && (
        <div className="panel" style={{ borderColor: "var(--teal)" }}>
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div className="panel" style={{ borderColor: "var(--danger)", color: "var(--danger)" }}>
          {errorMsg}
        </div>
      )}

      {subTab === "browse" ? (
        <section className="panel">
          <div
            style={{
              display: "flex",
              gap: "10px",
              flexWrap: "wrap",
              alignItems: "center",
              marginBottom: "16px",
            }}
          >
            <input
              type="search"
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder={
                isId ? "Cari judul, genre, atau @kreator…" : "Search title, genre, or @creator…"
              }
              style={{ flex: "1 1 220px" }}
            />
            <UiSelect
              ariaLabel={isId ? "Filter bahasa" : "Filter language"}
              value={filterLang}
              active={filterLang !== "all"}
              onChange={(v) => setFilterLang(v)}
              options={[
                { value: "all", label: isId ? "Semua Bahasa" : "All Languages" },
                { value: "id", label: "Indonesia (ID)" },
                { value: "en", label: "English (EN)" },
                { value: "ja", label: "Japanese (JA)" },
              ]}
            />
            <UiSelect
              ariaLabel={isId ? "Urutkan" : "Sort by"}
              value={sortBy}
              onChange={(v) => setSortBy(v as "latest" | "popular")}
              options={[
                { value: "latest", label: isId ? "Update Terbaru" : "Latest Updates" },
                { value: "popular", label: isId ? "Paling Banyak Dibaca" : "Most Read" },
              ]}
            />
            {token && (
              <button
                type="button"
                className={followingOnly ? "chip active" : "chip"}
                onClick={() => setFollowingOnly((v) => !v)}
              >
                {isId ? "Diikuti" : "Following"}
              </button>
            )}
            <label
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                fontSize: "0.88rem",
              }}
            >
              <input
                type="checkbox"
                checked={showNsfw}
                onChange={(e) => setShowNsfw(e.target.checked)}
              />
              <span>18+</span>
            </label>
          </div>

          {loadingList ? (
            <p className="muted">{isId ? "Memuat katalog kreator…" : "Loading creator catalog…"}</p>
          ) : seriesList.length === 0 ? (
            <div className="dl-card" style={{ textAlign: "center", padding: "32px 20px" }}>
              <h3>
                {followingOnly
                  ? isId
                    ? "Belum ada kreator yang diikuti"
                    : "Not following any creators yet"
                  : isId
                    ? "Belum ada komik kreator yang terbit"
                    : "No creator series published yet"}
              </h3>
              <p className="muted">
                {followingOnly
                  ? isId
                    ? "Buka profil komik kreator favoritmu lalu klik '+ Ikuti Kreator' untuk melihat update mereka di sini."
                    : "Open any creator series and click '+ Follow Creator' to track their updates here."
                  : isId
                    ? "Jadilah komikus pertama yang menerbitkan karya orisinalmu di Komikumo Creators!"
                    : "Be the first creator to publish your original manga on Komikumo Creators!"}
              </p>
              {followingOnly ? (
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ alignSelf: "center" }}
                  onClick={() => setFollowingOnly(false)}
                >
                  {isId ? "Lihat Semua Kreator" : "Browse All Creators"}
                </button>
              ) : (
                <button
                  type="button"
                  className="btn-primary"
                  style={{ alignSelf: "center" }}
                  onClick={() => setSubTab("studio")}
                >
                  +{" "}
                  {isId
                    ? "Buka Studio & Unggah Komik Pertama"
                    : "Open Studio & Publish First Comic"}
                </button>
              )}
            </div>
          ) : (
            <div className="cards-3">
              {seriesList.map((s) => (
                <article
                  key={s.seriesId}
                  className="dl-card"
                  style={{ display: "grid", gap: "10px" }}
                >
                  <div
                    style={{
                      borderRadius: "10px",
                      overflow: "hidden",
                      background: "var(--surface-2)",
                      aspectRatio: "3 / 4",
                      cursor: "pointer",
                    }}
                    onClick={() => onSelectSlug(s.slug)}
                  >
                    {s.coverUrl ? (
                      <img
                        src={resolveCreatorMediaUrl(apiBase, s.coverUrl)}
                        alt={s.title}
                        loading="lazy"
                        style={{
                          width: "100%",
                          height: "100%",
                          objectFit: "cover",
                          display: "block",
                        }}
                      />
                    ) : (
                      <div style={{ padding: "18px", fontWeight: 700 }}>{s.title}</div>
                    )}
                  </div>
                  <div>
                    <div
                      style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginBottom: "4px" }}
                    >
                      <span className="pill">{s.lang.toUpperCase()}</span>
                      <span className="pill">{s.chapterCount} ch</span>
                      {s.supportUrl && (
                        <span className="pill">{isId ? "Dukungan" : "Support"}</span>
                      )}
                      {s.isNsfw && <span className="badge accent">18+</span>}
                    </div>
                    <h3 style={{ margin: "2px 0" }}>{s.title}</h3>
                    <div className="muted" style={{ fontSize: "0.85rem" }}>
                      @{s.authorHandle} · {s.readCount} {isId ? "bacaan" : "reads"}
                      {(s.followerCount ?? 0) > 0
                        ? ` · ${s.followerCount} ${isId ? "pengikut" : "followers"}`
                        : ""}
                    </div>
                  </div>
                  <div className="dl-actions" style={{ marginTop: 0 }}>
                    <button
                      type="button"
                      className="btn-primary btn-sm"
                      onClick={() => onSelectSlug(s.slug)}
                    >
                      {isId ? "Baca Sekarang" : "Read Now"}
                    </button>
                    <a
                      className="btn-ghost btn-sm"
                      href={`${WEB_READER_URL}?creator=${encodeURIComponent(s.slug)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Komikumo App ↗
                    </a>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      ) : !token ? (
        <section className="panel" style={{ textAlign: "center", padding: "36px 20px" }}>
          <h2>
            {isId
              ? "Masuk dengan Akun GL ID untuk Mulai Menerbitkan"
              : "Sign In with GL ID to Start Publishing"}
          </h2>
          <p className="muted" style={{ maxWidth: "520px", margin: "8px auto 18px" }}>
            {isId
              ? "Satu akun GL ID gratis cukup untuk mengunggah karya orisinalmu, mengelola chapter, mendapatkan link share publik, dan memantau komentar pembaca."
              : "One free GL ID account lets you upload original works, manage chapters, get public share links, and engage with reader comments."}
          </p>
          <button type="button" className="btn-primary btn-lg" onClick={onSignIn}>
            {isId ? "Masuk / Buat Akun GL ID" : "Sign In / Create GL ID"}
          </button>
        </section>
      ) : (
        <div className="cards-2" style={{ alignItems: "start" }}>
          <form
            className="panel"
            style={{ display: "grid", gap: "12px" }}
            onSubmit={(e) => void handleCreateSeries(e)}
          >
            <h2 style={{ margin: 0 }}>1. {isId ? "Buat Seri Baru" : "Create New Series"}</h2>
            <label style={{ display: "grid", gap: "4px" }}>
              <strong>{isId ? "Judul Komik" : "Series Title"}</strong>
              <input
                type="text"
                required
                maxLength={140}
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder={isId ? "Mis. Pendekar Langit" : "e.g. Sky Blade"}
              />
            </label>
            <label style={{ display: "grid", gap: "4px" }}>
              <strong>{isId ? "Sinopsis" : "Synopsis"}</strong>
              <textarea
                rows={3}
                maxLength={2000}
                value={newSynopsis}
                onChange={(e) => setNewSynopsis(e.target.value)}
                placeholder={
                  isId ? "Ceritakan premis singkat komikmu…" : "Short premise of your comic…"
                }
              />
            </label>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "8px" }}>
              <label style={{ display: "grid", gap: "4px" }}>
                <strong>{isId ? "Bahasa" : "Language"}</strong>
                <UiSelect
                  fullWidth
                  ariaLabel={isId ? "Bahasa" : "Language"}
                  value={newLang}
                  onChange={(v) => setNewLang(v)}
                  options={[
                    { value: "id", label: "ID" },
                    { value: "en", label: "EN" },
                    { value: "ja", label: "JA" },
                  ]}
                />
              </label>
              <label style={{ display: "grid", gap: "4px" }}>
                <strong>Status</strong>
                <UiSelect
                  fullWidth
                  ariaLabel="Status"
                  value={newStatus}
                  onChange={(v) => setNewStatus(v as "ongoing" | "completed" | "hiatus")}
                  options={[
                    { value: "ongoing", label: "Ongoing" },
                    { value: "completed", label: "Completed" },
                    { value: "hiatus", label: "Hiatus" },
                  ]}
                />
              </label>
              <label style={{ display: "grid", gap: "4px" }}>
                <strong>{isId ? "Visibilitas" : "Visibility"}</strong>
                <UiSelect
                  fullWidth
                  ariaLabel={isId ? "Visibilitas" : "Visibility"}
                  value={newVisibility}
                  onChange={(v) => setNewVisibility(v as "published" | "draft")}
                  options={[
                    { value: "published", label: isId ? "Publik" : "Published" },
                    { value: "draft", label: "Draft" },
                  ]}
                />
              </label>
            </div>
            <label style={{ display: "grid", gap: "4px" }}>
              <strong>Genre / Tag ({isId ? "pisahkan koma" : "comma-separated"})</strong>
              <input type="text" value={newTags} onChange={(e) => setNewTags(e.target.value)} />
            </label>
            <label style={{ display: "grid", gap: "4px" }}>
              <strong>
                {isId
                  ? "Link Dukungan / Tip Kreator (opsional)"
                  : "Creator Support / Tip Link (optional)"}
              </strong>
              <input
                type="url"
                maxLength={300}
                value={newSupportUrl}
                onChange={(e) => setNewSupportUrl(e.target.value)}
                placeholder="https://trakteer.id/username · saweria.co · ko-fi.com"
              />
            </label>
            <label style={{ display: "grid", gap: "4px" }}>
              <strong>Cover (JPG / PNG / WebP)</strong>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
                onChange={(e) => setCoverFile(e.target.files?.[0] || null)}
              />
            </label>
            <label
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                fontSize: "0.88rem",
              }}
            >
              <input
                type="checkbox"
                checked={newIsNsfw}
                onChange={(e) => setNewIsNsfw(e.target.checked)}
              />
              <span>{isId ? "Konten Dewasa (18+ / NSFW)" : "Mature Content (18+ / NSFW)"}</span>
            </label>
            <label
              style={{
                display: "inline-flex",
                alignItems: "flex-start",
                gap: "8px",
                fontSize: "0.86rem",
              }}
            >
              <input
                type="checkbox"
                required
                checked={newAttested}
                onChange={(e) => setNewAttested(e.target.checked)}
              />
              <span>
                {isId
                  ? "Saya menyatakan komik ini adalah karya orisinal saya / saya memiliki hak publikasi resmi (bukan unggahan ulang tidak sah)."
                  : "I confirm this comic is my original work or I hold publishing rights (no unauthorized re-uploads)."}
              </span>
            </label>
            <button type="submit" className="btn-primary" disabled={submittingSeries}>
              {submittingSeries
                ? isId
                  ? "Menyimpan…"
                  : "Saving…"
                : isId
                  ? "+ Buat Seri"
                  : "+ Create Series"}
            </button>
          </form>

          <div style={{ display: "grid", gap: "16px" }}>
            <form
              className="panel"
              style={{ display: "grid", gap: "12px" }}
              onSubmit={(e) => void handleUploadChapter(e)}
            >
              <h2 style={{ margin: 0 }}>
                2. {isId ? "Upload Chapter Baru" : "Upload New Chapter"}
              </h2>
              <label style={{ display: "grid", gap: "4px" }}>
                <strong>{isId ? "Pilih Seri" : "Select Series"}</strong>
                <UiSelect
                  fullWidth
                  searchable={mySeries.length > 4}
                  ariaLabel={isId ? "Pilih Seri" : "Select Series"}
                  searchPlaceholder={isId ? "Cari seri…" : "Search series…"}
                  value={chapterSeriesId}
                  disabled={mySeries.length === 0}
                  onChange={(v) => setChapterSeriesId(v)}
                  options={
                    mySeries.length === 0
                      ? [
                          {
                            value: "",
                            label: isId ? "Buat seri dulu di kiri" : "Create a series first",
                          },
                        ]
                      : mySeries.map((s) => ({
                          value: s.seriesId,
                          label: s.title,
                          meta: `${s.chapterCount} ch`,
                        }))
                  }
                />
              </label>
              <div style={{ display: "grid", gridTemplateColumns: "110px 1fr", gap: "8px" }}>
                <label style={{ display: "grid", gap: "4px" }}>
                  <strong>{isId ? "No. Ch." : "Ch. #"}</strong>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    required
                    value={chapterNum}
                    onChange={(e) => setChapterNum(e.target.value)}
                  />
                </label>
                <label style={{ display: "grid", gap: "4px" }}>
                  <strong>{isId ? "Judul Chapter" : "Chapter Title"}</strong>
                  <input
                    type="text"
                    value={chapterTitle}
                    onChange={(e) => setChapterTitle(e.target.value)}
                    placeholder={isId ? "Mis. Awal Pertemuan" : "e.g. First Encounter"}
                  />
                </label>
              </div>
              <label style={{ display: "grid", gap: "4px" }}>
                <strong>
                  {isId
                    ? "Halaman Gambar (bisa pilih banyak sekaligus — otomatis diurutkan)"
                    : "Chapter Pages (multi-select — auto naturally sorted)"}
                </strong>
                <input
                  type="file"
                  multiple
                  accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
                  onChange={(e) => {
                    const picked = Array.from(e.target.files || []).filter(isSupportedImageFile);
                    setChapterFiles(sortFilesNaturally(picked));
                  }}
                />
              </label>
              {chapterFiles.length > 0 && (
                <div
                  style={{
                    maxHeight: "160px",
                    overflow: "auto",
                    display: "grid",
                    gap: "4px",
                    fontSize: "0.82rem",
                  }}
                >
                  {chapterFiles.map((f, idx) => (
                    <div
                      key={`${f.name}-${idx}`}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: "6px",
                      }}
                    >
                      <span>
                        {idx + 1}. {f.name}
                      </span>
                      <span style={{ display: "inline-flex", gap: "4px" }}>
                        <button
                          type="button"
                          className="btn-ghost btn-sm"
                          onClick={() => moveChapterFile(idx, -1)}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className="btn-ghost btn-sm"
                          onClick={() => moveChapterFile(idx, 1)}
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          className="btn-ghost btn-sm"
                          onClick={() =>
                            setChapterFiles((prev) => prev.filter((_, i) => i !== idx))
                          }
                        >
                          ×
                        </button>
                      </span>
                    </div>
                  ))}
                </div>
              )}
              <label
                style={{
                  display: "inline-flex",
                  alignItems: "flex-start",
                  gap: "8px",
                  fontSize: "0.86rem",
                }}
              >
                <input
                  type="checkbox"
                  required
                  checked={chapterAttested}
                  onChange={(e) => setChapterAttested(e.target.checked)}
                />
                <span>
                  {isId
                    ? "Saya menyatakan seluruh halaman chapter ini adalah karya orisinal saya."
                    : "I attest that all pages in this chapter are my original work."}
                </span>
              </label>
              {uploadProgress && (
                <div className="muted" style={{ fontSize: "0.88rem" }}>
                  {uploadProgress}
                </div>
              )}
              <button
                type="submit"
                className="btn-primary"
                disabled={submittingChapter || mySeries.length === 0}
              >
                {submittingChapter
                  ? isId
                    ? "Mengunggah…"
                    : "Uploading…"
                  : isId
                    ? "Terbitkan Chapter"
                    : "Publish Chapter"}
              </button>
            </form>

            {mySeries.length > 0 && (
              <section className="panel" style={{ display: "grid", gap: "10px" }}>
                <h3 style={{ margin: 0 }}>
                  {isId ? "Seri Milikku" : "My Series"} ({mySeries.length})
                </h3>
                {mySeries.map((s) => (
                  <div
                    key={s.seriesId}
                    className="dl-card"
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "10px",
                      padding: "10px 12px",
                    }}
                  >
                    <div>
                      <strong>{s.title}</strong> <span className="badge">{s.visibility}</span>
                      <div className="muted" style={{ fontSize: "0.82rem" }}>
                        /creators/{s.slug} · {s.chapterCount} ch
                      </div>
                    </div>
                    <div className="dl-actions" style={{ marginTop: 0 }}>
                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        onClick={() => onSelectSlug(s.slug)}
                      >
                        {isId ? "Buka" : "Open"}
                      </button>
                      <button
                        type="button"
                        className="btn-ghost btn-sm"
                        onClick={() => void handleDeleteSeries(s.seriesId)}
                      >
                        {isId ? "Hapus" : "Delete"}
                      </button>
                    </div>
                  </div>
                ))}
              </section>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
