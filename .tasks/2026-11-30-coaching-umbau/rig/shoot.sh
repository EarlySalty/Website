#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

[ "$#" -ge 3 ] || die "usage: shoot.sh <role> <path> <width> [height]"
role="$1" path="$2" width="$3" height="${4:-900}"
[ -n "$(state_get PROXY_PORT)" ] || die "rig is not up"
cookie="$("$RIG_DIR/session.sh" "$role")"
mkdir -p "$RIG_DIR/shots"
slug="$(printf '%s' "$path" | tr -c 'A-Za-z0-9' '_' | sed 's/^_*//;s/_*$//')"
out="$RIG_DIR/shots/${role}_${slug:-root}_${width}${RIG_CLICK:+_menu}.png"
port="$(free_port)"
moli_log="$STATE/moli-$port.log"
setsid /home/nathanael/.local/bin/moli serve --host 127.0.0.1 --port "$port" --layout --image --font \
  >"$moli_log" 2>&1 </dev/null &
moli_pid=$!
trap 'kill "$moli_pid" 2>/dev/null || true; rm -f "$moli_log"' EXIT
for _ in $(seq 1 40); do
  curl -fsS "http://127.0.0.1:$port/json/version" >/dev/null 2>&1 && break
  sleep 0.25
done
RIG_COOKIE="$cookie" node "$RIG_DIR/shoot.mjs" "http://127.0.0.1:$port" "$(base_url)$path" "$width" "$height" "$out"
echo "$out"
