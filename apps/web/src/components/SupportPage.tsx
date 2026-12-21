import type { Lang } from "../lib/i18n";
import { getActiveDonationChannels, SUPPORT_URLS, UPSTREAM_MIHON_CHANNELS } from "../lib/support";

interface SupportPageProps {
  lang: Lang;
  onNavigateCreators: () => void;
}

export function SupportPage({ lang, onNavigateCreators }: SupportPageProps) {
  const isId = lang === "id";
  const channels = getActiveDonationChannels();

  return (
    <div className="page-stack">
      <section className="panel">
        <p className="kicker">{isId ? "DUKUNG MSYNC · GLC WORKS" : "SUPPORT MSYNC · GLC WORKS"}</p>
        <h2>
          {isId
            ? "Bantu Jaga Komikumo Tetap Gratis, Cepat & Bebas Iklan"
            : "Help Keep Komikumo Free, Fast & Ad-Free"}
        </h2>
        <p className="muted">
          {isId
            ? "Komikumo dikembangkan secara independen oleh GLC Works di bawah lisensi AGPL-3.0. Dukunganmu membantu biaya server katalog komunitas, sinkronisasi lintas perangkat, dan build otomatis Android & Desktop."
            : "Komikumo is independently built by GLC Works under AGPL-3.0. Your support funds community catalog hosting, cross-device sync infrastructure, and automated Android & Desktop builds."}
        </p>

        <div style={{ marginTop: 18 }}>
          <h3>{isId ? "Platform Dukungan & Donasi" : "Donation & Tip Platforms"}</h3>
          {channels.length > 0 ? (
            <div className="cards-2" style={{ marginTop: 12 }}>
              {channels.map((ch) => (
                <article key={ch.id} className={ch.primary ? "dl-card featured" : "dl-card"}>
                  <div className="pb-card-head">
                    <h3>{ch.name}</h3>
                    <span className="badge accent">{ch.badge}</span>
                  </div>
                  <p className="muted" style={{ margin: 0 }}>
                    {isId ? ch.descriptionId : ch.descriptionEn}
                  </p>
                  <div className="dl-actions" style={{ marginTop: 6 }}>
                    <a
                      className={ch.primary ? "btn-primary btn-sm" : "btn-secondary btn-sm"}
                      href={ch.url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {isId ? `Dukung via ${ch.name} ↗` : `Support on ${ch.name} ↗`}
                    </a>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <p className="muted" style={{ marginTop: 8 }}>
              {isId
                ? "Tautan donasi langsung (Saweria, Trakteer, Patreon, Ko-fi) sedang disiapkan dan akan otomatis muncul di halaman ini tanpa perlu update aplikasi. Sementara itu, kamu tetap bisa mendukung proyek lewat GitHub atau lisensi komersial di bawah."
                : "Direct tip channels (Saweria, Trakteer, Patreon, Ko-fi) are being finalized and will appear here automatically without needing an app update. In the meantime, you can support the project via GitHub or commercial licensing below."}
            </p>
          )}
        </div>
      </section>

      <section className="panel" id="support-mihon" aria-labelledby="support-mihon-heading">
        <p className="kicker">
          {isId
            ? "PROYEK UPSTREAM · YANG MEMBUAT SEMUA INI MUNGKIN"
            : "UPSTREAM PROJECT · THAT MADE THIS POSSIBLE"}
        </p>
        <h2 id="support-mihon-heading">
          {isId ? "Dukung Mihon Original" : "Support Original Mihon"}
        </h2>
        <p className="muted">
          {isId
            ? "Komikumo dan ekosistem ini ada berkat fondasi open-source luar biasa dari The Mihon Open Source Project. Komikumo adalah fork independen dari Mihon. Jika kamu ingin mengapresiasi dan mendukung langsung tim pengembang Mihon original, seluruh donasi di bawah ini langsung masuk 100% ke tim resmi Mihon (terpisah dari GLC Works)."
            : "Komikumo and this ecosystem exist thanks to the incredible open-source foundation built by The Mihon Open Source Project. Komikumo is an independent fork of Mihon. If you would like to support the original Mihon maintainers directly, every link below goes 100% to the official Mihon team (separate from GLC Works)."}
        </p>

        <div className="cards-2" style={{ marginTop: 14 }}>
          {UPSTREAM_MIHON_CHANNELS.map((ch) => (
            <article key={ch.id} className={ch.primary ? "dl-card featured" : "dl-card"}>
              <div className="pb-card-head">
                <h3>{ch.name}</h3>
                <span className="badge teal">{ch.badge}</span>
              </div>
              <p className="muted" style={{ margin: 0 }}>
                {isId ? ch.descriptionId : ch.descriptionEn}
              </p>
              <div className="dl-actions" style={{ marginTop: 6 }}>
                <a
                  className={ch.primary ? "btn-primary btn-sm" : "btn-secondary btn-sm"}
                  href={ch.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {isId ? `Dukung via ${ch.name} ↗` : `Support on ${ch.name} ↗`}
                </a>
              </div>
            </article>
          ))}
        </div>

        <div className="dl-actions" style={{ marginTop: 14 }}>
          <a
            className="btn-ghost btn-sm"
            href={SUPPORT_URLS.upstreamMihonRepo}
            target="_blank"
            rel="noopener noreferrer"
          >
            ★ mihonapp/mihon ↗
          </a>
          <a
            className="btn-ghost btn-sm"
            href={SUPPORT_URLS.upstreamMihon}
            target="_blank"
            rel="noopener noreferrer"
          >
            mihon.app ↗
          </a>
          <a
            className="btn-ghost btn-sm"
            href={SUPPORT_URLS.upstreamMihonDiscord}
            target="_blank"
            rel="noopener noreferrer"
          >
            {isId ? "Discord Resmi Mihon ↗" : "Official Mihon Discord ↗"}
          </a>
        </div>
      </section>

      <div className="cards-2">
        <article className="dl-card">
          <h3>{isId ? "Kontribusi & Bintang GitHub" : "Open Source & GitHub Stars"}</h3>
          <p className="muted" style={{ margin: 0 }}>
            {isId
              ? "Bantu proyek makin dikenal dengan memberi bintang di GitHub, melaporkan bug, atau membantu normalisasi katalog & terjemahan."
              : "Help the ecosystem grow by starring our repositories, reporting bugs, or contributing catalog metadata & translations."}
          </p>
          <div className="dl-actions" style={{ marginTop: 6 }}>
            <a
              className="btn-primary btn-sm"
              href={SUPPORT_URLS.msyncRepo}
              target="_blank"
              rel="noopener noreferrer"
            >
              ★ glc-works/komikumo ↗
            </a>
            <a
              className="btn-secondary btn-sm"
              href={SUPPORT_URLS.mihonSyncRepo}
              target="_blank"
              rel="noopener noreferrer"
            >
              ★ glc-works/komikumo-android ↗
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

        <article className="dl-card">
          <h3>
            {isId ? "Lisensi Komersial (AGPL-3.0 Dual)" : "Commercial Licensing (AGPL-3.0 Dual)"}
          </h3>
          <p className="muted" style={{ margin: 0 }}>
            {isId
              ? "Ingin menyematkan, melakukan white-label, atau menggunakan kode Komikumo untuk produk komersial tertutup? Hubungi GLC Works untuk lisensi komersial resmi."
              : "Need to embed, white-label, or deploy Komikumo inside a proprietary commercial product without AGPL-3.0 copyleft obligations? Contact GLC Works for a commercial license."}
          </p>
          <div className="dl-actions" style={{ marginTop: 6 }}>
            <a
              className="btn-secondary btn-sm"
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
    </div>
  );
}
