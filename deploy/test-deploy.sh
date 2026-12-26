#!/usr/bin/env bash
# Self-check for deploy.sh with docker, curl and flock faked: bash deploy/test-deploy.sh
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
t=$(mktemp -d); trap 'rm -rf "$t"' EXIT
g() { git -C "$1" -c user.name=t -c user.email=t@t "${@:2}"; }
git init -q -b main "$t/origin"
g "$t/origin" commit -q --allow-empty -m good; good=$(g "$t/origin" rev-parse HEAD)
g "$t/origin" commit -q --allow-empty -m bad; bad=$(g "$t/origin" rev-parse HEAD)
git clone -q "$t/origin" "$t/app/repo"; g "$t/app/repo" checkout -q "$good"
mkdir "$t/bin"
# `compose pull` fails while $t/nopull exists
printf '#!/bin/sh\ncase "$*" in *" pull "*) [ ! -e "%s" ] || exit 1;; esac\n' "$t/nopull" > "$t/bin/docker"
printf '#!/bin/sh\nexit 0\n' > "$t/bin/flock"
# healthy unless the checkout is the bad commit
printf '#!/bin/sh\n[ "$(git rev-parse HEAD)" = "%s" ] && exit 22\necho "{\\"status\\":\\"ok\\"}"\n' "$bad" > "$t/bin/curl"
chmod +x "$t/bin/"*
run() { PATH="$t/bin:$PATH" MSYNC_APP_DIR="$t/app" MSYNC_TRIES=1 bash "$here/deploy.sh" "$1"; }

out=$(run "$bad") && { echo "a bad release must fail"; exit 1; }
[[ $out == *"rolled back to $good"* && $(g "$t/app/repo" rev-parse HEAD) == "$good" ]]
[[ $(run "$good") == "deployed $good" ]]
# a registry outage fails the release but not the rollback
touch "$t/nopull"
out=$(run "$good") && { echo "a failed pull must fail the release"; exit 1; }
[[ $out == *"rolled back to $good"* ]]
rm "$t/nopull"
# `!` would not stop the script under set -e, so fail explicitly
refused() { if run "$1" >/dev/null 2>&1; then echo "must be refused: $1"; exit 1; fi; }
refused "main; id"
refused "$(printf '0%.0s' {1..40})"
echo ok
