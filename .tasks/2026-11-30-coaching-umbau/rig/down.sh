#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

stop_pid PROXY_PID "$RIG_DIR/proxy.py"
stop_pid BACKEND_PID "$STATE/bin/ddc-website-backend"
stop_pid MOCK_API_PID "$RIG_DIR/mock_upstream.py"
docker_cmd rm -fv "$PG_CONTAINER" >/dev/null 2>&1 || true
for key in PG_PASS PG_PORT MIGRATED_SHA PROXY_PORT BACKEND_PORT MOCK_API_PORT; do
  state_set "$key" ""
done
echo "rig: stopped proxy, backend and mock upstream, dropped $PG_CONTAINER"
