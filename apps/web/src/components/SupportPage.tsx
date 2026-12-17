import type { Lang } from "../lib/i18n";
import { getActiveDonationChannels, SUPPORT_URLS } from "../lib/support";

interface SupportPageProps {
  lang: Lang;
  onNavigateCreators: () => void;
}

export function SupportPage({ lang, onNavigateCreators }: SupportPageProps) {
  const isId = lang === "id";
  const channels = getActiveDonationChannels();

  return (
    <section className="content-page">
      <div className="page-hero">
        <span className="pill-accent">
          {isId ? "Dukung MSync · GLC Works" : "Support MSync · GLC Works"}
        </span>
        <h2>
          {isId
            ? "Bantu Jaga MSync Tetap Gratis, Cepat & Bebas Iklan"
            : "Help Keep MSync Free, Fast & Ad-Free"}
        </h2>
        <p className="muted">
          {isId
            ? "MSync & Mihon Sync dikembangkan secara independen oleh GLC Works di bawah lisensi AGPL-3.0. Dukunganmu membantu biaya server katalog komunitas, sinkronisasi lintas perangkat, dan build otomatis Android & Desktop."
            : "MSync & Mihon Sync are independently built by GLC Works under AGPL-3.0. Your support funds community catalog hosting, cross-device sync infrastructure, and automated Android & Desktop builds."}
        </p>
      </div>

      <article className="card">
        <h3>{isId ? "Platform Dukungan & Donasi" : "Donation & Tip Platforms"}</h3>
        {channels.length > 0 ? (
          <div className="card-grid" style={{ marginTop: 12 }}>
            {channels.map((ch) => (
              <div key={ch.id} className="card" style={{ margin: 0 }}>
                <div className="card-head">
                  <strong>{ch.name}</strong>
                  <span className="badge">{ch.badge}</span>
                </div>
                <p className="muted" style={{ margin: "8px 0 12px" }}>
                  {isId ? ch.descriptionId : ch.descriptionEn}
                </p>
                <a
                  className={ch.primary ? "btn-primary btn-sm" : "btn-ghost btn-sm"}
                  href={ch.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {isId ? `Dukung via ${ch.name} ↗` : `Support on ${ch.name} ↗`}
                </a>
              </div>
            ))}
          </div>
        ) : (
          <div style={{ marginTop: 8 }}>
            <p className="muted">
              {isId
                ? "Tautan donasi langsung (Saweria, Trakteer, Patreon, Ko-fi) sedang disiapkan dan akan otomatis muncul di halaman ini tanpa perlu update aplikasi. Sementara itu, kamu tetap bisa mendukung proyek lewat GitHub atau lisensi komersial di bawah."
                : "Direct tip channels (Saweria, Trakteer, Patreon, Ko-fi) are being finalized and will appear here automatically without needing an app update. In the meantime, you can support the project via GitHub or commercial licensing below."}
            </p>
          </div>
        )}
      </article>

      <div className="card-grid">
        <article className="card">
          <h3>{isId ? "Kontribusi & Bintang GitHub" : "Open Source & GitHub Stars"}</h3>
          <p className="muted">
            {isId
              ? "Bantu proyek makin dikenal dengan memberi bintang di GitHub, melaporkan bug, atau membantu normalisasi katalog & terjemahan."
              : "Help the ecosystem grow by starring our repositories, reporting bugs, or contributing catalog metadata & translations."}
          </p>
          <div className="btn-row" style={{ marginTop: 12 }}>
            <a
              className="btn-primary btn-sm"
              href={SUPPORT_URLS.msyncRepo}
              target="_blank"
              rel="noopener noreferrer"
            >
              ★ glc-works/msync ↗
            </a>
            <a
              className="btn-ghost btn-sm"
              href={SUPPORT_URLS.mihonSyncRepo}
              target="_blank"
              rel="noopener noreferrer"
            >
              ★ glc-works/mihon-sync ↗
            </a>
            {SUPPORT_URLS.discord && (
              <a
                className="btn-ghost btn-sm"
                href={SUPPORT_URLS.discord}
                target="_blank"
                rel="noopener noreferrer"
              >
                Discord ↗
              </a>
            )}
          </div>
        </article>

        <article className="card">
          <h3>
            {isId ? "Lisensi Komersial (AGPL-3.0 Dual)" : "Commercial Licensing (AGPL-3.0 Dual)"}
          </h3>
          <p className="muted">
            {isId
              ? "Ingin menyematkan, melakukan white-label, atau menggunakan kode MSync untuk produk komersial tertutup? Hubungi GLC Works untuk lisensi komersial resmi."
              : "Need to embed, white-label, or deploy MSync inside a proprietary commercial product without AGPL-3.0 copyleft obligations? Contact GLC Works for a commercial license."}
          </p>
          <div className="btn-row" style={{ marginTop: 12 }}>
            <a
              className="btn-ghost btn-sm"
              href={SUPPORT_URLS.commercialSite}
              target="_blank"
              rel="noopener noreferrer"
            >
              {isId ? "Hubungi GLC Works (glcode.id) ↗" : "Contact GLC Works (glcode.id) ↗"}
            </a>
            <button type="button" className="btn-ghost btn-sm" onClick={onNavigateCreators}>
              {isId ? "Dukung Kreator Independen →" : "Support Indie Creators →"}
            </button>
          </div>
        </article>
      </div>

      <article className="card">
        <h3>{isId ? "Apresiasi Proyek Upstream" : "Upstream Project Credit"}</h3>
        <p className="muted">
          {isId
            ? "Mihon Sync dibangun di atas fondasi open-source Mihon. Jika kamu juga ingin mendukung tim upstream Mihon secara terpisah, kunjungi situs resminya."
            : "Mihon Sync is built on top of the open-source Mihon project. If you would also like to support the upstream Mihon team separately, visit their official site."}
        </p>
        <div className="btn-row" style={{ marginTop: 10 }}>
          <a
            className="btn-ghost btn-sm"
            href={SUPPORT_URLS.upstreamMihon}
            target="_blank"
            rel="noopener noreferrer"
          >
            mihon.app ↗
          </a>
        </div>
      </article>
    </section>
  );
}
