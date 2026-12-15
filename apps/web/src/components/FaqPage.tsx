import {
  Accordion,
  AccordionHeader,
  AccordionItem,
  AccordionPanel,
  AccordionTrigger,
} from "@ui-sdk/react/accordion";
import type { Lang } from "../lib/i18n";
import { WEB_READER_URL } from "../lib/releases";

interface FaqPageProps {
  lang: Lang;
}

interface FaqItem {
  id: string;
  qId: string;
  aId: string;
  qEn: string;
  aEn: string;
}

const FAQ_ITEMS: FaqItem[] = [
  {
    id: "side-by-side",
    qId: "Apakah Mihon Sync bisa dipasang bersamaan dengan Mihon resmi?",
    aId: "Bisa. Mihon Sync memakai package ID id.glcode.mihonsync sehingga tidak menimpa Mihon resmi (app.mihon). Kamu bisa mengekspor cadangan .tachibk dari Mihon resmi dan memulihkannya langsung di Mihon Sync.",
    qEn: "Can Mihon Sync be installed alongside official Mihon?",
    aEn: "Yes. Mihon Sync uses package ID id.glcode.mihonsync so it installs cleanly side-by-side with official Mihon (app.mihon). Export a .tachibk backup from official Mihon and restore it directly in Mihon Sync.",
  },
  {
    id: "copyright-hosting",
    qId: "Apakah msync.glcode.id menghosting manga pihak ketiga atau berafiliasi dengan repo ekstensi?",
    aId: "Tidak sama sekali. Kami tidak menghosting manga komersial pihak ketiga dan tidak menyediakan, merekomendasikan, maupun berafiliasi dengan repositori ekstensi pihak ketiga mana pun. Halaman Community hanya menyimpan metadata katalog (judul, sinopsis, indeks nomor/judul chapter, rating, dan diskusi teks). Satu-satunya gambar komik yang dihosting adalah karya orisinal yang diunggah langsung oleh pemegang hak ciptanya di MSync Creators — lengkap dengan mekanisme pelaporan & takedown DMCA otomatis.",
    qEn: "Does msync.glcode.id host third-party manga or affiliate with external extension repositories?",
    aEn: "No. We never host third-party commercial manga and do not provide, endorse, or affiliate with any external extension repositories. The Community hub stores catalog metadata only (titles, synopses, chapter number/title index, ratings, and text discussions). The only comic images hosted are original works uploaded directly by their rights holders on MSync Creators, protected by automated DMCA reporting and takedown.",
  },
  {
    id: "byor-extensions",
    qId: "Bagaimana cara kerja sumber bacaan & Bring Your Own Repo (BYOR)?",
    aId: "MSync dan Mihon Sync tidak menyertakan sumber konten bawaan selain karya orisinal MSync Creators dan berkas lokal (.cbz/.cbr). Pengguna bebas menghubungkan server pribadi (Suwayomi/Komga), mengimpor plugin portabel (.msync-src.json) buatan sendiri, atau menambahkan URL repositori pihak ketiga secara mandiri langsung di perangkat masing-masing.",
    qEn: "How do reading sources and Bring Your Own Repo (BYOR) work?",
    aEn: "MSync and Mihon Sync ship with zero bundled third-party content sources beyond original MSync Creators works and local archives (.cbz/.cbr). Users may connect their own self-hosted servers (Suwayomi/Komga), import custom portable plugins (.msync-src.json), or add external repositories independently on their own device.",
  },
  {
    id: "ios-pwa",
    qId: "Bagaimana cara pakai di iPhone / iPad (iOS / iPadOS)?",
    aId: "Kami tidak merilis aplikasi berbayar di Apple App Store. Akses resmi iOS & Browser adalah MSync Web Reader (PWA) di https://msync-app.glcode.id/ — buka di Safari, ketuk Share, lalu pilih Add to Home Screen.",
    qEn: "How do I use MSync on iPhone / iPad (iOS / iPadOS)?",
    aEn: "We do not publish any paid app on the Apple App Store. Official iOS & browser access is MSync Web Reader (PWA) at https://msync-app.glcode.id/ — open it in Safari, tap Share, and choose Add to Home Screen.",
  },
  {
    id: "apk-variants",
    qId: "Apa bedanya varian APK standard, clean, dan nogms?",
    aId: "standard cocok untuk mayoritas pengguna Android dengan Crashlytics opsional (bisa dimatikan). clean bebas Firebase & telemetri. nogms bebas Google Play Services dan Firebase, cocok untuk GrapheneOS, LineageOS tanpa GApps, atau perangkat Huawei.",
    qEn: "What is the difference between standard, clean, and nogms APKs?",
    aEn: "standard targets most Android devices with optional toggleable Crashlytics. clean removes Firebase & telemetry completely. nogms removes both Google Play Services and Firebase for GrapheneOS, de-Googled LineageOS, and Huawei devices.",
  },
  {
    id: "zero-server-sync",
    qId: "Kenapa sinkronisasi tidak butuh server khusus?",
    aId: "Setiap perangkat hanya menulis file delta terkompresi (< 2 KB) ke foldernya sendiri (devices/<device_id>/) di GLC Drive, WebDAV, atau S3/R2 milikmu. Karena setiap perangkat hanya menulis ke foldernya sendiri, tidak terjadi write-race dan tidak perlu server sync terpusat.",
    qEn: "How does multi-device sync work without a central sync server?",
    aEn: "Each device only writes compressed delta files (< 2 KB) to its own folder (devices/<device_id>/) on your GLC Drive, WebDAV, or S3/R2 storage. Because peers never overwrite each other's files, there are no write races and no central sync server is needed.",
  },
  {
    id: "private-vault",
    qId: "Apakah isi Private Vault atau akun login sumber pihak ketiga dikirim ke server?",
    aId: "Tidak pernah. Profil Private Vault & konten NSFW terisolasi fail-closed dan diblokir dari katalog publik. Kredensial login sumber pihak ketiga (cookie/token) juga disimpan 100% lokal di perangkatmu dan hanya dikirim ke host HTTPS resmi milik sumber tersebut.",
    qEn: "Are Private Vault entries or third-party source logins ever sent to our servers?",
    aEn: "Never. Private Vault profiles and NSFW entries are fail-closed isolated and blocked from the public catalog. Any third-party source login credentials (cookies/tokens) stay 100% local on your device and are sent strictly to that source's declared HTTPS hosts.",
  },
];

export function FaqPage({ lang }: FaqPageProps) {
  const isId = lang === "id";
  return (
    <section className="panel" id="faq">
      <p className="kicker">FREQUENTLY ASKED QUESTIONS &amp; COPYRIGHT POLICY</p>
      <h2>{isId ? "Pertanyaan yang Sering Diajukan" : "Frequently Asked Questions"}</h2>

      <Accordion
        multiple
        defaultValue={["side-by-side", "copyright-hosting"]}
        className="faq-list"
      >
        {FAQ_ITEMS.map((item) => (
          <AccordionItem key={item.id} value={item.id} className="faq-item">
            <AccordionHeader className="faq-header">
              <AccordionTrigger
                className={(s) => (s.open ? "faq-trigger open" : "faq-trigger")}
              >
                <span>{isId ? item.qId : item.qEn}</span>
                <span className="faq-chevron" aria-hidden="true">
                  +
                </span>
              </AccordionTrigger>
            </AccordionHeader>
            <AccordionPanel className="faq-panel">
              <p className="muted">{isId ? item.aId : item.aEn}</p>
            </AccordionPanel>
          </AccordionItem>
        ))}
      </Accordion>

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
          {isId ? "Laporkan Bug / DMCA di GitHub ↗" : "Report Issue / DMCA on GitHub ↗"}
        </a>
      </div>
    </section>
  );
}
