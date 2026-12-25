import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "vite-plus";
import react from "@vitejs/plugin-react";
import { renderStaticPages } from "./src/lib/prerender.ts";

/** Writes one HTML file per public route so crawlers get the right head and text without JavaScript. */
const prerenderPages = {
  name: "komikumo-prerender-pages",
  apply: "build" as const,
  writeBundle(options: { dir?: string }) {
    const outDir = options.dir ?? "dist";
    const template = fs.readFileSync(path.join(outDir, "index.html"), "utf8");
    for (const [file, html] of renderStaticPages(template)) {
      fs.writeFileSync(path.join(outDir, file), html);
    }
    fs.copyFileSync(
      path.resolve(import.meta.dirname, "worker/edge-worker.mjs"),
      path.join(outDir, "_worker.js"),
    );
  },
};

export default defineConfig({
  plugins: [react(), prerenderPages],
  server: {
    port: 5173,
  },
  test: {
    environment: "happy-dom",
    setupFiles: ["./test/setup.ts"],
    include: ["test/**/*.test.{ts,tsx}"],
  },
  lint: {
    ignorePatterns: ["dist/**"],
    options: {
      typeAware: true,
    },
  },
  fmt: {
    ignorePatterns: ["dist/**", "public/**"],
  },
});
