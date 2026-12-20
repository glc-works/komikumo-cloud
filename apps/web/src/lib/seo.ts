import { FAQ_ITEMS } from "./faqData.ts";
import type { Lang } from "./i18n.ts";
import { routeToPath, type PageRoute } from "./routing.ts";

export const SITE_ORIGIN = "https://msync.glcode.id";
const OG_IMAGE_ID = `${SITE_ORIGIN}/assets/og-card.png`;
const OG_IMAGE_EN = `${SITE_ORIGIN}/assets/og-card-en.png`;

export interface SeoWorkContext {
  workId: string;
  title: string;
  author?: string | null;
  synopsis?: string | null;
  coverUrl?: string | null;
  genres?: string[];
  avgRating?: number | null;
  ratingCount?: number;
}

export interface RouteSeoMetadata {
  title: string;
  description: string;
  canonicalUrl: string;
  robots: string;
  ogType: "website" | "article";
  ogLocale: string;
  ogImage: string;
  ogImageAlt: string;
  jsonLd: Record<string, unknown> | null;
}

function truncateDescription(text: string, maxLen = 160): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}

export function buildFaqJsonLd(lang: Lang): Record<string, unknown> {
  const isId = lang === "id";
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: FAQ_ITEMS.map((item) => ({
      "@type": "Question",
      name: isId ? item.qId : item.qEn,
      acceptedAnswer: {
        "@type": "Answer",
        text: isId ? item.aId : item.aEn,
      },
    })),
  };
}

export function buildWorkJsonLd(
  work: SeoWorkContext,
  canonicalUrl: string,
): Record<string, unknown> {
  const schema: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "CreativeWorkSeries",
    name: work.title,
    url: canonicalUrl,
    ...(work.author ? { author: { "@type": "Person", name: work.author } } : {}),
    ...(work.synopsis ? { description: truncateDescription(work.synopsis, 300) } : {}),
    ...(work.coverUrl && /^https:\/\//i.test(work.coverUrl) ? { image: work.coverUrl } : {}),
    ...(work.genres && work.genres.length > 0 ? { genre: work.genres } : {}),
  };
  if (
    typeof work.avgRating === "number" &&
    Number.isFinite(work.avgRating) &&
    work.avgRating > 0 &&
    typeof work.ratingCount === "number" &&
    work.ratingCount > 0
  ) {
    schema.aggregateRating = {
      "@type": "AggregateRating",
      ratingValue: Number(work.avgRating.toFixed(2)),
      bestRating: 5,
      worstRating: 1,
      ratingCount: work.ratingCount,
    };
  }
  return schema;
}

export interface SeoListContext {
  slug: string;
  title: string;
  description?: string | null;
  ownerHandle?: string | null;
  visibility?: string | null;
  isNsfw?: boolean;
  coverUrl?: string | null;
}

export function buildRouteSeo({
  page,
  lang,
  selectedWork = null,
  creatorSlug = null,
  listSlug = null,
  activeList = null,
}: {
  page: PageRoute;
  lang: Lang;
  selectedWork?: SeoWorkContext | null;
  creatorSlug?: string | null;
  listSlug?: string | null;
  activeList?: SeoListContext | null;
}): RouteSeoMetadata {
  const isId = lang === "id";
  const defaultOgImage = isId ? OG_IMAGE_ID : OG_IMAGE_EN;
  const defaultOgAlt = "MSync — Manga, Manhwa, Manhua Community Catalog & Multi-Device Sync";
  const ogLocale = isId ? "id_ID" : "en_US";
  const indexRobots = "index, follow, max-image-preview:large, max-snippet:-1";

  if (page === "lists" && (activeList || listSlug)) {
    const slug = activeList?.slug || listSlug || "";
    const canonicalUrl = `${SITE_ORIGIN}${routeToPath("lists", null, null, slug)}`;
    const isPrivateOrNsfw = Boolean(
      activeList?.isNsfw ||
      activeList?.visibility === "unlisted" ||
      activeList?.visibility === "private",
    );
    const title = activeList
      ? `${activeList.title} — ${isId ? "List MSync" : "MSync List"}`
      : isId
        ? "List Bacaan — MSync"
        : "Reading List — MSync";
    const fallbackDesc = activeList?.ownerHandle
      ? isId
        ? `List kurasi oleh @${activeList.ownerHandle} di MSync. Lihat daftar lengkapnya langsung tanpa perlu memasang source.`
        : `Curated reading list by @${activeList.ownerHandle} on MSync. Browse every title immediately with zero source setup.`
      : isId
        ? "List bacaan terkurasi di MSync. Buka dan simpan ke Pustakaku dalam satu klik."
        : "Curated reading list on MSync. Preview and save to My Library in one click.";
    const ogImage =
      !activeList?.isNsfw && activeList?.coverUrl && /^https:\/\//i.test(activeList.coverUrl)
        ? activeList.coverUrl
        : defaultOgImage;
    return {
      title,
      description: truncateDescription(activeList?.description || fallbackDesc),
      canonicalUrl,
      robots: isPrivateOrNsfw ? "noindex, nofollow" : indexRobots,
      ogType: "article",
      ogLocale,
      ogImage,
      ogImageAlt: title,
      jsonLd: null,
    };
  }

  if (page === "community" && selectedWork) {
    const canonicalUrl = `${SITE_ORIGIN}${routeToPath("community", selectedWork.workId)}`;
    const fallbackDesc = isId
      ? `Baca sinopsis, rating pembaca, dan diskusi per chapter untuk ${selectedWork.title} di katalog komunitas MSync.`
      : `Explore synopsis, reader ratings, and per-chapter discussions for ${selectedWork.title} on the MSync community catalog.`;
    const ogImage =
      selectedWork.coverUrl && /^https:\/\//i.test(selectedWork.coverUrl)
        ? selectedWork.coverUrl
        : defaultOgImage;
    return {
      title: `${selectedWork.title} — MSync`,
      description: truncateDescription(selectedWork.synopsis || fallbackDesc),
      canonicalUrl,
      robots: indexRobots,
      ogType: "article",
      ogLocale,
      ogImage,
      ogImageAlt: `${selectedWork.title} — MSync`,
      jsonLd: buildWorkJsonLd(selectedWork, canonicalUrl),
    };
  }

  const canonicalUrl = `${SITE_ORIGIN}${routeToPath(page, null, creatorSlug, listSlug)}`;

  switch (page) {
    case "download":
      return {
        title: isId
          ? "Unduh MSync — Android APK, Desktop & Web Reader PWA"
          : "Download MSync — Android APK, Desktop & Web Reader PWA",
        description: isId
          ? "Unduh MSync (berakar dari Mihon + Sync untuk Manga, Manhwa & Manhua) untuk Android (standard, clean, nogms), Windows, macOS, Linux, atau buka MSync Web Reader."
          : "Download MSync (born from Mihon + Sync for Manga, Manhwa & Manhua) for Android (standard, clean, nogms), Windows, macOS, Linux, or launch MSync Web Reader PWA.",
        canonicalUrl,
        robots: indexRobots,
        ogType: "website",
        ogLocale,
        ogImage: defaultOgImage,
        ogImageAlt: defaultOgAlt,
        jsonLd: null,
      };
    case "creators":
      return {
        title: creatorSlug
          ? `${creatorSlug} — MSync Creators`
          : isId
            ? "MSync Creators — Publikasi Komik, Manga & Manhwa Orisinal"
            : "MSync Creators — Publish Original Manga, Manhwa & Comics",
        description: isId
          ? "Temukan dan terbitkan karya manga, manhwa, dan webtoon orisinal langsung dari kreator di MSync Creators dengan lisensi jelas dan nol potongan iklan."
          : "Discover and publish original manga, manhwa, and webtoons directly from rights-holding creators on MSync Creators.",
        canonicalUrl,
        robots: indexRobots,
        ogType: "website",
        ogLocale,
        ogImage: defaultOgImage,
        ogImageAlt: defaultOgAlt,
        jsonLd: null,
      };
    case "docs":
      return {
        title: isId
          ? "Panduan Install & Sinkronisasi — MSync"
          : "Install & Multi-Device Sync Guide — MSync",
        description: isId
          ? "Panduan 5 langkah memasang MSync, migrasi backup .tachibk dari Mihon, sinkronisasi zero-server (GLC Drive, WebDAV, S3), dan Private Vault terenkripsi."
          : "5-step guide to install MSync, migrate .tachibk backups from Mihon, configure zero-server sync (GLC Drive, WebDAV, S3), and enable encrypted Private Vaults.",
        canonicalUrl,
        robots: indexRobots,
        ogType: "website",
        ogLocale,
        ogImage: defaultOgImage,
        ogImageAlt: defaultOgAlt,
        jsonLd: null,
      };
    case "faq":
      return {
        title: isId
          ? "FAQ & Asal Nama MSync — Pertanyaan Umum"
          : "FAQ & MSync Name Origin — Frequently Asked Questions",
        description: isId
          ? "Asal nama MSync (Mihon + Sync, M untuk Manga/Manhwa/Manhua), cara pasang side-by-side dengan Mihon, kebijakan hak cipta, BYOR, OPDS/WebDAV, dan Private Vault."
          : "Where the name MSync comes from (Mihon + Sync, M for Manga/Manhwa/Manhua), side-by-side install with Mihon, copyright policy, BYOR, OPDS/WebDAV, and Private Vaults.",
        canonicalUrl,
        robots: indexRobots,
        ogType: "website",
        ogLocale,
        ogImage: defaultOgImage,
        ogImageAlt: defaultOgAlt,
        jsonLd: buildFaqJsonLd(lang),
      };
    case "plugin-builder":
      return {
        title: isId
          ? "Plugin Builder Portabel (.msync-src.json) — MSync"
          : "Portable Plugin Builder (.msync-src.json) — MSync",
        description: isId
          ? "Buat dan uji plugin sumber non-APK portabel bertanda tangan Ed25519 untuk MSync di Android, Desktop, dan Web."
          : "Build and test Ed25519-signed portable non-APK source plugins for MSync across Android, Desktop, and Web.",
        canonicalUrl,
        robots: indexRobots,
        ogType: "website",
        ogLocale,
        ogImage: defaultOgImage,
        ogImageAlt: defaultOgAlt,
        jsonLd: null,
      };
    case "changelogs":
      return {
        title: isId ? "Catatan Rilis & Changelog — MSync" : "Release Notes & Changelogs — MSync",
        description: isId
          ? "Riwayat rilis terbaru MSync Android, Desktop, dan Web Reader PWA lengkap dengan perbaikan sinkronisasi, format terbuka, dan keamanan."
          : "Latest release notes for MSync Android, Desktop, and Web Reader PWA covering multi-device sync, open formats, and security updates.",
        canonicalUrl,
        robots: indexRobots,
        ogType: "website",
        ogLocale,
        ogImage: defaultOgImage,
        ogImageAlt: defaultOgAlt,
        jsonLd: null,
      };
    case "support":
      return {
        title: isId ? "Dukung MSync & GLC Works" : "Support MSync & GLC Works",
        description: isId
          ? "Dukung pengembangan open-source MSync dan infrastruktur katalog komunitas bebas iklan."
          : "Support open-source development of MSync and ad-free community catalog infrastructure.",
        canonicalUrl,
        robots: indexRobots,
        ogType: "website",
        ogLocale,
        ogImage: defaultOgImage,
        ogImageAlt: defaultOgAlt,
        jsonLd: null,
      };
    case "library":
      return {
        title: isId ? "Pustakaku — MSync" : "My Library — MSync",
        description: isId
          ? "Lacak status baca dan progres chapter pribadi milikmu di MSync."
          : "Track your personal reading status and chapter progress in MSync.",
        canonicalUrl,
        robots: "noindex, nofollow",
        ogType: "website",
        ogLocale,
        ogImage: defaultOgImage,
        ogImageAlt: defaultOgAlt,
        jsonLd: null,
      };
    case "lists":
      return {
        title: isId ? "List Bacaan Komunitas — MSync" : "Community Reading Lists — MSync",
        description: isId
          ? "Jelajahi playlist dan kategori bacaan publik dari komunitas MSync. Buka langsung tanpa perlu pasang source, atau simpan ke Pustakaku dalam 1 klik."
          : "Explore public reading playlists and shared categories from the MSync community. Preview titles instantly without installing sources, or clone them to your library in one click.",
        canonicalUrl,
        robots: indexRobots,
        ogType: "website",
        ogLocale,
        ogImage: defaultOgImage,
        ogImageAlt: defaultOgAlt,
        jsonLd: null,
      };
    case "community":
    default:
      return {
        title: isId
          ? "MSync — Baca & Sinkronkan Manga, Manhwa, Manhua Lintas Perangkat"
          : "MSync — Read & Sync Manga, Manhwa & Manhua Across Devices",
        description: isId
          ? "MSync (berakar dari Mihon + Sync untuk Manga, Manhwa & Manhua): katalog komunitas, rating dan diskusi per chapter, karya kreator orisinal, serta sinkronisasi baca zero-server di Android, Desktop, dan Web."
          : "MSync (from Mihon + Sync, and M for Manga, Manhwa & Manhua): open-source community catalog, chapter discussions, original creators, and zero-server reading sync across Android, Desktop, and Web.",
        canonicalUrl,
        robots: indexRobots,
        ogType: "website",
        ogLocale,
        ogImage: defaultOgImage,
        ogImageAlt: defaultOgAlt,
        jsonLd: null,
      };
  }
}

function upsertMeta(attr: "name" | "property", key: string, content: string): void {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

export function applyDocumentSeo(seo: RouteSeoMetadata): void {
  if (typeof document === "undefined") return;
  document.title = seo.title;
  upsertMeta("name", "description", seo.description);
  upsertMeta("name", "robots", seo.robots);
  upsertMeta("property", "og:title", seo.title);
  upsertMeta("property", "og:description", seo.description);
  upsertMeta("property", "og:type", seo.ogType);
  upsertMeta("property", "og:url", seo.canonicalUrl);
  upsertMeta("property", "og:locale", seo.ogLocale);
  upsertMeta("property", "og:image", seo.ogImage);
  upsertMeta("property", "og:image:alt", seo.ogImageAlt);
  upsertMeta("name", "twitter:title", seo.title);
  upsertMeta("name", "twitter:description", seo.description);
  upsertMeta("name", "twitter:image", seo.ogImage);
  upsertMeta("name", "twitter:image:alt", seo.ogImageAlt);

  let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!canonical) {
    canonical = document.createElement("link");
    canonical.setAttribute("rel", "canonical");
    document.head.appendChild(canonical);
  }
  canonical.setAttribute("href", seo.canonicalUrl);

  const scriptId = "msync-route-jsonld";
  const existing = document.getElementById(scriptId);
  if (seo.jsonLd) {
    const scriptEl =
      existing instanceof HTMLScriptElement ? existing : document.createElement("script");
    scriptEl.id = scriptId;
    scriptEl.type = "application/ld+json";
    scriptEl.textContent = JSON.stringify(seo.jsonLd);
    if (!existing) {
      document.head.appendChild(scriptEl);
    }
  } else if (existing) {
    existing.remove();
  }
}
