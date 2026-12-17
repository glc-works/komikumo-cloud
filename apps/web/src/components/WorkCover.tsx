import { useLayoutEffect, useRef, useState } from "react";

const BLOCKED_HOTLINK_HOST_SUFFIXES = [
  "asurascans.com",
  "asuracomic.net",
  "asuratoon.com",
];

const FALLBACK_GRADIENTS = [
  "linear-gradient(145deg, #2b2f55 0%, #1b1e36 100%)",
  "linear-gradient(145deg, #27444b 0%, #16292e 100%)",
  "linear-gradient(145deg, #4a2d4c 0%, #2b1a2d 100%)",
  "linear-gradient(145deg, #3f3828 0%, #242016 100%)",
  "linear-gradient(145deg, #283f52 0%, #162430 100%)",
  "linear-gradient(145deg, #4b2d34 0%, #2a181d 100%)",
];

/**
 * Tracks cover URLs already decoded during this session so duplicate cards
 * (Trending + Top 10 + Catalog + Detail) and filter switches paint immediately
 * without re-fading or getting stuck behind an already-fired onLoad event.
 */
const LOADED_COVER_SRCS = new Set<string>();
const FAILED_COVER_SRCS = new Set<string>();

function hashTitle(title: string): number {
  let h = 2166136261;
  for (let i = 0; i < title.length; i += 1) {
    h ^= title.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function titleInitials(title: string): string {
  const words = title
    .replace(/[^a-zA-Z0-9\p{L}\s]+/gu, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return "M";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

export function resolveSafeCoverSrc(coverUrl?: string | null, apiBase = ""): string | null {
  const raw = (coverUrl || "").trim();
  if (!raw) return null;
  if (raw.startsWith("/v1/")) {
    return `${apiBase.replace(/\/+$/, "")}${raw}`;
  }
  if (raw.startsWith("/assets/")) {
    return raw;
  }
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:") return null;
    const host = parsed.hostname.toLowerCase();
    if (BLOCKED_HOTLINK_HOST_SUFFIXES.some((s) => host === s || host.endsWith(`.${s}`))) {
      return null;
    }
    return raw;
  } catch {
    return null;
  }
}

interface WorkCoverProps {
  title: string;
  coverUrl?: string | null;
  apiBase?: string;
  className: string;
  decorative?: boolean;
  eager?: boolean;
}

export function WorkCover({
  title,
  coverUrl,
  apiBase = "",
  className,
  decorative = true,
  eager = false,
}: WorkCoverProps) {
  const src = resolveSafeCoverSrc(coverUrl, apiBase);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [failedSrc, setFailedSrc] = useState<string | null>(() =>
    src && FAILED_COVER_SRCS.has(src) ? src : null,
  );
  const [loadedSrc, setLoadedSrc] = useState<string | null>(() =>
    src && LOADED_COVER_SRCS.has(src) ? src : null,
  );

  const failed = Boolean(src && (failedSrc === src || FAILED_COVER_SRCS.has(src)));
  const loaded = Boolean(src && (loadedSrc === src || LOADED_COVER_SRCS.has(src)));

  useLayoutEffect(() => {
    if (!src || failed) return;
    if (LOADED_COVER_SRCS.has(src)) {
      setLoadedSrc(src);
      return;
    }
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      LOADED_COVER_SRCS.add(src);
      setLoadedSrc(src);
    }
  }, [src, failed]);

  const gradient = FALLBACK_GRADIENTS[hashTitle(title) % FALLBACK_GRADIENTS.length];

  if (!src || failed) {
    return (
      <div
        className={`${className} work-cover-fallback`}
        style={{ background: gradient }}
        aria-hidden="true"
      >
        <span className="work-cover-fallback-initials">{titleInitials(title)}</span>
        <span className="work-cover-fallback-title">{title}</span>
      </div>
    );
  }

  return (
    <div
      className={`${className} cover-frame${loaded ? " is-loaded" : " is-loading"}`}
      style={{ background: gradient }}
    >
      <img
        ref={imgRef}
        className={loaded ? "cover-img loaded" : "cover-img"}
        src={src}
        alt={decorative ? "" : title}
        loading={eager || loaded ? "eager" : "lazy"}
        decoding="async"
        referrerPolicy="no-referrer"
        onLoad={() => {
          LOADED_COVER_SRCS.add(src);
          FAILED_COVER_SRCS.delete(src);
          setLoadedSrc(src);
        }}
        onError={() => {
          FAILED_COVER_SRCS.add(src);
          setFailedSrc(src);
        }}
      />
    </div>
  );
}
