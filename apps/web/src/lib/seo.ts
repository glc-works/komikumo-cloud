import { FAQ_ITEMS } from "./faqData.ts";
import type { Lang } from "./i18n.ts";
import { routeToPath, type PageRoute } from "./routing.ts";
import {
  DEFAULT_API_ORIGIN,
  INDEX_ROBOTS,
  NOINDEX_ROBOTS,
  OG_IMAGE_EN,
  OG_IMAGE_ID,
  SITE_ORIGIN,
} from "../../worker/sitePolicy.mjs";
import { cleanSynopsisForMeta } from "../../worker/synopsis.mjs";

export { SITE_ORIGIN };

export interface SeoWorkContext {
  workId: string;
  title: string;
  author?: string | null;
  synopsis?: string | null;
  coverUrl?: string | null;
  genres?: string[];
  avgRating?: number | null;
  ratingCount?: number;
  noindex?: boolean;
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

/** Mirrored covers arrive as API paths; search engines and link previews need the full address. */
function publicCoverUrl(coverUrl?: string | null): string | null {
  if (!coverUrl) return null;
  if (coverUrl.startsWith("/v1/")) return `${DEFAULT_API_ORIGIN}${coverUrl}`;
  return /^https:\/\//i.test(coverUrl) ? coverUrl : null;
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
  const coverUrl = publicCoverUrl(work.coverUrl);
  const synopsis = cleanSynopsisForMeta(work.synopsis);
  const schema: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "CreativeWorkSeries",
    name: work.title,
    url: canonicalUrl,
    ...(work.author ? { author: { "@type": "Person", name: work.author } } : {}),
    ...(synopsis ? { description: truncateDescription(synopsis, 300) } : {}),
    ...(coverUrl ? { image: coverUrl } : {}),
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
  const defaultOgAlt = "Komikumo — Manga, Manhwa, Manhua Community Catalog & Multi-Device Sync";
  const ogLocale = isId ? "id_ID" : "en_US";
  const indexRobots = INDEX_ROBOTS;
  const noindexRobots = NOINDEX_ROBOTS;

  if (page === "lists" && (activeList || listSlug)) {
    const slug = activeList?.slug || listSlug || "";
    const canonicalUrl = `${SITE_ORIGIN}${routeToPath("lists", null, null, slug)}`;
    const isPrivateOrNsfw = Boolean(
      activeList?.isNsfw ||
      activeList?.visibility === "unlisted" ||
      activeList?.visibility === "private",
    );
    const title = activeList
      ? `${activeList.title} — ${isId ? "List Komikumo" : "Komikumo List"}`
      : isId
        ? "List Bacaan — Komikumo"
        : "Reading List — Komikumo";
    const fallbackDesc = activeList?.ownerHandle
      ? isId
        ? `List kurasi oleh @${activeList.ownerHandle} di Komikumo. Lihat daftar lengkapnya langsung tanpa perlu memasang source.`
        : `Curated reading list by @${activeList.ownerHandle} on Komikumo. Browse every title immediately with zero source setup.`
      : isId
        ? "List bacaan terkurasi di Komikumo. Buka dan simpan ke Pustakaku dalam satu klik."
        : "Curated reading list on Komikumo. Preview and save to My Library in one click.";
    const ogImage = (!activeList?.isNsfw && publicCoverUrl(activeList?.coverUrl)) || defaultOgImage;
    return {
      title,
      description: truncateDescription(activeList?.description || fallbackDesc),
      canonicalUrl,
      robots: isPrivateOrNsfw ? noindexRobots : indexRobots,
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
      ? `Baca sinopsis, rating pembaca, dan diskusi per chapter untuk ${selectedWork.title} di katalog komunitas Komikumo.`
      : `Explore synopsis, reader ratings, and per-chapter discussions for ${selectedWork.title} on the Komikumo community catalog.`;
    const ogImage = publicCoverUrl(selectedWork.coverUrl) || defaultOgImage;
    return {
      title: `${selectedWork.title} — Komikumo`,
      description: truncateDescription(cleanSynopsisForMeta(selectedWork.synopsis) || fallbackDesc),
      canonicalUrl,
      robots: selectedWork.noindex ? noindexRobots : indexRobots,
      ogType: "article",
      ogLocale,
      ogImage,
      ogImageAlt: `${selectedWork.title} — Komikumo`,
      jsonLd: buildWorkJsonLd(selectedWork, canonicalUrl),
    };
  }

  const canonicalUrl = `${SITE_ORIGIN}${routeToPath(page, null, creatorSlug, listSlug)}`;

  switch (page) {
    case "download":
      return {
        title: isId
          ? "Unduh Komikumo — Android APK, Desktop & Web Reader PWA"
          : "Download Komikumo — Android APK, Desktop & Web Reader PWA",
        description: isId
          ? "Unduh Komikumo (sebelumnya MSync) untuk Android (standard, clean, nogms), Windows, macOS, Linux, atau buka Komikumo Web Reader untuk Manga, Manhwa & Manhua."
          : "Download Komikumo (formerly MSync) for Android (standard, clean, nogms), Windows, macOS, Linux, or launch Komikumo Web Reader PWA for Manga, Manhwa & Manhua.",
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
          ? `${creatorSlug} — Komikumo Creators`
          : isId
            ? "Komikumo Creators — Publikasi Komik, Manga & Manhwa Orisinal"
            : "Komikumo Creators — Publish Original Manga, Manhwa & Comics",
        description: isId
          ? "Temukan dan terbitkan karya manga, manhwa, dan webtoon orisinal langsung dari kreator di Komikumo Creators dengan lisensi jelas dan nol potongan iklan."
          : "Discover and publish original manga, manhwa, and webtoons directly from rights-holding creators on Komikumo Creators.",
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
          ? "Panduan Install & Sinkronisasi — Komikumo"
          : "Install & Multi-Device Sync Guide — Komikumo",
        description: isId
          ? "Panduan 5 langkah memasang Komikumo, migrasi backup .tachibk dari Mihon, sinkronisasi zero-server (GLC Drive, WebDAV, S3), dan Private Vault terenkripsi."
          : "5-step guide to install Komikumo, migrate .tachibk backups from Mihon, configure zero-server sync (GLC Drive, WebDAV, S3), and enable encrypted Private Vaults.",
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
          ? "FAQ & Asal Nama Komikumo — Pertanyaan Umum"
          : "FAQ & Komikumo Name Origin — Frequently Asked Questions",
        description: isId
          ? "Asal nama Komikumo (Komik + Kumo, sebelumnya MSync), cara pasang side-by-side dengan Mihon, kebijakan hak cipta, BYOR, OPDS/WebDAV, dan Private Vault."
          : "Where the name Komikumo comes from (Komik + Kumo, formerly MSync), side-by-side install with Mihon, copyright policy, BYOR, OPDS/WebDAV, and Private Vaults.",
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
          ? "Plugin Builder Portabel (.msync-src.json) — Komikumo"
          : "Portable Plugin Builder (.msync-src.json) — Komikumo",
        description: isId
          ? "Buat dan uji plugin sumber non-APK portabel bertanda tangan Ed25519 untuk Komikumo di Android, Desktop, dan Web."
          : "Build and test Ed25519-signed portable non-APK source plugins for Komikumo across Android, Desktop, and Web.",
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
        title: isId
          ? "Catatan Rilis & Changelog — Komikumo"
          : "Release Notes & Changelogs — Komikumo",
        description: isId
          ? "Riwayat rilis terbaru Komikumo Android, Desktop, dan Web Reader PWA lengkap dengan perbaikan sinkronisasi, format terbuka, dan keamanan."
          : "Latest release notes for Komikumo Android, Desktop, and Web Reader PWA covering multi-device sync, open formats, and security updates.",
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
        title: isId ? "Dukung Komikumo & GLC Works" : "Support Komikumo & GLC Works",
        description: isId
          ? "Dukung pengembangan open-source Komikumo dan infrastruktur katalog komunitas bebas iklan."
          : "Support open-source development of Komikumo and ad-free community catalog infrastructure.",
        canonicalUrl,
        robots: indexRobots,
        ogType: "website",
        ogLocale,
        ogImage: defaultOgImage,
        ogImageAlt: defaultOgAlt,
        jsonLd: null,
      };
    case "privacy":
      return {
        title: isId ? "Kebijakan Privasi — Komikumo" : "Privacy Policy — Komikumo",
        description: isId
          ? "Data apa yang dikirim situs komikumo.com serta aplikasi Android Komikumo stable dan nightly, untuk apa, dan cara mematikannya."
          : "What the komikumo.com site and the stable and nightly Komikumo Android apps send, why, and how to turn it off.",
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
        title: isId ? "Pustakaku — Komikumo" : "My Library — Komikumo",
        description: isId
          ? "Lacak status baca dan progres chapter pribadi milikmu di Komikumo."
          : "Track your personal reading status and chapter progress in Komikumo.",
        canonicalUrl,
        robots: noindexRobots,
        ogType: "website",
        ogLocale,
        ogImage: defaultOgImage,
        ogImageAlt: defaultOgAlt,
        jsonLd: null,
      };
    case "admin":
      return {
        title: "Admin — Komikumo",
        description: isId
          ? "Ringkasan komentar, unduhan, dan telemetri untuk admin Komikumo."
          : "Comment, download, and telemetry overview for Komikumo admins.",
        canonicalUrl,
        robots: noindexRobots,
        ogType: "website",
        ogLocale,
        ogImage: defaultOgImage,
        ogImageAlt: defaultOgAlt,
        jsonLd: null,
      };
    case "lists":
      return {
        title: isId ? "List Bacaan Komunitas — Komikumo" : "Community Reading Lists — Komikumo",
        description: isId
          ? "Jelajahi playlist dan kategori bacaan publik dari komunitas Komikumo. Buka langsung tanpa perlu pasang source, atau simpan ke Pustakaku dalam 1 klik."
          : "Explore public reading playlists and shared categories from the Komikumo community. Preview titles instantly without installing sources, or clone them to your library in one click.",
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
          ? "Komikumo — Baca & Sinkronkan Manga, Manhwa, Manhua Lintas Perangkat"
          : "Komikumo — Read & Sync Manga, Manhwa & Manhua Across Devices",
        description: isId
          ? "Komikumo (sebelumnya MSync): katalog komunitas Manga, Manhwa & Manhua, rating dan diskusi per chapter, karya kreator orisinal, serta sinkronisasi baca zero-server di Android, Desktop, dan Web."
          : "Komikumo (formerly MSync): open-source community catalog for Manga, Manhwa & Manhua, chapter discussions, original creators, and zero-server reading sync across Android, Desktop, and Web.",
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
