export interface SupportChannel {
  id: string;
  name: string;
  badge: string;
  url: string;
  descriptionId: string;
  descriptionEn: string;
  primary?: boolean;
}

function readEnvUrl(envValue: unknown, fallback = ""): string {
  const raw = typeof envValue === "string" && envValue.trim() ? envValue.trim() : fallback.trim();
  if (!raw) return "";
  return raw.startsWith("https://") ? raw : "";
}

/**
 * Central support & donation configuration for MSync (`msync.glcode.id/support`).
 *
 * Fill any URL here (or set `VITE_SUPPORT_*` in Cloudflare Pages) and it immediately appears
 * across the Web Hub, MSync apps, and Mihon Sync Support screen with zero APK rebuilds.
 */
export const SUPPORT_URLS = {
  saweria: readEnvUrl(import.meta.env.VITE_SUPPORT_SAWERIA_URL, ""),
  trakteer: readEnvUrl(import.meta.env.VITE_SUPPORT_TRAKTEER_URL, ""),
  patreon: readEnvUrl(import.meta.env.VITE_SUPPORT_PATREON_URL, ""),
  kofi: readEnvUrl(import.meta.env.VITE_SUPPORT_KOFI_URL, ""),
  githubSponsors: readEnvUrl(import.meta.env.VITE_SUPPORT_GITHUB_SPONSORS_URL, ""),
  discord: readEnvUrl(import.meta.env.VITE_SUPPORT_DISCORD_URL, ""),
  commercialSite: "https://glcode.id",
  msyncRepo: "https://github.com/glc-works/msync",
  mihonSyncRepo: "https://github.com/glc-works/mihon-sync",
  upstreamMihon: "https://mihon.app/",
} as const;

export function getActiveDonationChannels(): SupportChannel[] {
  const channels: SupportChannel[] = [];
  if (SUPPORT_URLS.saweria) {
    channels.push({
      id: "saweria",
      name: "Saweria",
      badge: "QRIS · OVO · GoPay · Dana",
      url: SUPPORT_URLS.saweria,
      descriptionId: "Dukungan cepat via QRIS dan e-wallet Indonesia tanpa perlu kartu kredit.",
      descriptionEn: "Instant support via Indonesian QRIS & e-wallets with zero card required.",
      primary: true,
    });
  }
  if (SUPPORT_URLS.trakteer) {
    channels.push({
      id: "trakteer",
      name: "Trakteer",
      badge: "QRIS · Bank · E-Wallet",
      url: SUPPORT_URLS.trakteer,
      descriptionId: "Traktir kopi atau dukung bulanan untuk operasional server katalog & sync.",
      descriptionEn: "One-time tip or monthly support for catalog & sync infrastructure.",
      primary: !SUPPORT_URLS.saweria,
    });
  }
  if (SUPPORT_URLS.patreon) {
    channels.push({
      id: "patreon",
      name: "Patreon",
      badge: "Monthly · Global",
      url: SUPPORT_URLS.patreon,
      descriptionId: "Langganan bulanan global untuk mendukung pengembangan jangka panjang MSync.",
      descriptionEn: "Global monthly patronage supporting long-term MSync development.",
    });
  }
  if (SUPPORT_URLS.kofi) {
    channels.push({
      id: "kofi",
      name: "Ko-fi",
      badge: "One-time · Global",
      url: SUPPORT_URLS.kofi,
      descriptionId: "Dukungan sekali bayar internasional lewat PayPal atau kartu.",
      descriptionEn: "International one-time tip via PayPal or card.",
    });
  }
  if (SUPPORT_URLS.githubSponsors) {
    channels.push({
      id: "github-sponsors",
      name: "GitHub Sponsors",
      badge: "Open Source",
      url: SUPPORT_URLS.githubSponsors,
      descriptionId: "Sponsor langsung organisasi open-source GLC Works di GitHub.",
      descriptionEn: "Sponsor the GLC Works open-source organization directly on GitHub.",
    });
  }
  return channels;
}
