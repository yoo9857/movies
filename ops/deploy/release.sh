#!/bin/bash
# The server's half of a deploy; deploy.sh sends it here and starts it. A build that
# fails, or a site that does not answer afterwards, puts the previous build back.
#
# To go back later: check out the commit you want and run deploy.sh --back.
# Migrations are not undone, so they only ever add.
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=~/cinepixo; APP=$ROOT/apps/web; KEPT=~/backups/cinepixo/releases
source ~/.nvm/nvm.sh > /dev/null 2>&1
say() { echo "[$(date +%T)] $1"; }
fail() { echo "RELEASE FAILED: $1"; exit 1; }
healthy() { for _ in $(seq 30); do curl -sf -m 3 http://127.0.0.1:3400/api/v1/health > /dev/null && return 0; sleep 1; done; return 1; }

exec 9> /tmp/cinepixo-release.lock
flock -n 9 || fail "another release is running"
command -v pm2 > /dev/null || fail "pm2 is not on the path"
# NEXT_PUBLIC_ values are baked in when it builds. Without this file ads.txt goes away, silently.
grep -q '^NEXT_PUBLIC_GOOGLE_ADSENSE_ACCOUNT=.' "$APP/.env.local" || fail "apps/web/.env.local has no AdSense account"
# A build that runs out of memory takes every site on this machine down with it.
free=$(free -m | awk '/^Mem/ {print $7}')
[ "$free" -ge 2000 ] || fail "only $free MB of memory available; wait for the import lanes to finish"

say "backing up"
bash "$ROOT/ops/postgres/backup.sh" || fail "database backup"
KEEP=$KEPT/$(date +%Y%m%d-%H%M%S); mkdir -p "$KEEP" && chmod 700 "$KEEP"
cp -p "$APP/.env.local" "$KEEP/env.local" && rsync -a --exclude=/cache "$APP/.next/" "$KEEP/next/" || fail "build backup"
cp "$ROOT/.deployed" "$KEEP/commit" 2> /dev/null
restore() { rsync -a --delete --exclude=/cache "$KEEP/next/" "$APP/.next/"; pm2 reload cinepixo --update-env > /dev/null; healthy && echo "The previous build is back and answering."; }

say "source"
cd "$ROOT" && tar -xf "$HERE/source.tar" || fail "extracting"
while IFS= read -r path; do [ -n "$path" ] && rm -f -- "$ROOT/$path"; done < "$HERE/deleted"
# npm 10 cannot read this tree; see CLAUDE.md.
if [ -s "$HERE/packages" ]; then say "packages"; npx --yes npm@11 install --no-audit --no-fund < /dev/null || fail "npm install"; fi

say "database"
npm run --silent db:deploy < /dev/null || fail "migration"
npm run --silent db:generate < /dev/null > /dev/null || fail "prisma generate"

say "building"
if ! npm run build < /dev/null > "$HERE/build.log" 2>&1 || [ ! -s "$APP/.next/BUILD_ID" ]; then
  tail -30 "$HERE/build.log"; restore; fail "build"
fi
say "switching over"
pm2 reload cinepixo --update-env > /dev/null
healthy || { restore; fail "the new build does not answer"; }
cp "$HERE/commit" "$ROOT/.deployed"
# Only folders this script made, and never the newest three.
ls -1d "$KEPT"/[0-9]*-[0-9]* | sort | head -n -3 | while IFS= read -r old; do rm -rf -- "$old"; done
say "RELEASE DONE $(cut -c1-7 "$HERE/commit")"
