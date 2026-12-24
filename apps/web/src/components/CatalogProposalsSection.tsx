import { useEffect, useState } from "react";
import {
  decideProposal,
  fetchAdmin,
  type CatalogProposal,
  type CatalogProposals,
} from "../lib/adminApi";
import type { Lang } from "../lib/i18n";

const MAX_LISTED_CHAPTERS = 5;

function describeChanges({ workId, changes }: CatalogProposal, isId: boolean) {
  const rows: Array<[label: string, value: string]> = [];
  const add = (label: string, value: string | number | undefined) => {
    if (value) rows.push([label, String(value)]);
  };
  const aliases = workId ? changes.titles : changes.titles.slice(1);
  add(isId ? "Judul lain" : "Other titles", aliases.join(", "));
  add(isId ? "Penulis" : "Author", changes.author);
  add(isId ? "Sinopsis" : "Synopsis", changes.synopsis);
  add("Status", changes.status);
  add(isId ? "Tahun" : "Year", changes.releaseYear);
  add(isId ? "Sampul" : "Cover", changes.coverUrl);
  add("Tag", changes.tags.join(", "));
  add(
    isId ? "ID tracker" : "Tracker IDs",
    Object.entries(changes.externalIds ?? {})
      .filter(([, id]) => id != null)
      .map(([tracker, id]) => `${tracker} ${id}`)
      .join(", "),
  );
  const { chapters } = changes;
  const listed = chapters
    .slice(0, MAX_LISTED_CHAPTERS)
    .map((c) => (c.chapterTitle ? `${c.chapterNumber} (${c.chapterTitle})` : `${c.chapterNumber}`));
  const rest = chapters.length - listed.length;
  if (rest > 0) listed.push(isId ? `dan ${rest} lagi` : `and ${rest} more`);
  add("Chapter", listed.join(", "));
  return rows;
}

export function CatalogProposalsSection({
  lang,
  apiBase,
  token,
}: {
  lang: Lang;
  apiBase: string;
  token: string;
}) {
  const isId = lang === "id";
  const [data, setData] = useState<CatalogProposals | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const [busyId, setBusyId] = useState("");
  const [failure, setFailure] = useState<{ id: string; conflict: boolean } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchAdmin<CatalogProposals>(apiBase, "proposals", {}, token, controller.signal)
      .then((res) => {
        setLoadFailed(res.kind !== "ok");
        if (res.kind === "ok") setData(res.data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoadFailed(true);
      });
    return () => controller.abort();
  }, [apiBase, token, reloadTick]);

  const decide = async (id: string, decision: "approve" | "reject") => {
    setBusyId(id);
    setFailure(null);
    try {
      if ((await decideProposal(apiBase, id, decision, token)) === "conflict") {
        setFailure({ id, conflict: true });
      } else {
        setData(
          (prev) =>
            prev && {
              total: prev.total - 1,
              proposals: prev.proposals.filter((p) => p.id !== id),
            },
        );
        setReloadTick((n) => n + 1);
      }
    } catch {
      setFailure({ id, conflict: false });
    } finally {
      setBusyId("");
    }
  };

  return (
    <section className="panel" aria-labelledby="admin-proposals">
      <h2 id="admin-proposals">
        {isId ? "Usulan katalog" : "Catalog proposals"}
        {data ? ` (${data.total})` : ""}
      </h2>
      <p className="muted">
        {isId
          ? "Kiriman tanpa login, atau yang judul dan ID-nya tidak cocok. Katalog baru berubah kalau kamu setujui."
          : "Submissions sent without sign-in, or whose title and ID do not match. The catalog changes only when you approve."}
      </p>
      {loadFailed && (
        <p className="notice" role="alert">
          {isId ? "Usulan belum bisa dimuat. " : "Proposals could not be loaded. "}
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={() => setReloadTick((n) => n + 1)}
          >
            {isId ? "Coba lagi" : "Try again"}
          </button>
        </p>
      )}
      {!data && !loadFailed && <p className="muted">{isId ? "Memuat…" : "Loading…"}</p>}
      {data?.total === 0 && <p className="muted">{isId ? "Tidak ada usulan." : "No proposals."}</p>}
      {data?.proposals.map((p) => {
        const name = p.workTitle ?? p.changes.titles[0] ?? "";
        return (
          <article key={p.id} className="admin-proposal" aria-label={name}>
            <h3>{name}</h3>
            <p className="muted">
              {p.workId
                ? isId
                  ? "Tambahan untuk judul yang sudah ada"
                  : "Addition to an existing title"
                : isId
                  ? "Judul baru"
                  : "New title"}
              {isId ? `, dikirim ${p.submitCount} kali` : `, sent ${p.submitCount} times`}
            </p>
            <dl>
              {describeChanges(p, isId).map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            {failure?.id === p.id && (
              <p className="notice" role="alert">
                {failure.conflict
                  ? isId
                    ? "Tidak bisa disetujui: ID-nya sudah dipakai judul lain."
                    : "Cannot approve: another title already uses this ID."
                  : isId
                    ? "Gagal disimpan. Coba lagi."
                    : "Could not save. Try again."}
              </p>
            )}
            <div className="admin-proposal-actions">
              <button
                type="button"
                className="btn-primary btn-sm"
                disabled={busyId !== ""}
                onClick={() => void decide(p.id, "approve")}
              >
                {isId ? "Setujui" : "Approve"}
              </button>
              <button
                type="button"
                className="btn-secondary btn-sm"
                disabled={busyId !== ""}
                onClick={() => void decide(p.id, "reject")}
              >
                {isId ? "Tolak" : "Reject"}
              </button>
            </div>
          </article>
        );
      })}
    </section>
  );
}
