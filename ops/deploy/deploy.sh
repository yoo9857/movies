#!/bin/bash
# Puts the current commit live, from any machine that can reach the server.
#
#   bash ops/deploy/deploy.sh            # CINEPIXO_SERVER=<ssh name> for another server
#   bash ops/deploy/deploy.sh --back     # also allows a commit older than the live one
#
# The work happens in release.sh, on the server, and goes on if this connection drops.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
SERVER=${CINEPIXO_SERVER:-oneday-server}
SITE=${CINEPIXO_SITE:-https://cinepixo.com}
stop() { printf '\n%s\n' "$1" >&2; exit 1; }
remote() { ssh -o ClearAllForwardings=yes -o ConnectTimeout=15 "$SERVER" "$@"; }

[ -z "$(git status --porcelain)" ] || stop "There are changes that are not committed. What goes live has to be a commit."
git fetch -q origin
NEW=$(git rev-parse HEAD)
[ -n "$(git branch -r --contains "$NEW")" ] || stop "Push first: the other machine has to be able to see what is live."

# Two machines deploy this site. The one that is behind must not undo the other.
OLD=$(remote 'cat ~/cinepixo/.deployed 2>/dev/null || true')
if [ -n "$OLD" ]; then
  git cat-file -e "$OLD^{commit}" 2>/dev/null || stop "The site runs $OLD, which this machine has never seen. Fetch the branch it is on."
  git merge-base --is-ancestor "$OLD" "$NEW" || [ "${1:-}" = --back ] || stop "The site runs $(git log -1 --format='%h %s' "$OLD"), and this commit does not contain it. Merge it first, or pass --back."
fi

WORK=$(mktemp -d); trap 'rm -rf "$WORK"' EXIT
mkdir "$WORK/release"
git archive --format=tar --output="$WORK/release/source.tar" "$NEW"
cp ops/deploy/release.sh "$WORK/release/release.sh"
echo "$NEW" > "$WORK/release/commit"
# An archive only adds. What the new commit no longer has is listed, and deleted there.
: > "$WORK/release/deleted"; : > "$WORK/release/packages"
if [ -n "$OLD" ]; then
  git diff --no-renames --diff-filter=D --name-only "$OLD" "$NEW" > "$WORK/release/deleted"
  git diff --quiet "$OLD" "$NEW" -- package.json package-lock.json 'apps/*/package.json' 'packages/*/package.json' || echo changed > "$WORK/release/packages"
fi

echo "Sending $(git log -1 --format='%h %s')"
DIR=$(remote 'mktemp -d /tmp/cinepixo-release.XXXXXX')
scp -q -o ClearAllForwardings=yes "$WORK"/release/* "$SERVER:$DIR/"
remote "setsid nohup bash $DIR/release.sh > $DIR/log 2>&1 < /dev/null & true"

seen=0
for _ in $(seq 240); do
  log=$(remote "cat $DIR/log" 2>/dev/null) || { sleep 5; continue; }
  lines=$(printf '%s\n' "$log" | wc -l | tr -d ' ')
  [ "$lines" -gt "$seen" ] && printf '%s\n' "$log" | tail -n "+$((seen + 1))"
  seen=$lines
  case "$log" in
    *"RELEASE FAILED"*) stop "Nothing new is live. The log is on the server: $DIR/log" ;;
    *"RELEASE DONE"*) remote "rm -rf $DIR"; npm run --silent deploy-check -- "--url=$SITE"; exit ;;
  esac
  sleep 4
done
stop "Still running after a long time. Look at $DIR/log on the server before trying again."
