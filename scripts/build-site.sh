#!/bin/sh
# Builds the unified Komikumo Public Hub (komikumo.com & msync.glcode.id) into dist-site/.
set -eu
cd "$(dirname "$0")/.."
(cd apps/web && npm ci && npm run check && npm test && VITE_API_BASE_URL=https://api.komikumo.com npm run build -- --base=/)
rm -rf dist-site
cp -R apps/web/dist dist-site
for required in \
  dist-site/index.html \
  dist-site/download.html \
  dist-site/docs.html \
  dist-site/faq.html \
  dist-site/_headers \
  dist-site/_redirects \
  dist-site/_routes.json \
  dist-site/_worker.js \
  dist-site/.well-known/assetlinks.json \
  dist-site/obtainium.json \
  dist-site/oauth/callback/index.html; do
  if [ ! -f "$required" ]; then
    echo "ERROR: Missing required output file: $required" >&2
    exit 1
  fi
done
