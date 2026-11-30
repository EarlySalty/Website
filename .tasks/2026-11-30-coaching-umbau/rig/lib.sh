#!/usr/bin/env bash
set -euo pipefail

export PATH="$HOME/.local/bin:$HOME/.cargo/bin:$PATH"

RIG_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB_ROOT="$(cd "$RIG_DIR/../../.." && pwd)"
BOT_WORKTREE="${RIG_BOT_WORKTREE:-/home/nathanael/.worktrees/coaching-umbau-bot}"
BOT_REF="${RIG_BOT_REF:-origin/feat/coaching-umbau}"
STATE="${RIG_STATE:-$HOME/.cache/coaching-rig}"
STATE_ENV="$STATE/state.env"
PG_CONTAINER="coaching-rig-pg"
PG_IMAGE="timescale/timescaledb:2.17.2-pg16"
PG_DB="coaching_rig"
PG_USER="deadlock"
DEAD_ORIGIN="http://127.0.0.1:9"
OWNER_DISCORD_ID="662995601738170389"

mkdir -p "$STATE"
chmod 700 "$STATE"

die() {
  echo "rig: $*" >&2
  exit 1
}

docker_cmd() {
  if docker info >/dev/null 2>&1; then
    docker "$@"
  else
    sudo -n docker "$@"
  fi
}

free_port() {
  python3 -I -c 'import socket;s=socket.socket();s.bind(("127.0.0.1",0));print(s.getsockname()[1])'
}

state_get() {
  [ -f "$STATE_ENV" ] || return 0
  sed -n "s/^$1=//p" "$STATE_ENV" | tail -1
}

state_set() {
  touch "$STATE_ENV"
  chmod 600 "$STATE_ENV"
  local tmp="$STATE_ENV.tmp"
  grep -v "^$1=" "$STATE_ENV" >"$tmp" || true
  printf '%s=%s\n' "$1" "$2" >>"$tmp"
  mv "$tmp" "$STATE_ENV"
}

pg_dsn() {
  printf 'postgres://%s:%s@127.0.0.1:%s/%s' "$PG_USER" "$(state_get PG_PASS)" "$(state_get PG_PORT)" "$PG_DB"
}

rig_psql() {
  PGPASSWORD="$(state_get PG_PASS)" psql -X -q -v ON_ERROR_STOP=1 \
    -h 127.0.0.1 -p "$(state_get PG_PORT)" -U "$PG_USER" -d "$PG_DB" "$@"
}

pid_matches() {
  local pid="$1" needle="$2"
  [ -n "$pid" ] && [ -r "/proc/$pid/cmdline" ] && { tr '\0' ' ' <"/proc/$pid/cmdline"; } 2>/dev/null | grep -F -- "$needle" >/dev/null
}

stop_pid() {
  local key="$1" needle="$2" pid
  pid="$(state_get "$key")"
  if pid_matches "$pid" "$needle"; then
    kill "$pid" 2>/dev/null || true
    for _ in $(seq 1 20); do
      pid_matches "$pid" "$needle" || break
      sleep 0.25
    done
    pid_matches "$pid" "$needle" && kill -9 "$pid" 2>/dev/null || true
  fi
  state_set "$key" ""
}

base_url() {
  printf 'http://127.0.0.1:%s' "$(state_get PROXY_PORT)"
}
