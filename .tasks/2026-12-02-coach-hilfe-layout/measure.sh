#!/usr/bin/env bash
set -euo pipefail
RIG=/home/nathanael/.worktrees/Website-coach-hilfe-layout/.tasks/2026-11-30-coaching-umbau/rig
source "$RIG/lib.sh"
TASK="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
[ "$#" -ge 4 ] || die "usage: measure.sh <phase> <role> <path> <width> [scroll]"
phase="$1" role="$2" path="$3" width="$4" mode="${5:-}"
cookie="$("$RIG/session.sh" "$role")"
SHOTS=/home/nathanael/.claude/sichtpruefung/coach-hilfe-layout
mkdir -p "$SHOTS/$phase"
slug="$(printf '%s' "$path" | tr -c 'A-Za-z0-9' '_' | sed 's/^_*//;s/_*$//')"
out="$SHOTS/$phase/${role}_${slug:-root}_${width}.png"
port="$(free_port)"
setsid /home/nathanael/.local/bin/moli serve --host 127.0.0.1 --port "$port" --layout --image --font >/dev/null 2>&1 </dev/null &
moli_pid=$!
trap 'kill "$moli_pid" 2>/dev/null || true' EXIT
for _ in $(seq 1 40); do
  curl -fsS "http://127.0.0.1:$port/json/version" >/dev/null 2>&1 && break
  sleep 0.25
done
RIG_COOKIE="$cookie" node "$TASK/measure.mjs" "http://127.0.0.1:$port" "$(base_url)$path" "$width" "$out" "$mode"
