#!/usr/bin/env bash
# The cron entry point for Vera Lindqvist's review lane (apps/web/scripts/vera-lane.ts).
#
#   ops/vera-lane/lane-vera.sh                 # one review, live if it passes the checker
#   ops/vera-lane/lane-vera.sh --no-publish    # write it, hold at DRAFT
#
# Which model accounts it uses is CINEPIXO_MODELS in apps/web/.env.local
# (see apps/web/scripts/model-cli.ts).
#
# Arguments are passed straight through to `npm run vera-lane`, deliberately:
# the crontab line is where "this box publishes without a person reading it"
# gets decided, and a wrapper that quietly added `--no-publish` would make the
# documented cron line mean something other than what it says.
#
# Install (the app directory is a real clone, so this file arrives with a pull):
#
#   crontab -e
#   # three reviews a day, one per run, six hours apart: 10:00, 16:00 and
#   # 22:00 KST (the box is UTC). Spaced on purpose — a burst reads as scaled
#   # content; a steady desk does not.
#   0 1,7,13 * * * /home/hanbin9857/cinepixo/ops/vera-lane/lane-vera.sh
set -euo pipefail

APP="${CINEPIXO_DIR:-$HOME/cinepixo}"
LOGS="${LANE_LOG_DIR:-$HOME/fill-logs}"
LOG="$LOGS/vera-lane-cron.log"
LOCK="$LOGS/vera-lane.lock"

mkdir -p "$LOGS"

# ── node ──────────────────────────────────────────────────────────
# cron gets a login-less PATH with no nvm in it, and every previous lane on this
# box was broken exactly once by that: the run dies on `npm: command not found`
# at a time nobody is watching, and the log looks like the lane never fired.
# Resolved from nvm's own directory rather than pinned to a version string, so a
# node upgrade does not silently retire the cron.
if ! command -v node >/dev/null 2>&1; then
  NODE_BIN=$(find "$HOME/.nvm/versions/node" -maxdepth 2 -type d -name bin 2>/dev/null | sort -V | tail -1)
  if [ -z "${NODE_BIN:-}" ]; then
    echo "[$(date -u +%FT%TZ)] no node on PATH and none under ~/.nvm — lane not run" >>"$LOG"
    exit 1
  fi
  export PATH="$NODE_BIN:$PATH"
fi

# codex and claude are global npm installs under one particular node version,
# and the newest node is not necessarily it: on 2026-11-30 the block above
# picked v24.21.0 while codex lives under v22.19.0, so every cron run failed
# to spawn codex in ten milliseconds ("no model answered … exit null") while
# the same command typed in a shell worked. Prefer the node that has codex.
if ! command -v codex >/dev/null 2>&1; then
  CODEX_PATH=$(ls -d "$HOME"/.nvm/versions/node/*/bin/codex 2>/dev/null | sort -V | tail -1)
  if [ -n "${CODEX_PATH:-}" ]; then export PATH="$(dirname "$CODEX_PATH"):$PATH"; fi
fi

# ── one at a time ─────────────────────────────────────────────────
# Up to four model calls with ten-minute ceilings each. Two overlapping runs
# would both pick the same next film and review it twice, so a second run
# steps aside instead of waiting.
exec 9>"$LOCK"
if ! flock -n 9; then
  echo "[$(date -u +%FT%TZ)] a lane run is still going — this slot skipped" >>"$LOG"
  exit 0
fi

cd "$APP"
{
  echo "── $(date -u +%FT%TZ) · lane-vera.sh $* · $(git rev-parse --short HEAD 2>/dev/null || echo 'no git')"
  # Not `set -e`'s problem: a lane that dies mid-way has already written and
  # possibly published pieces, and the exit code is the only thing that says so.
  # Recorded rather than propagated, because cron's mail is not read here and
  # the log is.
  if npm run vera-lane -- "$@"; then
    echo "── $(date -u +%FT%TZ) · finished"
  else
    echo "── $(date -u +%FT%TZ) · FAILED (exit $?) — see vera-lane.log for what was written"
  fi
} >>"$LOG" 2>&1
