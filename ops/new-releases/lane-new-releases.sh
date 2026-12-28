#!/usr/bin/env bash
# New films, once a week: everything dated to this year or next by Wikidata, by a
# Wikipedia or by a release list, and the dates that have moved. Then credits,
# synopses, posters and trailers for whatever is still missing them. Every pass is
# fill-only, so a skipped or broken week is made up by the next.
#
# Install (Monday 03:00 KST; this box is UTC):
#
#   0 18 * * 0 /home/hanbin9857/cinepixo/ops/new-releases/lane-new-releases.sh
#
# Log: ~/fill-logs/new-releases.log
set -uo pipefail

APP="${CINEPIXO_DIR:-$HOME/cinepixo}"
LOGS="${LANE_LOG_DIR:-$HOME/fill-logs}"
LOG="$LOGS/new-releases.log"
mkdir -p "$LOGS"

# cron's PATH has no nvm in it. The app runs on node 22, so prefer that.
NODE_BIN=$(ls -d "$HOME"/.nvm/versions/node/v22*/bin 2>/dev/null | sort -V | tail -1)
[ -n "$NODE_BIN" ] && export PATH="$NODE_BIN:$PATH"
command -v node >/dev/null 2>&1 || { echo "[$(date -u +%FT%TZ)] no node — not run" >>"$LOG"; exit 1; }

exec 9>"$LOGS/new-releases.lock"
flock -n 9 || { echo "[$(date -u +%FT%TZ)] still running — skipped" >>"$LOG"; exit 0; }

cd "$APP" || exit 1
SINCE="$(( $(date -u +%Y) - 1 ))-07-01"
# Each pass keeps its own output until it ends, so two at once stay readable.
run() {
  local out; out=$(mktemp)
  { echo "── $(date -u +%FT%TZ) · $*" | cut -c1-160; timeout 3000 npm run -s "$@"; echo "── $(date -u +%FT%TZ) · exit $?"; } >"$out" 2>&1 9>&-
  cat "$out" >>"$LOG"; rm -f "$out"
}
films() { docker exec cinepixo-postgres psql -U cinepixo -d cinepixo -Atc "select string_agg(\"wikidataId\", ',') from \"Movie\" m where \"wikidataId\" is not null and \"releaseDate\" >= '$SINCE' and $1" </dev/null; }

run db:import-wikidata -- --new-releases

# The article's address comes from the details pass, and posters are found in the
# article; the people come from the credits. Three at once is the most the app's
# database shares without queries timing out.
QIDS=$(films 'not exists (select 1 from "MovieCrew" c where c."movieId" = m.id) and not exists (select 1 from "MovieCast" c where c."movieId" = m.id)')
[ -n "$QIDS" ] && run db:import-wikidata-credits -- --qids="$QIDS" &
run db:import-wikidata-details -- --since="$SINCE" --limit=4000 &
wait
run db:import-article-credits -- --since="$SINCE"

QIDS=$(films '"trailerKey" is null')
[ -n "$QIDS" ] && run db:import-trailers -- --qids="$QIDS" &
run posters -- --since="$SINCE" --limit=500 &
run db:import-wikidata-people -- --limit=1500 &
wait

run db:person-fame
echo "── $(date -u +%FT%TZ) · finished" >>"$LOG"
