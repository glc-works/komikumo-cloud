#!/usr/bin/env bash
# Deploys one commit of main on the app host, rolling back if it does not come up healthy.
# Installed once on the host and pinned to the GitHub deploy key, so the key can do nothing else:
#   authorized_keys: restrict,command="/home/dev/bin/msync-deploy" ssh-ed25519 ...
# It reuses the checkout and .env (secrets) Server Hub already keeps for this stack; nothing is printed from .env.
set -euo pipefail
sha=${SSH_ORIGINAL_COMMAND:-${1:-}}
[[ $sha =~ ^[0-9a-f]{40}$ ]] || { echo "expected a 40-character commit sha"; exit 2; }
app=${MSYNC_APP_DIR:-$HOME/.serverhub/apps/msync}
health=${MSYNC_HEALTH_URL:-https://msync-api.glcode.id/health}
exec 9>>"$app/../.msync.lock" # the same lock Server Hub takes, so both never deploy at once
flock -n 9 || { echo "another msync deploy is running"; exit 1; }
cd "$app/repo"
git fetch -q --prune origin
git merge-base --is-ancestor "$sha" origin/main || { echo "$sha is not on main"; exit 1; }
prev=$(git rev-parse HEAD)

compose() { docker compose -p sh-msync -f deploy/compose.yaml --env-file ../.env "$@"; }
healthy() { for _ in $(seq "${MSYNC_TRIES:-30}"); do curl -fsS -m 5 "$health" | grep -q '"status":"ok"' && return 0; sleep 2; done; return 1; }
checkout() { git checkout -q --force --detach "$1"; }
release() { compose up -d --build --remove-orphans --wait --wait-timeout 300 && healthy; }

if checkout "$sha" && compose pull -q --ignore-buildable && release; then echo "deployed $sha"; exit 0; fi
echo "deploy of $sha failed, rolling back to $prev"
# no pull here: the previous images are on the host, and a registry outage must not block the rollback
if checkout "$prev" && release; then echo "rolled back to $prev"; else echo "ROLLBACK FAILED, check the host"; fi
exit 1
