export interface InspectedPlugin {
  pluginId: string;
  name: string;
  lang: string;
  version: string;
  kind: string;
  isNsfw: boolean;
  allowedHosts: string[];
  hasSha256: boolean;
  pluginUrl?: string;
  authType?: string;
  authLoginUrl?: string;
}

export interface InspectedRepo {
  mode: "repo" | "bundle";
  repoName: string;
  repoId?: string;
  website?: string;
  indexUrl?: string;
  signingKeyHex?: string;
  hasEd25519Signature: boolean;
  updatedAtMs?: number;
  plugins: InspectedPlugin[];
}

function asStringArray(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return val.map((v) => String(v || "").trim()).filter(Boolean);
}

function parseSingleBundle(raw: Record<string, unknown>): InspectedPlugin | null {
  const manifest = (
    raw.manifest && typeof raw.manifest === "object" ? raw.manifest : raw
  ) as Record<string, unknown>;
  const pluginId = String(manifest.pluginId || raw.pluginId || "").trim();
  const name = String(manifest.name || raw.name || "").trim();
  if (!pluginId && !name) return null;
  const auth =
    manifest.auth && typeof manifest.auth === "object"
      ? (manifest.auth as Record<string, unknown>)
      : raw.auth && typeof raw.auth === "object"
        ? (raw.auth as Record<string, unknown>)
        : null;
  return {
    pluginId: pluginId || name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    name: name || pluginId,
    lang: String(manifest.lang || raw.lang || "all").toLowerCase(),
    version: String(manifest.version || raw.version || "1.0.0"),
    kind: String(raw.kind || manifest.kind || "declarative_html"),
    isNsfw: Boolean(manifest.isNsfw ?? raw.isNsfw),
    allowedHosts: asStringArray(manifest.allowedHosts ?? raw.allowedHosts),
    hasSha256: Boolean(raw.sha256Hex && String(raw.sha256Hex).trim().length >= 32),
    pluginUrl: typeof raw.pluginUrl === "string" ? raw.pluginUrl : undefined,
    authType: typeof auth?.type === "string" && auth.type !== "none" ? auth.type : undefined,
    authLoginUrl: typeof auth?.loginUrl === "string" ? auth.loginUrl : undefined,
  };
}

/**
 * Client-side parser & security inspector for BYOR signed repositories (`index.json`)
 * or standalone `.msync-src.json` plugin bundles. Never transmits URLs to msync-api.
 */
export function inspectRepoOrBundleJson(rawJson: unknown, sourceUrl?: string): InspectedRepo {
  if (!rawJson || typeof rawJson !== "object") {
    throw new Error(
      "Invalid JSON document — expected a signed index.json or .msync-src.json bundle.",
    );
  }
  const obj = rawJson as Record<string, unknown>;

  // Signed Komikumo repo envelope: { signingKeyHex, signatureHex, index: { name, plugins: [...] } }
  const innerIndex =
    obj.index && typeof obj.index === "object" ? (obj.index as Record<string, unknown>) : obj;

  if (Array.isArray(innerIndex.plugins)) {
    const signingKeyHex =
      typeof obj.signingKeyHex === "string" && obj.signingKeyHex.trim()
        ? obj.signingKeyHex.trim()
        : undefined;
    const signatureHex =
      typeof obj.signatureHex === "string" && obj.signatureHex.trim()
        ? obj.signatureHex.trim()
        : undefined;

    const plugins: InspectedPlugin[] = [];
    for (const entry of innerIndex.plugins) {
      if (!entry || typeof entry !== "object") continue;
      const parsed = parseSingleBundle(entry as Record<string, unknown>);
      if (parsed) plugins.push(parsed);
    }

    return {
      mode: "repo",
      repoName: String(innerIndex.name || innerIndex.repoId || "Community Plugin Repo"),
      repoId: typeof innerIndex.repoId === "string" ? innerIndex.repoId : undefined,
      website: typeof innerIndex.website === "string" ? innerIndex.website : undefined,
      indexUrl: sourceUrl,
      signingKeyHex,
      hasEd25519Signature: Boolean(signingKeyHex && signatureHex && signatureHex.length >= 64),
      updatedAtMs: typeof innerIndex.updatedAtMs === "number" ? innerIndex.updatedAtMs : undefined,
      plugins,
    };
  }

  // Standalone .msync-src.json bundle
  const single = parseSingleBundle(obj);
  if (single) {
    return {
      mode: "bundle",
      repoName: single.name,
      indexUrl: sourceUrl,
      hasEd25519Signature: false,
      plugins: [single],
    };
  }

  throw new Error(
    "Unrecognized JSON format. Paste a signed Komikumo repository index.json URL or upload a .msync-src.json file.",
  );
}

export function buildMsyncAddRepoUrl(
  webReaderUrl: string,
  indexUrl: string,
  signingKeyHex?: string,
): string {
  const base = webReaderUrl.replace(/\/+$/, "");
  const params = new URLSearchParams();
  params.set("addRepo", indexUrl.trim());
  if (signingKeyHex && signingKeyHex.trim()) {
    params.set("key", signingKeyHex.trim());
  }
  return `${base}/?${params.toString()}`;
}
