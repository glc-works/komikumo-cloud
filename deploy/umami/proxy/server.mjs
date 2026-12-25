import crypto from "node:crypto";
import http from "node:http";

const SESSION_COOKIE = "glc_umami_session";
const TX_COOKIE = "glc_umami_tx";
const SESSION_TTL_SEC = 8 * 3600;
const TX_TTL_SEC = 600;

export function base64url(buf) {
  return Buffer.from(buf)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

export function pkceChallenge(verifier) {
  return base64url(crypto.createHash("sha256").update(verifier).digest());
}

export function signPayload(payloadObj, secret) {
  const body = base64url(JSON.stringify(payloadObj));
  const sig = base64url(crypto.createHmac("sha256", secret).update(body).digest());
  return `${body}.${sig}`;
}

export function verifyPayload(token, secret, nowMs = Date.now()) {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = base64url(crypto.createHmac("sha256", secret).update(body).digest());
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (typeof parsed.exp !== "number" || parsed.exp * 1000 <= nowMs) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  }
  return out;
}

export function isPublicAnalyticsRoute(method, pathname) {
  if (method === "GET" && (pathname === "/script.js" || pathname === "/api/heartbeat")) {
    return true;
  }
  if ((method === "POST" || method === "OPTIONS") && pathname === "/api/send") {
    return true;
  }
  return false;
}

/** Read-only reports the Komikumo admin page may fetch with the static stats token. */
export function isStatsRoute(method, pathname) {
  return (
    method === "GET" &&
    /^\/api\/websites\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\/(stats|metrics)$/.test(pathname)
  );
}

export function hasStatsToken(authorization, statsToken) {
  if (!statsToken) return false;
  // Compare digests so neither the content nor the length of the token leaks through timing.
  const digest = (value) => crypto.createHash("sha256").update(value).digest();
  return crypto.timingSafeEqual(digest(authorization || ""), digest(`Bearer ${statsToken}`));
}

export function isEmailAllowed(email, allowedEmails, allowedDomains) {
  const norm = (email || "").trim().toLowerCase();
  if (!norm || !norm.includes("@")) return false;
  // Fail closed if neither allowlist is configured.
  if (allowedEmails.size === 0 && allowedDomains.size === 0) return false;
  if (allowedEmails.has(norm)) return true;
  const domain = norm.split("@")[1];
  return Boolean(domain && allowedDomains.has(domain));
}

function cookieFlags(isHttps, maxAgeSec) {
  const parts = [`Path=/`, `HttpOnly`, `SameSite=Lax`, `Max-Age=${maxAgeSec}`];
  if (isHttps) parts.push("Secure");
  return parts.join("; ");
}

function loadConfig(env = process.env) {
  const publicBaseUrl = (env.PUBLIC_BASE_URL || "http://localhost:8080").replace(/\/+$/, "");
  const oidcIssuer = (env.GLC_OIDC_ISSUER || "https://account.glcode.id").replace(/\/+$/, "");
  const allowedEmails = new Set(
    (env.ALLOWED_EMAILS || "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
  const allowedDomains = new Set(
    (env.ALLOWED_DOMAINS || "")
      .split(",")
      .map((s) => s.trim().toLowerCase().replace(/^@/, ""))
      .filter(Boolean),
  );
  return {
    port: Number(env.PORT || 8080),
    umamiUpstream: (env.UMAMI_UPSTREAM || "http://umami:3000").replace(/\/+$/, ""),
    publicBaseUrl,
    isHttps: publicBaseUrl.startsWith("https://"),
    oidcIssuer,
    clientId: (env.GLC_OIDC_CLIENT_ID || "").trim(),
    clientSecret: (env.GLC_OIDC_CLIENT_SECRET || "").trim(),
    sessionSecret: (env.SESSION_SECRET || "").trim(),
    allowedEmails,
    allowedDomains,
    umamiUser: (env.UMAMI_INTERNAL_USER || "admin").trim(),
    umamiPassword: env.UMAMI_INTERNAL_PASSWORD || "",
    statsToken: (env.STATS_TOKEN || "").trim(),
  };
}

async function readBody(req, maxBytes = 256 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) throw new Error("payload_too_large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function proxyToUmami(req, res, upstreamBase) {
  const targetUrl = `${upstreamBase}${req.url}`;
  const headers = {};
  for (const [k, v] of Object.entries(req.headers)) {
    const lk = k.toLowerCase();
    if (["host", "connection", "content-length", "cookie"].includes(lk)) continue;
    if (v !== undefined) headers[k] = v;
  }
  const hasBody = !["GET", "HEAD"].includes(req.method || "GET");
  const body = hasBody ? await readBody(req) : undefined;
  const upstreamResp = await fetch(targetUrl, {
    method: req.method,
    headers,
    body,
    redirect: "manual",
  });
  const outHeaders = {};
  upstreamResp.headers.forEach((val, key) => {
    const lk = key.toLowerCase();
    if (["transfer-encoding", "connection", "content-encoding"].includes(lk)) return;
    outHeaders[key] = val;
  });
  // Read the body first: a reply cut off midway must still become a 502, not a half-sent response.
  const buf = Buffer.from(await upstreamResp.arrayBuffer());
  res.writeHead(upstreamResp.status, outHeaders);
  res.end(buf);
}

// Every fresh Umami starts with this publicly documented account.
const UMAMI_FACTORY_LOGIN = { username: "admin", password: "umami" };

function postLogin(cfg, credentials) {
  return fetch(`${cfg.umamiUpstream}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(credentials),
  });
}

/**
 * Sign in with the configured account. When a fresh Umami rejects it, replace the factory
 * password with the configured one and sign in again, so nobody has to do that by hand.
 */
export async function loginToUmami(cfg) {
  const configured = { username: cfg.umamiUser, password: cfg.umamiPassword };
  const login = await postLogin(cfg, configured);
  if (login.status !== 401 || !cfg.umamiPassword || cfg.umamiUser !== UMAMI_FACTORY_LOGIN.username) {
    return login;
  }
  const factory = await postLogin(cfg, UMAMI_FACTORY_LOGIN);
  if (!factory.ok) return login;
  const { token } = await factory.json();
  await fetch(`${cfg.umamiUpstream}/api/me/password`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      currentPassword: UMAMI_FACTORY_LOGIN.password,
      newPassword: cfg.umamiPassword,
    }),
  });
  // Whether the change worked, or another request made it first, only this sign-in decides.
  return postLogin(cfg, configured);
}

function createStatsReader(cfg) {
  let umamiToken = null;
  return async function readStats(path) {
    for (let attempt = 0; ; attempt += 1) {
      if (!umamiToken) {
        const login = await loginToUmami(cfg);
        if (!login.ok) throw new Error("umami_login_failed");
        umamiToken = (await login.json()).token;
      }
      const resp = await fetch(`${cfg.umamiUpstream}${path}`, {
        headers: { accept: "application/json", authorization: `Bearer ${umamiToken}` },
      });
      if (resp.status !== 401 || attempt > 0) return resp;
      // The cached Umami session expired: sign in again once.
      umamiToken = null;
    }
  };
}

export function createProxyServer(customConfig = loadConfig()) {
  const cfg = customConfig;
  const readStats = createStatsReader(cfg);

  return http.createServer(async (req, res) => {
    try {
      const parsedUrl = new URL(req.url || "/", cfg.publicBaseUrl);
      const pathname = parsedUrl.pathname;
      const method = (req.method || "GET").toUpperCase();

      if (pathname === "/healthz") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ status: "ok", service: "umami-glc-oidc-proxy" }));
        return;
      }

      // 1. Public privacy-first telemetry collection routes pass straight through.
      if (isPublicAnalyticsRoute(method, pathname)) {
        await proxyToUmami(req, res, cfg.umamiUpstream);
        return;
      }

      // 2. Disable direct Umami password login from public clients.
      if (pathname === "/api/auth/login") {
        res.writeHead(403, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "Password login disabled; use GLC ID SSO." }));
        return;
      }

      // 3. OIDC sign-in start (PKCE S256).
      if (pathname === "/oidc/start" || pathname === "/login") {
        if (!cfg.clientId || !cfg.sessionSecret) {
          res.writeHead(503, { "content-type": "text/plain" });
          res.end("OIDC proxy is not configured.");
          return;
        }
        const verifier = base64url(crypto.randomBytes(32));
        const state = base64url(crypto.randomBytes(24));
        const txToken = signPayload(
          { verifier, state, exp: Math.floor(Date.now() / 1000) + TX_TTL_SEC },
          cfg.sessionSecret,
        );
        const redirectUri = `${cfg.publicBaseUrl}/oidc/callback`;
        const authUrl = new URL(`${cfg.oidcIssuer}/oauth/authorize`);
        authUrl.searchParams.set("response_type", "code");
        authUrl.searchParams.set("client_id", cfg.clientId);
        authUrl.searchParams.set("redirect_uri", redirectUri);
        authUrl.searchParams.set("scope", "openid profile email");
        authUrl.searchParams.set("state", state);
        authUrl.searchParams.set("code_challenge", pkceChallenge(verifier));
        authUrl.searchParams.set("code_challenge_method", "S256");

        res.writeHead(302, {
          Location: authUrl.toString(),
          "Set-Cookie": `${TX_COOKIE}=${encodeURIComponent(txToken)}; ${cookieFlags(cfg.isHttps, TX_TTL_SEC)}`,
          "Cache-Control": "no-store",
        });
        res.end();
        return;
      }

      // 4. OIDC callback -> verify GLC ID userinfo + allowlist -> bootstrap Umami session.
      if (pathname === "/oidc/callback") {
        const cookies = parseCookies(req.headers.cookie);
        const tx = verifyPayload(cookies[TX_COOKIE], cfg.sessionSecret);
        const code = parsedUrl.searchParams.get("code");
        const state = parsedUrl.searchParams.get("state");
        if (!tx || !code || !state || state !== tx.state) {
          res.writeHead(400, { "content-type": "text/plain" });
          res.end("Invalid or expired OIDC state.");
          return;
        }

        const form = new URLSearchParams({
          grant_type: "authorization_code",
          code,
          redirect_uri: `${cfg.publicBaseUrl}/oidc/callback`,
          client_id: cfg.clientId,
          code_verifier: tx.verifier,
        });
        if (cfg.clientSecret) {
          form.set("client_secret", cfg.clientSecret);
        }

        const tokenResp = await fetch(`${cfg.oidcIssuer}/oauth/token`, {
          method: "POST",
          headers: {
            "content-type": "application/x-www-form-urlencoded",
            accept: "application/json",
          },
          body: form.toString(),
        });
        if (!tokenResp.ok) {
          res.writeHead(401, { "content-type": "text/plain" });
          res.end("GLC ID token exchange failed.");
          return;
        }
        const tokenJson = await tokenResp.json();
        const accessToken = tokenJson.access_token;
        if (!accessToken) {
          res.writeHead(401, { "content-type": "text/plain" });
          res.end("Missing GLC ID access token.");
          return;
        }

        const userinfoResp = await fetch(`${cfg.oidcIssuer}/oauth/userinfo`, {
          headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
        });
        if (!userinfoResp.ok) {
          res.writeHead(401, { "content-type": "text/plain" });
          res.end("GLC ID userinfo verification failed.");
          return;
        }
        const userinfo = await userinfoResp.json();
        if (!isEmailAllowed(userinfo.email, cfg.allowedEmails, cfg.allowedDomains)) {
          res.writeHead(403, { "content-type": "text/plain" });
          res.end("Access denied: this GLC ID is not authorized for Umami Analytics.");
          return;
        }

        const umamiLogin = await loginToUmami(cfg);
        if (!umamiLogin.ok) {
          res.writeHead(502, { "content-type": "text/plain" });
          res.end("Failed to establish internal Umami session.");
          return;
        }
        const umamiJson = await umamiLogin.json();
        const umamiToken = umamiJson.token;
        if (!umamiToken) {
          res.writeHead(502, { "content-type": "text/plain" });
          res.end("Umami did not return a session token.");
          return;
        }

        const gwSession = signPayload(
          {
            sub: String(userinfo.sub || ""),
            email: String(userinfo.email || ""),
            exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SEC,
          },
          cfg.sessionSecret,
        );

        const safeTokenJson = JSON.stringify(umamiToken).replace(/</g, "\\u003c");
        res.writeHead(200, {
          "content-type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
          "Set-Cookie": [
            `${TX_COOKIE}=; ${cookieFlags(cfg.isHttps, 0)}`,
            `${SESSION_COOKIE}=${encodeURIComponent(gwSession)}; ${cookieFlags(cfg.isHttps, SESSION_TTL_SEC)}`,
          ],
        });
        res.end(
          `<!doctype html><meta charset="utf-8"><title>Signing in…</title><script>localStorage.setItem("umami.auth", JSON.stringify(${safeTokenJson}));location.replace("/");</script>`,
        );
        return;
      }

      if (pathname === "/oidc/logout") {
        res.writeHead(200, {
          "content-type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
          "Set-Cookie": `${SESSION_COOKIE}=; ${cookieFlags(cfg.isHttps, 0)}`,
        });
        res.end(
          `<!doctype html><meta charset="utf-8"><script>localStorage.removeItem("umami.auth");location.replace("/oidc/start");</script>`,
        );
        return;
      }

      // 5. Read-only website reports for the Komikumo API, authorized by a static token.
      if (
        isStatsRoute(method, pathname) &&
        hasStatsToken(req.headers.authorization, cfg.statsToken)
      ) {
        const stats = await readStats(`${pathname}${parsedUrl.search}`);
        const report = await stats.text();
        res.writeHead(stats.status, {
          "content-type": "application/json",
          "Cache-Control": "no-store",
        });
        res.end(report);
        return;
      }

      // 6. Require valid GLC ID gateway session for all dashboard & admin routes.
      const cookies = parseCookies(req.headers.cookie);
      const session = verifyPayload(cookies[SESSION_COOKIE], cfg.sessionSecret);
      if (!session) {
        if (pathname.startsWith("/api/")) {
          res.writeHead(401, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: "GLC ID authentication required." }));
        } else {
          res.writeHead(302, { Location: "/oidc/start", "Cache-Control": "no-store" });
          res.end();
        }
        return;
      }

      await proxyToUmami(req, res, cfg.umamiUpstream);
    } catch (err) {
      res.writeHead(502, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "Upstream proxy error", detail: err?.message || "unknown" }));
    }
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const cfg = loadConfig();
  const server = createProxyServer(cfg);
  server.listen(cfg.port, "0.0.0.0", () => {
    console.log(`umami-glc-oidc-proxy listening on http://0.0.0.0:${cfg.port}`);
  });
  // Take a fresh Umami off its factory password right away, not at the first dashboard visit.
  loginToUmami(cfg).then(
    (login) => {
      if (!login.ok) console.error(`Umami rejected UMAMI_INTERNAL_PASSWORD (HTTP ${login.status}).`);
    },
    (err) => console.error(`Umami sign-in check failed: ${err?.message || "unknown"}`),
  );
}
