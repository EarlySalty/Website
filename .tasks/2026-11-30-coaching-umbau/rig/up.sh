#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

ensure_secret() {
  [ -s "$STATE/jwt_secret" ] || { openssl rand -hex 32 >"$STATE/jwt_secret"; chmod 600 "$STATE/jwt_secret"; }
  [ -s "$STATE/internal_token" ] || { openssl rand -hex 24 >"$STATE/internal_token"; chmod 600 "$STATE/internal_token"; }
}

container_running() {
  [ "$(docker_cmd inspect -f '{{.State.Running}}' "$PG_CONTAINER" 2>/dev/null || true)" = "true" ]
}

start_postgres() {
  if container_running && [ -n "$(state_get PG_PASS)" ]; then
    return
  fi
  docker_cmd rm -fv "$PG_CONTAINER" >/dev/null 2>&1 || true
  state_set PG_PASS "$(openssl rand -hex 16)"
  state_set MIGRATED_SHA ""
  docker_cmd run --rm -d --name "$PG_CONTAINER" --tmpfs /var/lib/postgresql/data \
    --label io.earlysalty.coaching-rig=throwaway-only \
    -e POSTGRES_DB="$PG_DB" -e POSTGRES_USER="$PG_USER" -e POSTGRES_PASSWORD="$(state_get PG_PASS)" \
    -p 127.0.0.1:0:5432 "$PG_IMAGE" postgres -c shared_buffers=128MB >/dev/null
  local port
  port="$(docker_cmd port "$PG_CONTAINER" 5432/tcp | head -1 | sed -E 's/.*:([0-9]+)$/\1/')"
  [[ "$port" =~ ^[0-9]+$ ]] || die "no host port for $PG_CONTAINER"
  state_set PG_PORT "$port"
  echo -n "rig: waiting for postgres on $port"
  for _ in $(seq 1 90); do
    local ready
    ready="$(docker_cmd logs "$PG_CONTAINER" 2>&1 | grep -c 'database system is ready to accept connections' || true)"
    if [ "${ready:-0}" -ge 2 ] && pg_isready -h 127.0.0.1 -p "$port" -U "$PG_USER" -d "$PG_DB" >/dev/null 2>&1; then
      echo " ok"
      return
    fi
    echo -n "."
    sleep 1
  done
  die "postgres did not become ready"
}

migrator_binary() {
  local sha="$1" src="$STATE/migrate-src/$1"
  if [ ! -f "$src/rust/Cargo.toml" ]; then
    rm -rf "$src"
    mkdir -p "$src"
    git -C "$BOT_WORKTREE" archive "$sha" rust | tar -x -C "$src"
  fi
  local out="$STATE/bin/dl-central-migrate-$sha"
  if [ ! -x "$out" ]; then
    mkdir -p "$STATE/bin"
    local exe
    exe="$(cd "$src/rust" && SQLX_OFFLINE=true cargo-slot build -p dl-central-migrate --message-format=json-render-diagnostics \
      2>"$STATE/migrate-build.log" | python3 -I "$RIG_DIR/cargo_exe.py" dl-central-migrate)" \
      || { tail -20 "$STATE/migrate-build.log" >&2; die "dl-central-migrate build failed"; }
    cp "$exe" "$out"
  fi
  printf '%s' "$out"
}

run_migrations() {
  git -C "$BOT_WORKTREE" fetch -q origin "${BOT_REF#origin/}"
  local sha
  sha="$(git -C "$BOT_WORKTREE" rev-parse "$BOT_REF")"
  if [ "$(state_get MIGRATED_SHA)" = "$sha" ]; then
    echo "rig: migrations already at $BOT_REF ${sha:0:8}"
    return
  fi
  local migrate cfg
  migrate="$(migrator_binary "$sha")"
  cfg="$(mktemp -d)"
  printf 'schema_version = 1\n' >"$cfg/bot.toml"
  printf '%s' '{"secret_values_fd":3,"project_id":"fixture","environment":"fixture","secret_path":"/","socket_path":"/nonexistent","database_secret":"DEADLOCK_CENTRAL_DSN"}' >"$cfg/infisical.json"
  chmod 600 "$cfg/bot.toml" "$cfg/infisical.json"
  local dsn
  dsn="$(pg_dsn)"
  if ! "$migrate" --config "$cfg/bot.toml" 3< <(printf '{"DEADLOCK_CENTRAL_DSN":"%s"}' "$dsn") 2>"$STATE/migrate-run.log"; then
    rm -rf "$cfg"
    tail -20 "$STATE/migrate-run.log" >&2
    die "migrations failed"
  fi
  rm -rf "$cfg"
  state_set MIGRATED_SHA "$sha"
  echo "rig: migrations applied from $BOT_REF ${sha:0:8}"
}

seed() {
  rig_psql -f "$RIG_DIR/seed.sql" >/dev/null
  echo "rig: seed applied"
}

build_backend() {
  mkdir -p "$STATE/bin"
  local exe
  exe="$(SQLX_OFFLINE=true cargo-slot build --manifest-path "$WEB_ROOT/builds/backend-rust/Cargo.toml" \
    --message-format=json-render-diagnostics 2>"$STATE/backend-build.log" | python3 -I "$RIG_DIR/cargo_exe.py" ddc-website-backend)" \
    || { tail -30 "$STATE/backend-build.log" >&2; die "backend build failed (product code may be mid-edit, retry later)"; }
  cp "$exe" "$STATE/bin/ddc-website-backend.new"
  mv "$STATE/bin/ddc-website-backend.new" "$STATE/bin/ddc-website-backend"
  echo "rig: backend built ($(git -C "$WEB_ROOT" rev-parse --short HEAD) plus working tree)"
}

spa_source() {
  if [ -z "${RIG_SPA_REF:-}" ]; then
    printf '%s' "$WEB_ROOT/dl-coaching"
    return
  fi
  local sha src
  sha="$(git -C "$WEB_ROOT" rev-parse "$RIG_SPA_REF")"
  src="$STATE/spa-src/$sha"
  if [ ! -f "$src/dl-coaching/package.json" ]; then
    rm -rf "$src"
    mkdir -p "$src"
    git -C "$WEB_ROOT" archive "$sha" dl-coaching scripts/data | tar -x -C "$src"
    ln -s "$WEB_ROOT/dl-coaching/node_modules" "$src/dl-coaching/node_modules"
  fi
  printf '%s' "$src/dl-coaching"
}

build_spa() {
  rm -rf "$STATE/spa.new"
  local src
  src="$(spa_source)"
  (cd "$src" && npm run build -- --outDir "$STATE/spa.new" --emptyOutDir >"$STATE/spa-build.log" 2>&1) \
    || { tail -30 "$STATE/spa-build.log" >&2; die "SPA build failed (product code may be mid-edit, retry later)"; }
  rm -rf "$STATE/spa"
  mv "$STATE/spa.new" "$STATE/spa"
  echo "rig: SPA built from $src${RIG_SPA_REF:+ ($RIG_SPA_REF)} into $STATE/spa"
}

start_mock_api() {
  stop_pid MOCK_API_PID "$RIG_DIR/mock_upstream.py"
  local port
  port="$(free_port)"
  state_set MOCK_API_PORT "$port"
  setsid python3 -I "$RIG_DIR/mock_upstream.py" "$port" >"$STATE/mock-api.log" 2>&1 </dev/null &
  state_set MOCK_API_PID "$!"
  for _ in $(seq 1 20); do
    curl -fsS -o /dev/null "http://127.0.0.1:$port/v1/assets/heroes" 2>/dev/null && return
    sleep 0.25
  done
  die "mock upstream did not start"
}

start_backend() {
  stop_pid BACKEND_PID "$STATE/bin/ddc-website-backend"
  local port
  port="$(free_port)"
  state_set BACKEND_PORT "$port"
  setsid env -i \
    HOME="$HOME" PATH=/usr/bin:/bin \
    RUST_LOG="info,sqlx=warn,reqwest=warn" \
    WEBSITE_BACKEND_HOST=127.0.0.1 WEBSITE_BACKEND_PORT="$port" \
    DEADLOCK_CENTRAL_DSN="$(pg_dsn)" \
    AUTH_SESSION_SECRET="$(cat "$STATE/jwt_secret")" \
    AUTH_COOKIE_SECURE=false \
    COACHING_OWNER_DISCORD_IDS="$OWNER_DISCORD_ID" \
    BRAIN_PG_READONLY_PASSWORD=rig-no-brain BRAIN_PG_SOCKET_DIR="$STATE/no-brain-socket" \
    DISCORD_ROLE_CONNECTION_SYNC_WORKER_ENABLED=false \
    SCRIM_SUBSTITUTE_SWEEP_INTERVAL_SECONDS=86400 \
    COACHING_BOT_TOKEN="$(cat "$STATE/internal_token")" TURNIER_INTERNAL_API_TOKEN="$(cat "$STATE/internal_token")" \
    MASTER_BROKER_BASE="$DEAD_ORIGIN" DASHBOARD_INTERNAL_API_BASE="http://127.0.0.1:$(state_get MOCK_API_PORT)" \
    TURNIER_INTERNAL_API_BASE_URL="$DEAD_ORIGIN" DL_SCRIM_LAGEBILD_INTERNAL_BASE_URL="$DEAD_ORIGIN" \
    DEADLOCK_API_BASE="http://127.0.0.1:$(state_get MOCK_API_PORT)/v1" \
    DISCORD_API_BASE="$DEAD_ORIGIN" DISCORD_OAUTH_AUTHORIZE_BASE="$DEAD_ORIGIN/oauth2/authorize" \
    "$STATE/bin/ddc-website-backend" >"$STATE/backend.log" 2>&1 </dev/null &
  state_set BACKEND_PID "$!"
  for _ in $(seq 1 60); do
    if curl -fsS "http://127.0.0.1:$port/api/health" >/dev/null 2>&1; then
      echo "rig: backend up on 127.0.0.1:$port (pid $(state_get BACKEND_PID))"
      return
    fi
    kill -0 "$(state_get BACKEND_PID)" 2>/dev/null || { tail -20 "$STATE/backend.log" >&2; die "backend exited"; }
    sleep 0.5
  done
  tail -20 "$STATE/backend.log" >&2
  die "backend health check timed out"
}

start_proxy() {
  stop_pid PROXY_PID "$RIG_DIR/proxy.py"
  local port
  port="$(free_port)"
  state_set PROXY_PORT "$port"
  setsid python3 -I "$RIG_DIR/proxy.py" "$port" "$(state_get BACKEND_PORT)" "$STATE/spa" "$WEB_ROOT/dl-brand" \
    "$WEB_ROOT/dl-landing/public/heroes" \
    >"$STATE/proxy.log" 2>&1 </dev/null &
  state_set PROXY_PID "$!"
  for _ in $(seq 1 20); do
    if curl -fsS -o /dev/null "http://127.0.0.1:$port/coaching/" 2>/dev/null; then
      echo "rig: SPA and API on $(base_url)/coaching/"
      return
    fi
    sleep 0.25
  done
  die "proxy did not start"
}

main() {
  ensure_secret
  start_postgres
  run_migrations
  seed
  [ "${1:-}" = "db" ] && return
  [ "${RIG_SKIP_BUILD:-0}" = "1" ] && [ -x "$STATE/bin/ddc-website-backend" ] || build_backend
  [ "${RIG_SKIP_BUILD:-0}" = "1" ] && [ -f "$STATE/spa/index.html" ] || build_spa
  start_mock_api
  start_backend
  start_proxy
}

main "$@"
