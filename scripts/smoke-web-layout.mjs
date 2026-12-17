#!/usr/bin/env node
/**
 * Zero-dependency headless Chrome (CDP) responsive layout & boot smoke test for msync.glcode.id.
 * Verifies 0 JS exceptions, single-row <=64px header on mobile (390x844) and desktop (1280x800),
 * zero horizontal overflow, and mobile navigation drawer open + auto-close behavior.
 */
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
};

function findChromeBinary() {
  const candidates = [
    process.env.CHROME_PATH,
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ].filter(Boolean);
  for (const bin of candidates) {
    if (fs.existsSync(bin)) return bin;
  }
  throw new Error(`No Chrome/Chromium binary found (checked: ${candidates.join(", ")})`);
}

function startSpaServer(rootDir) {
  return new Promise((resolve, reject) => {
    const absRoot = path.resolve(rootDir);
    const indexHtml = path.join(absRoot, "index.html");
    const server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url || "/", "http://127.0.0.1");
      const rel = decodeURIComponent(reqUrl.pathname).replace(/^\/+/, "");
      let filePath = rel ? path.resolve(absRoot, rel) : indexHtml;
      if (!filePath.startsWith(absRoot)) {
        res.writeHead(403);
        res.end();
        return;
      }
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = indexHtml;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, {
        "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
        "Cache-Control": "no-store",
      });
      fs.createReadStream(filePath).pipe(res);
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

function launchChrome(chromeBin, userDataDir) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.DBUS_SESSION_BUS_ADDRESS;
    const proc = spawn(
      chromeBin,
      [
        "--headless=new",
        "--no-sandbox",
        "--disable-gpu",
        "--disable-dev-shm-usage",
        "--disable-extensions",
        "--disable-sync",
        "--disable-background-networking",
        "--disable-default-apps",
        "--metrics-recording-only",
        "--mute-audio",
        "--no-first-run",
        "--remote-debugging-port=0",
        `--user-data-dir=${userDataDir}`,
        "about:blank",
      ],
      { stdio: ["ignore", "pipe", "pipe"], env },
    );

    let stderrBuf = "";
    const timer = setTimeout(() => {
      proc.kill("SIGKILL");
      reject(new Error(`Timed out waiting for Chrome DevTools port. stderr:\n${stderrBuf}`));
    }, 30_000);

    proc.stderr.on("data", (chunk) => {
      stderrBuf += chunk.toString("utf8");
      const match = stderrBuf.match(/DevTools listening on (ws:\/\/127\.0\.0\.1:(\d+)\/[^\s]+)/);
      if (match) {
        clearTimeout(timer);
        resolve({ proc, port: Number(match[2]) });
      }
    });
    proc.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`Chrome exited early with code ${code}. stderr:\n${stderrBuf}`));
    });
  });
}

class CdpSession {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve, { once: true });
      this.ws.addEventListener("error", (ev) => reject(new Error(`CDP WS error: ${ev.message || "failed"}`)), {
        once: true,
      });
    });
    this.ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`CDP ${msg.error.code}: ${msg.error.message}`));
        else resolve(msg.result);
      } else if (msg.method && this.listeners.has(msg.method)) {
        for (const fn of this.listeners.get(msg.method)) fn(msg.params);
      }
    });
  }

  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression) {
    const res = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      const text = res.exceptionDetails.exception?.description || res.exceptionDetails.text;
      throw new Error(`Page evaluation failed: ${text}`);
    }
    return res.result?.value;
  }

  close() {
    try {
      this.ws?.close();
    } catch {
      // ignore
    }
  }
}

async function waitFor(fn, timeoutMs = 12_000, label = "condition") {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const val = await fn();
    if (val) return val;
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error(`Timed out waiting for ${label} after ${timeoutMs}ms`);
}

async function main() {
  const startedAt = Date.now();
  const dirArgIdx = process.argv.indexOf("--dir");
  const distDir = path.resolve(
    ROOT,
    dirArgIdx !== -1 && process.argv[dirArgIdx + 1] ? process.argv[dirArgIdx + 1] : "apps/web/dist",
  );
  if (!fs.existsSync(path.join(distDir, "index.html"))) {
    throw new Error(`Built web dist not found at ${distDir}`);
  }

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "msync-web-smoke-"));
  const chromeBin = findChromeBinary();
  const { server, port: httpPort } = await startSpaServer(distDir);
  let chromeProc = null;
  let cdp = null;

  try {
    const launched = await launchChrome(chromeBin, tmpRoot);
    chromeProc = launched.proc;

    const targets = await (await fetch(`http://127.0.0.1:${launched.port}/json/list`)).json();
    const pageTarget = targets.find((t) => t.type === "page");
    if (!pageTarget?.webSocketDebuggerUrl) {
      throw new Error("Could not find Chrome page target for CDP");
    }

    cdp = new CdpSession(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();

    const pageErrors = [];
    cdp.on("Runtime.exceptionThrown", (params) => {
      const details = params.exceptionDetails || {};
      pageErrors.push(details.exception?.description || details.text || JSON.stringify(details));
    });

    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");

    // 1. Mobile viewport (390x844)
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
    });
    await cdp.send("Page.navigate", { url: `http://127.0.0.1:${httpPort}/` });
    await waitFor(
      () => cdp.eval(`Boolean(document.querySelector(".site-header") && document.querySelector(".hub-title"))`),
      12_000,
      "msync.glcode.id mobile catalog render",
    );

    const mobile = await cdp.eval(`(() => {
      const vis = (el) => {
        if (!el) return false;
        const st = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return st.display !== "none" && st.visibility !== "hidden" && r.width > 0 && r.height > 0;
      };
      const header = document.querySelector(".site-header");
      const headerH = Math.round(header.getBoundingClientRect().height);
      const mainNavVis = vis(document.querySelector(".main-nav"));
      const desktopUtilVis = Array.from(document.querySelectorAll(".header-desktop-util")).some(vis);
      const menuBtn = document.querySelector(".mobile-menu-btn");
      const menuBtnVis = vis(menuBtn);
      const scrollW = document.documentElement.scrollWidth;
      const innerW = window.innerWidth;

      menuBtn?.click();
      return new Promise((resolve) => {
        requestAnimationFrame(() => {
          const drawer = document.getElementById("mobile-nav-drawer");
          const drawerOpen = vis(drawer);
          const dlLink = drawer?.querySelector('a[href="/download"]');
          dlLink?.click();
          requestAnimationFrame(() => {
            const drawerClosedAfterNav = !vis(document.getElementById("mobile-nav-drawer"));
            const downloadHeroVisible = vis(document.querySelector(".hero-banner h1"));
            resolve({
              headerH,
              mainNavVis,
              desktopUtilVis,
              menuBtnVis,
              scrollW,
              innerW,
              drawerOpen,
              drawerClosedAfterNav,
              downloadHeroVisible,
              pathAfterNav: window.location.pathname,
            });
          });
        });
      });
    })()`);

    if (mobile.headerH > 64) {
      throw new Error(`Mobile header wrapped/too tall: ${mobile.headerH}px (max 64px)`);
    }
    if (mobile.scrollW > mobile.innerW + 1) {
      throw new Error(`Mobile horizontal overflow: scrollWidth=${mobile.scrollW} > innerWidth=${mobile.innerW}`);
    }
    if (mobile.mainNavVis || mobile.desktopUtilVis) {
      throw new Error(`Desktop nav/utilities leaked on mobile: ${JSON.stringify(mobile)}`);
    }
    if (!mobile.menuBtnVis || !mobile.drawerOpen || !mobile.drawerClosedAfterNav || mobile.pathAfterNav !== "/download" || !mobile.downloadHeroVisible) {
      throw new Error(`Mobile drawer / download page check failed: ${JSON.stringify(mobile)}`);
    }

    // 2. Desktop viewport (1280x800)
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 1280,
      height: 800,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await cdp.send("Page.navigate", { url: `http://127.0.0.1:${httpPort}/` });
    await waitFor(
      () => cdp.eval(`Boolean(document.querySelector(".site-header") && document.querySelector(".hub-title"))`),
      12_000,
      "msync.glcode.id desktop catalog render",
    );

    const desktop = await cdp.eval(`(() => {
      const vis = (el) => {
        if (!el) return false;
        const st = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return st.display !== "none" && st.visibility !== "hidden" && r.width > 0 && r.height > 0;
      };
      const header = document.querySelector(".site-header");
      const nav = document.querySelector(".main-nav");
      return {
        headerH: Math.round(header.getBoundingClientRect().height),
        navVis: vis(nav),
        navH: nav ? Math.round(nav.getBoundingClientRect().height) : 0,
        menuBtnVis: vis(document.querySelector(".mobile-menu-btn")),
        scrollW: document.documentElement.scrollWidth,
        innerW: window.innerWidth,
      };
    })()`);

    if (desktop.headerH > 64 || !desktop.navVis || desktop.navH > 44) {
      throw new Error(`Desktop header wrapped or missing nav: ${JSON.stringify(desktop)}`);
    }
    if (desktop.menuBtnVis) {
      throw new Error(`Mobile hamburger button leaked on desktop 1280px: ${JSON.stringify(desktop)}`);
    }
    if (desktop.scrollW > desktop.innerW + 1) {
      throw new Error(`Desktop horizontal overflow: scrollWidth=${desktop.scrollW} > innerWidth=${desktop.innerW}`);
    }
    if (pageErrors.length > 0) {
      throw new Error(`Uncaught JS exceptions during layout smoke:\n${pageErrors.join("\n")}`);
    }

    const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
    console.log(
      `msync.glcode.id layout smoke PASS in ${elapsedSec}s (mobile header ${mobile.headerH}px + drawer ok, desktop header ${desktop.headerH}px / nav ${desktop.navH}px, 0 JS errors).`,
    );
  } finally {
    cdp?.close();
    if (chromeProc) {
      chromeProc.kill("SIGKILL");
      await new Promise((r) => {
        chromeProc.once("exit", r);
        setTimeout(r, 500);
      });
    }
    server.close();
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    } catch {
      // ignore temp cleanup race after process exit
    }
  }
}

main().catch((err) => {
  console.error(`LAYOUT SMOKE FAILED: ${err.message}`);
  process.exit(1);
});
