/**
 * Public-client OIDC PKCE (S256) browser helper for GLC Account sign-in.
 * Uses only public configuration (`VITE_GLC_OIDC_AUTHORITY` and `VITE_GLC_OIDC_CLIENT_ID`) —
 * never embeds client secrets in browser bundles.
 */

const STORAGE_TOKEN_KEY = "msync_cloud_access_token";
const STORAGE_PROFILE_KEY = "msync_cloud_user_profile";
const STORAGE_VERIFIER_KEY = "msync_cloud_pkce_verifier";
const STORAGE_STATE_KEY = "msync_cloud_oidc_state";
const STORAGE_RETURN_PATH_KEY = "msync_cloud_oidc_return_path";

export interface OidcUserProfile {
  sub?: string;
  name?: string;
  preferred_username?: string;
  email?: string;
}

export interface StartOidcLoginOptions {
  prompt?: "login" | "create" | "consent";
  /**
   * Opt-in to reuse whatever GLC ID session is already active in the browser without prompting.
   * Defaults to false (`prompt=login`) so multi-session browsers never silently sign into the wrong account.
   */
  useActiveSession?: boolean;
}

export const OIDC_AUTHORITY = (
  import.meta.env.VITE_GLC_OIDC_AUTHORITY as string | undefined
)?.replace(/\/$/, "");
export const OIDC_CLIENT_ID = (
  import.meta.env.VITE_GLC_OIDC_CLIENT_ID as string | undefined
)?.trim();

export function isOidcConfigured(): boolean {
  return Boolean(OIDC_AUTHORITY && OIDC_CLIENT_ID);
}

export function getOidcHostLabel(): string {
  if (!OIDC_AUTHORITY) return "account.glcode.id";
  try {
    return new URL(OIDC_AUTHORITY).host;
  } catch {
    return "account.glcode.id";
  }
}

export function getStoredToken(): string {
  return sessionStorage.getItem(STORAGE_TOKEN_KEY) || "";
}

export function setStoredToken(token: string): void {
  const clean = token.trim();
  if (clean) {
    sessionStorage.setItem(STORAGE_TOKEN_KEY, clean);
  } else {
    sessionStorage.removeItem(STORAGE_TOKEN_KEY);
  }
}

export function getStoredUserProfile(): OidcUserProfile | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_PROFILE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OidcUserProfile;
    if (parsed && typeof parsed === "object") return parsed;
  } catch {
    // ignore malformed storage
  }
  return null;
}

export function setStoredUserProfile(profile: OidcUserProfile | null): void {
  if (
    !profile ||
    (!profile.email && !profile.preferred_username && !profile.name && !profile.sub)
  ) {
    sessionStorage.removeItem(STORAGE_PROFILE_KEY);
    return;
  }
  try {
    sessionStorage.setItem(STORAGE_PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // ignore storage errors
  }
}

export function clearSession(): void {
  sessionStorage.removeItem(STORAGE_TOKEN_KEY);
  sessionStorage.removeItem(STORAGE_PROFILE_KEY);
  sessionStorage.removeItem(STORAGE_VERIFIER_KEY);
  sessionStorage.removeItem(STORAGE_STATE_KEY);
}

export function decodeJwtProfile(jwt?: string | null): OidcUserProfile | null {
  if (!jwt) return null;
  const parts = jwt.split(".");
  if (parts.length < 2) return null;
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const bytes = Uint8Array.from(atob(padded), (ch) => ch.charCodeAt(0));
    const decoded = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
    const profile: OidcUserProfile = {
      sub: typeof decoded.sub === "string" ? decoded.sub : undefined,
      name: typeof decoded.name === "string" ? decoded.name : undefined,
      preferred_username:
        typeof decoded.preferred_username === "string" ? decoded.preferred_username : undefined,
      email: typeof decoded.email === "string" ? decoded.email : undefined,
    };
    if (!profile.sub && !profile.name && !profile.preferred_username && !profile.email) {
      return null;
    }
    return profile;
  } catch {
    return null;
  }
}

export async function fetchOidcUserProfile(
  accessToken: string,
  signal?: AbortSignal,
): Promise<OidcUserProfile | null> {
  const clean = accessToken.trim();
  if (!clean || !OIDC_AUTHORITY) return null;
  try {
    const res = await fetch(`${OIDC_AUTHORITY}/oauth/userinfo`, {
      signal,
      headers: { Authorization: `Bearer ${clean}` },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Record<string, unknown>;
    const profile: OidcUserProfile = {
      sub: typeof data.sub === "string" ? data.sub : undefined,
      name: typeof data.name === "string" ? data.name : undefined,
      preferred_username:
        typeof data.preferred_username === "string" ? data.preferred_username : undefined,
      email: typeof data.email === "string" ? data.email : undefined,
    };
    if (profile.email || profile.preferred_username || profile.name || profile.sub) {
      setStoredUserProfile(profile);
      return profile;
    }
    return null;
  } catch {
    return null;
  }
}

export function formatAccountLabel(profile: OidcUserProfile | null): {
  shortLabel: string;
  displayName: string;
  secondary: string;
  initial: string;
} {
  const handle = profile?.preferred_username?.trim();
  const name = profile?.name?.trim();
  const email = profile?.email?.trim();

  const shortLabel = handle
    ? `@${handle.replace(/^@/, "")}`
    : name
      ? name
      : email
        ? email.split("@")[0]
        : "GL ID";
  const displayName = name || (handle ? `@${handle.replace(/^@/, "")}` : email || "GL ID");
  const secondary =
    email && email !== displayName
      ? email
      : handle && `@${handle.replace(/^@/, "")}` !== displayName
        ? `@${handle.replace(/^@/, "")}`
        : getOidcHostLabel();
  const initialSource = (name || handle || email || "G").replace(/^@/, "");
  const initial = (initialSource.charAt(0) || "G").toUpperCase();

  return { shortLabel, displayName, secondary, initial };
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function randomBase64Url(byteLen = 32): string {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

async function sha256Base64Url(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return base64UrlEncode(new Uint8Array(digest));
}

function canonicalRedirectUri(): string {
  return `${window.location.origin}/`;
}

export function buildOidcAuthorizeUrl({
  authority,
  clientId,
  redirectUri,
  challenge,
  state,
  options,
}: {
  authority: string;
  clientId: string;
  redirectUri: string;
  challenge: string;
  state: string;
  options?: StartOidcLoginOptions;
}): string {
  const params = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: "openid profile email",
    code_challenge: challenge,
    code_challenge_method: "S256",
    state,
  });
  const effectivePrompt = options?.prompt ?? (options?.useActiveSession ? undefined : "login");
  if (effectivePrompt) {
    params.set("prompt", effectivePrompt);
  }
  return `${authority.replace(/\/$/, "")}/oauth/authorize?${params.toString()}`;
}

export async function startOidcLogin(options?: StartOidcLoginOptions): Promise<void> {
  if (!OIDC_AUTHORITY || !OIDC_CLIENT_ID) {
    throw new Error("GL ID sign-in is not configured for this deployment.");
  }
  const verifier = randomBase64Url(48);
  const challenge = await sha256Base64Url(verifier);
  const state = randomBase64Url(24);
  sessionStorage.setItem(STORAGE_VERIFIER_KEY, verifier);
  sessionStorage.setItem(STORAGE_STATE_KEY, state);
  sessionStorage.setItem(
    STORAGE_RETURN_PATH_KEY,
    `${window.location.pathname}${window.location.hash}`,
  );

  const authorizeUrl = buildOidcAuthorizeUrl({
    authority: OIDC_AUTHORITY,
    clientId: OIDC_CLIENT_ID,
    redirectUri: canonicalRedirectUri(),
    challenge,
    state,
    options,
  });
  window.location.assign(authorizeUrl);
}

export async function completeOidcCallbackIfPresent(): Promise<string | null> {
  const url = new URL(window.location.href);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!code || !OIDC_AUTHORITY || !OIDC_CLIENT_ID) {
    return null;
  }
  const expectedState = sessionStorage.getItem(STORAGE_STATE_KEY);
  const verifier = sessionStorage.getItem(STORAGE_VERIFIER_KEY);
  const returnPath = sessionStorage.getItem(STORAGE_RETURN_PATH_KEY);
  if (!verifier || !expectedState || state !== expectedState) {
    sessionStorage.removeItem(STORAGE_VERIFIER_KEY);
    sessionStorage.removeItem(STORAGE_STATE_KEY);
    sessionStorage.removeItem(STORAGE_RETURN_PATH_KEY);
    url.searchParams.delete("code");
    url.searchParams.delete("state");
    window.history.replaceState({}, document.title, url.toString());
    throw new Error("OIDC state mismatch — please try signing in again.");
  }

  const redirectUri = canonicalRedirectUri();
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: OIDC_CLIENT_ID,
    code,
    code_verifier: verifier,
    redirect_uri: redirectUri,
  });
  const res = await fetch(`${OIDC_AUTHORITY}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!res.ok) {
    throw new Error(`OIDC token exchange failed (HTTP ${res.status})`);
  }
  const payload = (await res.json()) as { access_token?: string; id_token?: string };
  const token = payload.access_token || payload.id_token || "";
  if (token) {
    setStoredToken(token);
    const decodedProfile =
      decodeJwtProfile(payload.id_token) || decodeJwtProfile(payload.access_token);
    if (decodedProfile) {
      setStoredUserProfile(decodedProfile);
    }
    if (payload.access_token) {
      await fetchOidcUserProfile(payload.access_token);
    }
  }
  sessionStorage.removeItem(STORAGE_VERIFIER_KEY);
  sessionStorage.removeItem(STORAGE_STATE_KEY);
  sessionStorage.removeItem(STORAGE_RETURN_PATH_KEY);
  url.searchParams.delete("code");
  url.searchParams.delete("state");
  const safeReturn =
    returnPath && returnPath.startsWith("/") && !returnPath.startsWith("//")
      ? returnPath
      : url.pathname;
  window.history.replaceState({}, document.title, safeReturn);
  return token || null;
}
