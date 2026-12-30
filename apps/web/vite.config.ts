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
    // Pages takes a single worker file, so its local modules are inlined.
    const readWorkerFile = (name: string) =>
      fs.readFileSync(path.resolve(import.meta.dirname, "worker", name), "utf8");
    const inlined = ["sitePolicy.mjs", "synopsis.mjs"]
      .map((name) => readWorkerFile(name).replace(/^export\s+/gm, ""))
      .join("\n");
    const workerSrc = `${inlined}\nconst DEFAULT_OG_IMAGE = OG_IMAGE_ID;\n${readWorkerFile(
      "edge-worker.mjs",
    ).replace(/^import\s*\{[^}]*\}\s*from\s*["']\.\/[^"']+["'];?\s*/gm, "")}`;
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
