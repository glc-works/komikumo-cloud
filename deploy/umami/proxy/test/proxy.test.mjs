import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";

import {
  createProxyServer,
  isEmailAllowed,
  isPublicAnalyticsRoute,
  isStatsRoute,
  loginToUmami,
  pkceChallenge,
  signPayload,
  verifyPayload,
} from "../server.mjs";

test("public analytics routes allow only script.js, /api/send, and /api/heartbeat", () => {
  assert.equal(isPublicAnalyticsRoute("GET", "/script.js"), true);
  assert.equal(isPublicAnalyticsRoute("POST", "/api/send"), true);
  assert.equal(isPublicAnalyticsRoute("OPTIONS", "/api/send"), true);
  assert.equal(isPublicAnalyticsRoute("GET", "/api/heartbeat"), true);
  assert.equal(isPublicAnalyticsRoute("GET", "/"), false);
  assert.equal(isPublicAnalyticsRoute("POST", "/api/auth/login"), false);
  assert.equal(isPublicAnalyticsRoute("GET", "/api/websites"), false);
});

test("email allowlist fails closed and honors exact emails and domains", () => {
  assert.equal(isEmailAllowed("admin@glcode.id", new Set(), new Set()), false);
  assert.equal(
    isEmailAllowed("admin@glcode.id", new Set(["admin@glcode.id"]), new Set()),
    true,
  );
  assert.equal(
    isEmailAllowed("other@glcode.id", new Set(), new Set(["glcode.id"])),
    true,
  );
  assert.equal(
    isEmailAllowed("intruder@evil.test", new Set(["admin@glcode.id"]), new Set(["glcode.id"])),
    false,
  );
});

test("signed gateway cookies reject tampering and expiry", () => {
  const secret = "super-secret-signing-key-for-tests";
  const valid = signPayload({ sub: "u1", exp: Math.floor(Date.now() / 1000) + 60 }, secret);
  assert.equal(verifyPayload(valid, secret)?.sub, "u1");
  assert.equal(verifyPayload(`${valid}x`, secret), null);

  const expired = signPayload({ sub: "u1", exp: Math.floor(Date.now() / 1000) - 5 }, secret);
  assert.equal(verifyPayload(expired, secret), null);
  assert.ok(pkceChallenge("verifier-123").length > 20);
});

test("proxy passes /api/send publicly, blocks /api/auth/login, and redirects dashboard to GLC OIDC", async () => {
  const upstream = http.createServer((req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ proxiedPath: req.url }));
  });
  await new Promise((resolve) => upstream.listen(0, "127.0.0.1", resolve));
  const upPort = upstream.address().port;

  const proxy = createProxyServer({
    port: 0,
    umamiUpstream: `http://127.0.0.1:${upPort}`,
    publicBaseUrl: "https://analytics.glcode.id",
    isHttps: true,
    oidcIssuer: "https://account.glcode.id",
    clientId: "umami-glc",
    clientSecret: "",
    sessionSecret: "test-session-secret-1234567890",
    allowedEmails: new Set(),
    allowedDomains: new Set(["glcode.id"]),
    umamiUser: "admin",
    umamiPassword: "secret",
  });
  await new Promise((resolve) => proxy.listen(0, "127.0.0.1", resolve));
  const proxyPort = proxy.address().port;

  try {
    // Public /api/send succeeds without login
    const sendResp = await fetch(`http://127.0.0.1:${proxyPort}/api/send`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "event", payload: { website: "w1", url: "/" } }),
    });
    assert.equal(sendResp.status, 200);
    const sendJson = await sendResp.json();
    assert.equal(sendJson.proxiedPath, "/api/send");

    // Password login endpoint is blocked
    const pwResp = await fetch(`http://127.0.0.1:${proxyPort}/api/auth/login`, {
      method: "POST",
      body: "{}",
    });
    assert.equal(pwResp.status, 403);

    // Unauthenticated dashboard redirects to /oidc/start
    const dashResp = await fetch(`http://127.0.0.1:${proxyPort}/`, { redirect: "manual" });
    assert.equal(dashResp.status, 302);
    assert.equal(dashResp.headers.get("location"), "/oidc/start");

    // /oidc/start redirects to account.glcode.id with PKCE S256
    const startResp = await fetch(`http://127.0.0.1:${proxyPort}/oidc/start`, {
      redirect: "manual",
    });
    assert.equal(startResp.status, 302);
    const loc = new URL(startResp.headers.get("location"));
    assert.equal(loc.origin, "https://account.glcode.id");
    assert.equal(loc.pathname, "/oauth/authorize");
    assert.equal(loc.searchParams.get("code_challenge_method"), "S256");
    assert.equal(loc.searchParams.get("client_id"), "umami-glc");
  } finally {
    proxy.close();
    upstream.close();
  }
});

test("stats token reads website reports only, and re-signs in when Umami's session expires", async () => {
  const site = "/api/websites/11111111-1111-4111-8111-111111111111";
  assert.equal(isStatsRoute("GET", `${site}/stats`), true);
  assert.equal(isStatsRoute("GET", `${site}/metrics`), true);
  assert.equal(isStatsRoute("DELETE", `${site}/stats`), false);
  assert.equal(isStatsRoute("GET", site), false);
  assert.equal(isStatsRoute("GET", "/api/websites/../users/stats"), false);

  let logins = 0;
  const upstream = http.createServer((req, res) => {
    const json = (status, body) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (req.url === "/api/auth/login") {
      logins += 1;
      return json(200, { token: `session-${logins}` });
    }
    if (req.url.includes("cut=1")) {
      res.writeHead(200, { "content-type": "application/json", "content-length": "100" });
      res.write("{");
      setTimeout(() => res.destroy(), 20);
      return undefined;
    }
    // The first session is treated as expired.
    if (req.headers.authorization !== "Bearer session-2") return json(401, {});
    return json(200, { url: req.url });
  });
  await new Promise((resolve) => upstream.listen(0, "127.0.0.1", resolve));

  const start = async (statsToken) => {
    const proxy = createProxyServer({
      umamiUpstream: `http://127.0.0.1:${upstream.address().port}`,
      publicBaseUrl: "https://analytics.glcode.id",
      isHttps: true,
      sessionSecret: "test-session-secret-1234567890",
      umamiUser: "admin",
      umamiPassword: "secret",
      statsToken,
    });
    await new Promise((resolve) => proxy.listen(0, "127.0.0.1", resolve));
    return proxy;
  };
  const get = async (proxy, path, token) =>
    fetch(`http://127.0.0.1:${proxy.address().port}${path}`, {
      headers: token === undefined ? {} : { authorization: `Bearer ${token}` },
    });

  const proxy = await start("stats-token");
  const unconfigured = await start("");
  try {
    assert.equal((await get(proxy, `${site}/stats`)).status, 401);
    assert.equal((await get(proxy, `${site}/stats`, "wrong")).status, 401);
    assert.equal((await get(proxy, "/api/users", "stats-token")).status, 401);
    assert.equal((await get(unconfigured, `${site}/stats`, "")).status, 401);
    assert.equal(logins, 0);

    const ok = await get(proxy, `${site}/stats?startAt=1&endAt=2`, "stats-token");
    assert.equal(ok.status, 200);
    assert.deepEqual(await ok.json(), { url: `${site}/stats?startAt=1&endAt=2` });
    assert.equal(logins, 2);

    assert.equal((await get(proxy, `${site}/metrics?type=event`, "stats-token")).status, 200);
    assert.equal(logins, 2);

    // A reply that Umami cuts off midway is a 502 and leaves the proxy running.
    assert.equal((await get(proxy, `${site}/stats?cut=1`, "stats-token")).status, 502);
    assert.equal((await get(proxy, "/script.js?cut=1")).status, 502);
    assert.equal((await get(proxy, `${site}/stats`, "stats-token")).status, 200);
  } finally {
    proxy.close();
    unconfigured.close();
    upstream.close();
  }
});

test("a fresh Umami gets the configured password in place of the factory one, once", async () => {
  let password = "umami";
  let changes = 0;
  let factoryTries = 0;
  const upstream = http.createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    const json = (status, payload) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(payload));
    };
    if (req.url === "/api/auth/login") {
      if (body.password === "umami") factoryTries += 1;
      return body.username === "admin" && body.password === password
        ? json(200, { token: `token-for-${password}` })
        : json(401, {});
    }
    assert.equal(req.url, "/api/me/password");
    assert.equal(req.method, "POST");
    assert.equal(req.headers.authorization, `Bearer token-for-${password}`);
    assert.equal(body.currentPassword, password);
    password = body.newPassword;
    changes += 1;
    return json(200, {});
  });
  await new Promise((resolve) => upstream.listen(0, "127.0.0.1", resolve));
  const cfg = {
    umamiUpstream: `http://127.0.0.1:${upstream.address().port}`,
    umamiUser: "admin",
    umamiPassword: "generated-secret",
  };
  try {
    // Without a configured password, or with another account, the factory one is never touched.
    assert.equal((await loginToUmami({ ...cfg, umamiPassword: "" })).status, 401);
    assert.equal((await loginToUmami({ ...cfg, umamiUser: "someone" })).status, 401);
    assert.equal(factoryTries, 0);

    const first = await loginToUmami(cfg);
    assert.equal(first.status, 200);
    assert.deepEqual(await first.json(), { token: "token-for-generated-secret" });
    assert.equal(changes, 1);

    assert.equal((await loginToUmami(cfg)).status, 200);
    assert.equal(factoryTries, 1);

    // A password changed later in Umami itself is left alone.
    password = "changed-in-umami";
    assert.equal((await loginToUmami(cfg)).status, 401);
    assert.equal(password, "changed-in-umami");
    assert.equal(changes, 1);
  } finally {
    upstream.close();
  }
});
