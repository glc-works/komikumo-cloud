#!/bin/sh
# Builds the unified msync.glcode.id Public Hub (Community + Landing + Download + Docs) into dist-site/.
set -eu
cd "$(dirname "$0")/.."
(cd apps/web && npm ci && npm run check && npm test && VITE_API_BASE_URL=https://msync-api.glcode.id npm run build -- --base=/)
rm -rf dist-site
cp -R apps/web/dist dist-site
for required in \
  dist-site/index.html \
  dist-site/_headers \
  dist-site/_redirects \
  dist-site/.well-known/assetlinks.json \
  dist-site/obtainium.json \
  dist-site/oauth/callback/index.html; do
  if [ ! -f "$required" ]; then
    echo "ERROR: Missing required output file: $required" >&2
    exit 1
  fi
done
