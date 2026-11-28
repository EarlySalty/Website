#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

tmp_dir="$(mktemp -d)"
trap 'rm -rf "$tmp_dir"' EXIT
mkdir "$tmp_dir/caller"

printf 'INFISICAL_SERVICE_TOKEN=test-token\n' >"$tmp_dir/infisical.conf"
printf '%s\n' \
  '#!/usr/bin/env bash' \
  'printf "%s\n" "$DL_INFISICAL_READY" >"$tmp_dir/loader-ready"' \
  'printf "%s\n" "$@" >"$tmp_dir/loader-args"' \
  >"$tmp_dir/loader"
printf '%s\n' \
  '#!/usr/bin/env bash' \
  'printf "cwd=%s\nbootstrap_token=%s\n" "$PWD" "${INFISICAL_SERVICE_TOKEN:-}" >"$RESULT_FILE"' \
  >"$tmp_dir/backend"
chmod +x "$tmp_dir/loader" "$tmp_dir/backend"

(
  cd "$tmp_dir/caller"
  tmp_dir="$tmp_dir" \
    INFISICAL_MAX_ATTEMPTS=1 \
    INFISICAL_CONFIG_FILE="$tmp_dir/infisical.conf" \
    INFISICAL_LOADER="$tmp_dir/loader" \
    RUST_BACKEND_BIN="$tmp_dir/backend" \
    "$ROOT_DIR/scripts/run_builds_backend.sh"
)

[[ "$(<"$tmp_dir/loader-ready")" == "1" ]] || {
  echo "Launcher did not mark Infisical re-entry" >&2
  exit 1
}
mapfile -t loader_args <"$tmp_dir/loader-args"
[[ "${loader_args[*]}" == "--profile all -- $ROOT_DIR/scripts/run_builds_backend.sh" ]] || {
  printf 'Unexpected loader args: %s\n' "${loader_args[*]}" >&2
  exit 1
}

(
  cd "$tmp_dir/caller"
  RESULT_FILE="$tmp_dir/result" \
    DL_INFISICAL_READY=1 \
    DEADLOCK_CENTRAL_DSN=test-dsn \
    BRAIN_PG_READONLY_PASSWORD=test-password \
    BRAIN_DB_GROUP="$(id -gn)" \
    INFISICAL_CONFIG_FILE="$tmp_dir/infisical.conf" \
    RUST_BACKEND_BIN="$tmp_dir/backend" \
    "$ROOT_DIR/scripts/run_builds_backend.sh"
)

[[ "$(<"$tmp_dir/result")" == $'cwd='"$tmp_dir/caller"$'\nbootstrap_token=' ]] || {
  echo "Launcher did not exec backend from caller without bootstrap token" >&2
  exit 1
}

rm -f "$tmp_dir/result"
if (
  cd "$tmp_dir/caller"
  RESULT_FILE="$tmp_dir/result" \
    DL_INFISICAL_READY=1 \
    DEADLOCK_CENTRAL_DSN=test-dsn \
    BRAIN_DB_GROUP="$(id -gn)" \
    INFISICAL_CONFIG_FILE="$tmp_dir/infisical.conf" \
    RUST_BACKEND_BIN="$tmp_dir/backend" \
    "$ROOT_DIR/scripts/run_builds_backend.sh"
) 2>/dev/null; then
  echo "Launcher started backend without BRAIN_PG_READONLY_PASSWORD" >&2
  exit 1
fi
[[ ! -e "$tmp_dir/result" ]] || {
  echo "Backend ran although BRAIN_PG_READONLY_PASSWORD was missing" >&2
  exit 1
}

rm -f "$tmp_dir/result"
missing_group="$(getent group | while IFS=: read -r group _ gid _; do if [[ "$gid" != "0" ]] && ! id -G | tr ' ' '\n' | grep -qx "$gid"; then printf '%s\n' "$group"; break; fi; done)"
if [[ -n "$missing_group" ]]; then
  if (
    cd "$tmp_dir/caller"
    RESULT_FILE="$tmp_dir/result" \
      DL_INFISICAL_READY=1 \
      DEADLOCK_CENTRAL_DSN=test-dsn \
      BRAIN_PG_READONLY_PASSWORD=test-password \
      BRAIN_DB_GROUP="$missing_group" \
      INFISICAL_CONFIG_FILE="$tmp_dir/infisical.conf" \
      RUST_BACKEND_BIN="$tmp_dir/backend" \
      "$ROOT_DIR/scripts/run_builds_backend.sh"
  ) 2>/dev/null; then
    echo "Launcher started backend without the Brain database group" >&2
    exit 1
  fi
  [[ ! -e "$tmp_dir/result" ]] || {
    echo "Backend ran although the Brain database group was missing" >&2
    exit 1
  }
fi
