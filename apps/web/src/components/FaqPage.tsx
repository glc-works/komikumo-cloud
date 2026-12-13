import type { Lang } from "../lib/i18n";
import { WEB_READER_URL } from "../lib/releases";

interface FaqPageProps {
  lang: Lang;
}

interface FaqItem {
  qId: string;
  aId: string;
  qEn: string;
  aEn: string;
}

const FAQ_ITEMS: FaqItem[] = [
  {
    qId: "Apakah Mihon Sync bisa dipasang bersamaan dengan Mihon resmi?",
    aId: "Bisa. Mihon Sync memakai package ID id.glcode.mihonsync sehingga tidak menimpa Mihon resmi (app.mihon). Kamu bisa mengekspor cadangan .tachibk dari Mihon resmi dan memulihkannya langsung di Mihon Sync.",
    qEn: "Can Mihon Sync be installed alongside official Mihon?",
    aEn: "Yes. Mihon Sync uses package ID id.glcode.mihonsync so it installs cleanly side-by-side with official Mihon (app.mihon). Export a .tachibk backup from official Mihon and restore it directly in Mihon Sync.",
  },
  {
    qId: "Bagaimana cara pakai di iPhone / iPad (iOS / iPadOS)?",
    aId: "Kami tidak merilis aplikasi berbayar di Apple App Store. Akses resmi iOS & Browser adalah MSync Web Reader (PWA) di https://msync-app.glcode.id/ — buka di Safari, ketuk Share, lalu pilih Add to Home Screen.",
    qEn: "How do I use MSync on iPhone / iPad (iOS / iPadOS)?",
    aEn: "We do not publish any paid app on the Apple App Store. Official iOS & browser access is MSync Web Reader (PWA) at https://msync-app.glcode.id/ — open it in Safari, tap Share, and choose Add to Home Screen.",
  },
  {
    qId: "Apakah msync.glcode.id menghosting chapter atau file manga?",
    aId: "Tidak sama sekali. msync.glcode.id hanya menyimpan metadata katalog kanonik (judul, rating bintang, ulasan teks, dan komentar chapter) tanpa menghosting satu pun gambar chapter atau file berhak cipta.",
    qEn: "Does msync.glcode.id host chapters or copyrighted manga?",
    aEn: "No. msync.glcode.id only stores canonical catalog metadata (titles, star ratings, text reviews, and chapter discussions) and hosts zero chapter images or copyrighted media.",
  },
  {
    qId: "Apa bedanya varian APK standard, clean, dan nogms?",
    aId: "standard cocok untuk mayoritas pengguna Android dengan Crashlytics opsional (bisa dimatikan). clean bebas Firebase & telemetri. nogms bebas Google Play Services dan Firebase, cocok untuk GrapheneOS, LineageOS tanpa GApps, atau perangkat Huawei.",
    qEn: "What is the difference between standard, clean, and nogms APKs?",
    aEn: "standard targets most Android devices with optional toggleable Crashlytics. clean removes Firebase & telemetry completely. nogms removes both Google Play Services and Firebase for GrapheneOS, de-Googled LineageOS, and Huawei devices.",
  },
  {
    qId: "Kenapa sinkronisasi tidak butuh server khusus?",
    aId: "Setiap perangkat hanya menulis file delta terkompresi (< 2 KB) ke foldernya sendiri (devices/<device_id>/) di GLC Drive, WebDAV, atau S3/R2 milikmu. Karena setiap perangkat hanya menulis ke foldernya sendiri, tidak terjadi write-race dan tidak perlu server sync terpusat.",
    qEn: "How does multi-device sync work without a central sync server?",
    aEn: "Each device only writes compressed delta files (< 2 KB) to its own folder (devices/<device_id>/) on your GLC Drive, WebDAV, or S3/R2 storage. Because peers never overwrite each other's files, there are no write races and no central sync server is needed.",
  },
  {
    qId: "Apakah isi Private Vault ikut terkirim ke katalog komunitas?",
    aId: "Tidak pernah. Profil Private Vault & konten NSFW terisolasi secara fail-closed, dienkripsi lokal dengan MSE2 (AES-256-GCM), dan diblokir dari pengiriman ke katalog publik.",
    qEn: "Are Private Vault entries ever sent to the public community catalog?",
    aEn: "Never. Private Vault profiles and NSFW entries are fail-closed isolated, end-to-end encrypted locally with MSE2 (AES-256-GCM), and blocked from public catalog submission.",
  },
];

export function FaqPage({ lang }: FaqPageProps) {
  const isId = lang === "id";
  return (
    <section className="panel" id="faq">
      <p className="kicker">FREQUENTLY ASKED QUESTIONS</p>
      <h2>{isId ? "Pertanyaan yang Sering Diajukan" : "Frequently Asked Questions"}</h2>
      <div className="faq-list">
        {FAQ_ITEMS.map((item, idx) => (
          <details key={idx} className="faq-item" open={idx < 2}>
            <summary>{isId ? item.qId : item.qEn}</summary>
            <p className="muted">{isId ? item.aId : item.aEn}</p>
          </details>
        ))}
      </div>
      <div className="dl-actions" style={{ marginTop: "18px" }}>
        <a className="btn-primary" href={WEB_READER_URL} target="_blank" rel="noopener noreferrer">
          {isId ? "Buka MSync Web Reader (msync-app.glcode.id) ↗" : "Open MSync Web Reader (msync-app.glcode.id) ↗"}
        </a>
        <a
          className="btn-ghost"
          href="https://github.com/glc-works/mihon-sync/issues"
          target="_blank"
          rel="noopener noreferrer"
        >
          {isId ? "Laporkan Bug di GitHub ↗" : "Report an Issue on GitHub ↗"}
        </a>
      </div>
    </section>
  );
}
