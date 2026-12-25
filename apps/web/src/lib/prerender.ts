import { FAQ_ITEMS } from "./faqData.ts";
import { HELP_TOPICS } from "./helpTopics.ts";
import { PLUGIN_TEMPLATES } from "./pluginTemplates.ts";
import { PRIVACY_INTRO, PRIVACY_SECTIONS } from "./privacyPolicy.ts";
import { FALLBACK_MSYNC_RELEASES, FALLBACK_STABLE_FEED } from "./releases.ts";
import { type PageRoute, routeToPath } from "./routing.ts";
import { buildRouteSeo, type RouteSeoMetadata, SITE_ORIGIN } from "./seo.ts";

/** Public routes that get their own HTML file at build time, with the link text used for them. */
export const PRERENDERED_PAGES: ReadonlyArray<{ page: PageRoute; label: string }> = [
  { page: "download", label: "Unduh Komikumo" },
  { page: "docs", label: "Panduan" },
  { page: "faq", label: "FAQ" },
  { page: "lists", label: "List bacaan" },
  { page: "creators", label: "Komikumo Creators" },
  { page: "plugin-builder", label: "Plugin Builder" },
  { page: "changelogs", label: "Changelog" },
  { page: "support", label: "Dukung Komikumo" },
  { page: "privacy", label: "Kebijakan Privasi" },
];

const ROOT_MARKER = '<div id="root"></div>';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function section(heading: string, body: string): string {
  return `<section><h2>${escapeHtml(heading)}</h2><p>${escapeHtml(body)}</p></section>`;
}

function listSection(heading: string, intro: string, items: readonly string[]): string {
  const bullets = items.map((item) => `<li>${escapeHtml(item)}</li>`).join("");
  return `<section><h2>${escapeHtml(heading)}</h2><p>${escapeHtml(intro)}</p><ul>${bullets}</ul></section>`;
}

/** Text a crawler or link preview sees before React replaces the contents of #root. */
function staticBody(page: PageRoute, seo: RouteSeoMetadata): string {
  let details = "";
  if (page === "faq") {
    details = FAQ_ITEMS.map((item) => section(item.qId, item.aId)).join("");
  } else if (page === "docs") {
    details = HELP_TOPICS.map((topic) => section(topic.titleId, topic.summaryId)).join("");
  } else if (page === "privacy") {
    details =
      `<p>${escapeHtml(PRIVACY_INTRO.id)}</p>` +
      PRIVACY_SECTIONS.map(({ title, lead, paragraphs, points = [] }) =>
        section(
          title.id,
          [
            ...(lead ? [lead.id] : []),
            ...paragraphs.map((paragraph) => paragraph.id),
            ...points.map((point) => `${point.label.id}: ${point.text.id}`),
          ].join(" "),
        ),
      ).join("");
  } else if (page === "download") {
    details = [
      listSection(
        "Komikumo Android (Stable & Nightly)",
        `Rilis stabil terbaru ${FALLBACK_STABLE_FEED.tag_name} dapat dipasang berdampingan (side-by-side) dengan Mihon tanpa menimpa data lama, lengkap dengan dukungan Obtainium.`,
        [
          "Standard APK (arm64-v8a, armeabi-v7a, universal) — penuh fitur dengan dukungan ekstensi dan sinkronisasi.",
          "FOSS Clean & No-GMS APK — bebas Google Play Services untuk GrapheneOS, LineageOS, dan Huawei/HarmonyOS.",
          "Komikumo Nightly — build eksperimental harian berdampingan dengan versi Stable.",
        ],
      ),
      listSection(
        "Komikumo Desktop, Web Reader PWA & Komikumo Exp",
        `Ekosistem lintas perangkat (Exp ${FALLBACK_MSYNC_RELEASES.androidTag} & Desktop ${FALLBACK_MSYNC_RELEASES.desktopTag}) memakai mesin Rust msync-core yang sama dengan klien Android.`,
        [
          "Komikumo Web Reader PWA (app.komikumo.com) — langsung jalan di browser desktop, Android, dan iOS tanpa instalasi.",
          "Komikumo Desktop (Tauri v2) — installer native untuk Windows (.exe), macOS Apple Silicon (.dmg), dan Linux (.AppImage, .deb).",
          "Komikumo Exp Android — klien ringan lintas-platform dengan dukungan OPDS, WebDAV, RSS, CBZ/PDF, dan plugin portabel.",
        ],
      ),
    ].join("");
  } else if (page === "creators") {
    details = [
      section(
        "Publikasi Karya Orisinal Tanpa Potongan Iklan",
        "Komikumo Creators menyediakan ruang penerbitan khusus untuk komikus, penulis manga, manhwa, dan webtoon orisinal yang memegang hak cipta karyanya sendiri. Kreator mengendalikan lisensi, jadwal rilis chapter, dan tautan dukungan pembaca secara langsung.",
      ),
      listSection(
        "Keunggulan bagi Kreator & Pembaca",
        "Setiap seri orisinal di Komikumo Creators terintegrasi langsung dengan katalog komunitas dan pembaca lintas perangkat.",
        [
          "Kepemilikan hak cipta penuh oleh kreator dengan atribusi lisensi yang jelas di setiap judul.",
          "Nol iklan dan nol potongan komisi atas tautan dukungan pembaca milik kreator.",
          "Diskusi pembaca per chapter, rating komunitas, dan sinkronisasi progres baca di Android, Desktop, serta Web.",
        ],
      ),
    ].join("");
  } else if (page === "lists") {
    details = [
      section(
        "Kurasi Playlist & Koleksi Bacaan Komunitas",
        "Halaman List Bacaan menghimpun daftar rekomendasi manga, manhwa, dan manhua yang dikurasi langsung oleh pembaca Komikumo berdasarkan genre, tema, maupun urutan baca.",
      ),
      listSection(
        "Fitur List Komikumo",
        "Kelola dan bagikan koleksi bacaan tanpa mengharuskan penerima memasang ekstensi sumber terlebih dahulu.",
        [
          "Pratinjau sinopsis, skor rating, dan daftar judul secara instan langsung dari browser.",
          "Simpan atau kloning satu list bacaan ke Pustakaku dalam satu klik.",
          "Kontrol privasi fleksibel: publik di direktori, unlisted lewat tautan khusus, atau pribadi.",
        ],
      ),
    ].join("");
  } else if (page === "plugin-builder") {
    details = [
      section(
        "Format Plugin Sumber Portabel (.msync-src.json)",
        "Plugin Builder memungkinkan pengembang dan komunitas menyusun plugin sumber non-APK yang berjalan seragam di Komikumo Android, Desktop, dan Web Reader PWA, dengan verifikasi tanda tangan kriptografis Ed25519 serta checksum SHA-256.",
      ),
      listSection(
        "Template CMS & Parser yang Didukung",
        "Deteksi otomatis struktur situs atau pilih salah satu template deklaratif HTML/JSON yang tersedia.",
        PLUGIN_TEMPLATES.map((tpl) => `${tpl.label} (${tpl.kind}): ${tpl.summaryId}`),
      ),
    ].join("");
  } else if (page === "changelogs") {
    const entries = FALLBACK_STABLE_FEED.recent_releases ?? [
      {
        tag_name: FALLBACK_STABLE_FEED.tag_name,
        published_at: FALLBACK_STABLE_FEED.published_at,
        body: FALLBACK_STABLE_FEED.body,
      },
    ];
    details = entries
      .map((entry) => {
        const bullets = entry.body
          .split(/\r?\n/)
          .map((line) => line.replace(/^[-*•]\s*/, "").trim())
          .filter(Boolean);
        return listSection(
          `Komikumo ${entry.tag_name}`,
          `Dipublikasikan ${entry.published_at.slice(0, 10)}.`,
          bullets,
        );
      })
      .join("");
  } else if (page === "support") {
    details = [
      section(
        "Pengembangan Open-Source Independen (AGPL-3.0)",
        "Komikumo dikembangkan secara independen oleh GLC Works di bawah lisensi AGPL-3.0. Dukungan komunitas membantu membiayai infrastruktur katalog komunitas bebas iklan, layanan sinkronisasi, serta build rilis otomatis Android dan Desktop.",
      ),
      section(
        "Dukung Proyek Upstream Mihon",
        "Komikumo Android merupakan fork independen dari The Mihon Open Source Project. Pengguna juga dapat menyalurkan dukungan langsung 100% ke tim pengembang resmi Mihon melalui Patreon dan Open Collective Mihon.",
      ),
    ].join("");
  } else {
    details = [
      section(
        "Katalog Komunitas Manga, Manhwa & Manhua Tanpa Hosting Bajakan",
        "Komikumo Hub menghimpun metadata kanonis, peringkat pembaca, ulasan, dan diskusi per chapter untuk ribuan judul manga, manhwa, dan manhua. Komikumo tidak menyimpan atau menayangkan chapter berhak cipta pihak ketiga.",
      ),
      listSection(
        "Sinkronisasi Baca Zero-Server & Privasi Lokal",
        "Satu ekosistem open-source untuk melanjutkan bacaan secara mulus di Android, Windows, macOS, Linux, dan Web Reader PWA.",
        [
          "Sinkronisasi lintas perangkat langsung ke penyimpanan milik pengguna (GL Drive, WebDAV, atau S3/R2).",
          "Private Vault multi-profil terenkripsi end-to-end dengan Argon2id dan AES-256-GCM.",
          "Migrasi mulus dari backup .tachibk serta dukungan standar terbuka OPDS 1.2/2.0, WebDAV, RSS/Atom, CBZ, dan PDF.",
        ],
      ),
    ].join("");
  }
  const links = [
    `<li><a href="/">Katalog Komikumo</a></li>`,
    ...PRERENDERED_PAGES.map(
      ({ page: target, label }) =>
        `<li><a href="${routeToPath(target)}">${escapeHtml(label)}</a></li>`,
    ),
    `<li><a href="https://app.komikumo.com/">Komikumo Web Reader</a></li>`,
    `<li><a href="https://github.com/glc-works/komikumo-android">Komikumo Android di GitHub</a></li>`,
  ].join("");
  return (
    `<main style="max-width:720px;margin:0 auto;padding:24px">` +
    `<h1>${escapeHtml(seo.title)}</h1><p>${escapeHtml(seo.description)}</p>` +
    `${details}<nav aria-label="Komikumo"><ul>${links}</ul></nav></main>`
  );
}

function replaceOnce(html: string, pattern: RegExp, replacement: string, what: string): string {
  if (!pattern.test(html)) throw new Error(`prerender: ${what} not found in index.html`);
  return html.replace(pattern, () => replacement);
}

function setMeta(html: string, attr: "name" | "property", key: string, content: string): string {
  return replaceOnce(
    html,
    new RegExp(`<meta\\s+${attr}="${key}"\\s+content="[^"]*"\\s*/?>`),
    `<meta ${attr}="${key}" content="${escapeHtml(content)}" />`,
    `meta ${key}`,
  );
}

/**
 * The built index.html doubles as the fallback for every path without its own
 * file (/work/:id, /l/:slug), so it must not claim a canonical URL.
 */
export function renderHomeHtml(template: string): string {
  const seo = buildRouteSeo({ page: "community", lang: "id" });
  return replaceOnce(
    template,
    new RegExp(ROOT_MARKER),
    `<div id="root"><!--ssr-root-start-->${staticBody("community", seo)}<!--ssr-root-end--></div>`,
    "#root",
  );
}

export function renderRouteHtml(template: string, page: PageRoute): string {
  const seo = buildRouteSeo({ page, lang: "id" });
  let html = replaceOnce(
    template,
    /<title>[^<]*<\/title>/,
    `<title>${escapeHtml(seo.title)}</title>`,
    "title",
  );
  html = setMeta(html, "name", "description", seo.description);
  html = setMeta(html, "property", "og:title", seo.title);
  html = setMeta(html, "property", "og:description", seo.description);
  html = setMeta(html, "name", "twitter:title", seo.title);
  html = setMeta(html, "name", "twitter:description", seo.description);
  const canonical = escapeHtml(seo.canonicalUrl);
  const jsonLdTag = seo.jsonLd
    ? `    <script id="msync-route-jsonld" type="application/ld+json">${JSON.stringify(seo.jsonLd).replace(/</g, "\\u003c")}</script>\n`
    : "";
  html = replaceOnce(
    html,
    /<\/head>/,
    `  <link rel="canonical" href="${canonical}" />\n` +
      `    <meta property="og:url" content="${canonical}" />\n` +
      `${jsonLdTag}  </head>`,
    "</head>",
  );
  return replaceOnce(
    html,
    new RegExp(ROOT_MARKER),
    `<div id="root">${staticBody(page, seo)}</div>`,
    "#root",
  );
}

/** Output file name to HTML for every page written at build time. */
export function renderStaticPages(template: string): Map<string, string> {
  const files = new Map<string, string>([["index.html", renderHomeHtml(template)]]);
  for (const { page } of PRERENDERED_PAGES) {
    files.set(`${page}.html`, renderRouteHtml(template, page));
  }
  return files;
}

export function sitemapUrls(): string[] {
  return ["/", ...PRERENDERED_PAGES.map(({ page }) => routeToPath(page))].map(
    (path) => `${SITE_ORIGIN}${path}`,
  );
}
