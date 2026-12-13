#!/bin/sh
# Builds the Cloudflare Pages site into dist-site/: landing at /, web app at /app/.
set -eu
cd "$(dirname "$0")/.."
node apps/landing/scripts/check.mjs
(cd apps/web && npm ci && VITE_API_BASE_URL=https://msync-api.glcode.id npm run build -- --base=/app/)
rm -rf dist-site
mkdir dist-site
cp -R apps/landing/. dist-site/
rm -rf dist-site/scripts
cp -R apps/web/dist dist-site/app
