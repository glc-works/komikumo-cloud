/**
 * Public-client OIDC PKCE (S256) browser helper for GLC Account sign-in.
 * Uses only public configuration (`VITE_GLC_OIDC_AUTHORITY` and `VITE_GLC_OIDC_CLIENT_ID`) —
 * never embeds client secrets in browser bundles.
 */

const STORAGE_TOKEN_KEY = "msync_cloud_access_token";
const STORAGE_VERIFIER_KEY = "msync_cloud_pkce_verifier";
const STORAGE_STATE_KEY = "msync_cloud_oidc_state";

export const OIDC_AUTHORITY = (
  import.meta.env.VITE_GLC_OIDC_AUTHORITY as string | undefined
)?.replace(/\/$/, "");
export const OIDC_CLIENT_ID = (
  import.meta.env.VITE_GLC_OIDC_CLIENT_ID as string | undefined
)?.trim();

export function isOidcConfigured(): boolean {
  return Boolean(OIDC_AUTHORITY && OIDC_CLIENT_ID);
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

export function clearSession(): void {
  sessionStorage.removeItem(STORAGE_TOKEN_KEY);
  sessionStorage.removeItem(STORAGE_VERIFIER_KEY);
  sessionStorage.removeItem(STORAGE_STATE_KEY);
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

const STORAGE_RETURN_PATH_KEY = "msync_cloud_oidc_return_path";

function canonicalRedirectUri(): string {
  return `${window.location.origin}/`;
}

export async function startOidcLogin(): Promise<void> {
  if (!OIDC_AUTHORITY || !OIDC_CLIENT_ID) {
    throw new Error("GLC OIDC is not configured for this deployment.");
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

  const redirectUri = canonicalRedirectUri();
  const params = new URLSearchParams({
    response_type: "code",
    client_id: OIDC_CLIENT_ID,
    redirect_uri: redirectUri,
    scope: "openid profile",
    code_challenge: challenge,
    code_challenge_method: "S256",
    state,
  });
  window.location.assign(`${OIDC_AUTHORITY}/oauth/authorize?${params.toString()}`);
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
