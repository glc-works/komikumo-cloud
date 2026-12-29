import fs from "node:fs";
import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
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
    const policySrc = fs
      .readFileSync(path.resolve(import.meta.dirname, "worker/sitePolicy.mjs"), "utf8")
      .replace(/^export\s+/gm, "");
    const workerSrc = fs
      .readFileSync(path.resolve(import.meta.dirname, "worker/edge-worker.mjs"), "utf8")
      .replace(
        /import\s*\{[\s\S]*?\}\s*from\s*["']\.\/sitePolicy\.mjs["'];?\s*/,
        `${policySrc}\nconst DEFAULT_OG_IMAGE = OG_IMAGE_ID;\n`,
      );
    fs.writeFileSync(path.join(outDir, "_worker.js"), workerSrc);
  },
};

export default defineConfig({
  plugins: [tailwindcss(), react(), prerenderPages],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: "react-vendor",
              test: /node_modules\/(react|react-dom|scheduler)\//,
              priority: 20,
            },
            {
              name: "glui",
              test: /node_modules\/(@glc-works\/glui|lucide-react|tailwind-merge)\//,
              priority: 16,
            },
            {
              name: "ui-sdk",
              test: /node_modules\/@ui-sdk\//,
              priority: 15,
            },
          ],
        },
      },
    },
  },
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
