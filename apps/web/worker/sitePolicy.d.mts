export const SITE_ORIGIN: string;
export const DEFAULT_API_ORIGIN: string;
export const OG_IMAGE_ID: string;
export const OG_IMAGE_EN: string;
export const INDEX_ROBOTS: string;
export const NOINDEX_ROBOTS: string;
export const CONTENT_SECURITY_POLICY: string;
export const SECURITY_HEADERS: Record<string, string>;
export const PUBLIC_STATIC_ROUTES: ReadonlyArray<{
  page:
    | "download"
    | "docs"
    | "faq"
    | "lists"
    | "creators"
    | "plugin-builder"
    | "changelogs"
    | "support"
    | "privacy";
  path: string;
  label: string;
}>;
