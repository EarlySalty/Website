#!/usr/bin/env bash
set -euo pipefail
RIG=/home/nathanael/.worktrees/Website-coach-hilfe-layout/.tasks/2026-11-30-coaching-umbau/rig
source "$RIG/lib.sh"
TASK="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
port="$(free_port)"
setsid /home/nathanael/.local/bin/moli serve --host 127.0.0.1 --port "$port" --layout --image --font >/dev/null 2>&1 </dev/null &
moli_pid=$!
trap 'kill "$moli_pid" 2>/dev/null || true' EXIT
for _ in $(seq 1 40); do curl -fsS "http://127.0.0.1:$port/json/version" >/dev/null 2>&1 && break; sleep 0.25; done
RIG_COOKIE="$("$RIG/session.sh" coach)" node "$TASK/repro-scroll.mjs" "http://127.0.0.1:$port" "$(base_url)"
