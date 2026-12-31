#!/usr/bin/env bash
# Veröffentlichung und Wiederanlauf sind getrennte Schritte: nur hier bauen.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RELEASE_ROOT=/opt/deadlock/website-backend
cargo_bin="$(command -v cargo || echo "$HOME/.cargo/bin/cargo")"
cd "$ROOT_DIR"
mkdir -p "$RELEASE_ROOT/releases"
"$ROOT_DIR/scripts/run_builds_backend.sh" --check-deploy
release_sha="$(git -C "$ROOT_DIR" rev-parse HEAD)"
release_stage=""
link_stage="$RELEASE_ROOT/.current-$release_sha-$$"
trap 'if [[ -n "$release_stage" ]]; then rm -rf "$release_stage"; fi; rm -f "$link_stage"' EXIT
if [[ -e "$RELEASE_ROOT/releases/$release_sha" ]]; then
  if [[ "$(cat "$RELEASE_ROOT/releases/$release_sha/source-sha.txt")" != "$release_sha" ]] || ! (cd "$RELEASE_ROOT/releases/$release_sha" && sha256sum --check --status SHA256SUMS); then
    echo "Vorhandenes Release stimmt nicht mit seinem Manifest überein." >&2
    exit 1
  fi
else
  CARGO_SLOT_DEPLOY=1 CARGO_SLOT_DEPLOY_NAME=website-backend:ddc-website-backend \
    cargo-slot build --release --locked --manifest-path "$ROOT_DIR/builds/backend-rust/Cargo.toml"
  target_directory="$("$cargo_bin" metadata --no-deps --format-version 1 --manifest-path "$ROOT_DIR/builds/backend-rust/Cargo.toml" | jq -er '.target_directory')"
  release_stage="$(mktemp -d "$RELEASE_ROOT/releases/.staging.XXXXXXXX")"
  install -m 0755 "$target_directory/release/ddc-website-backend" "$release_stage/ddc-website-backend"
  printf '%s\n' "$release_sha" > "$release_stage/source-sha.txt"
  (cd "$release_stage" && sha256sum ddc-website-backend > SHA256SUMS)
fi
# Auch nach dem Build müssen Quelle und geprüfte Freigabe noch zusammenpassen.
"$ROOT_DIR/scripts/run_builds_backend.sh" --check-deploy
if [[ "$(git -C "$ROOT_DIR" rev-parse HEAD)" != "$release_sha" ]]; then
  echo "Git-Stand während des Builds verändert; Veröffentlichung abgebrochen." >&2
  exit 1
fi

exec 9>"$RELEASE_ROOT/.deploy.lock"
if ! flock --wait 600 9; then
  echo "Ein anderer Website-Deploy veröffentlicht seit zehn Minuten; Veröffentlichung abgebrochen." >&2
  exit 1
fi
if [[ -e "$RELEASE_ROOT/current" && ! -L "$RELEASE_ROOT/current" ]]; then
  echo "Release-Ziel current ist kein Symlink; Veröffentlichung abgebrochen." >&2
  exit 1
fi
previous_release="$(readlink "$RELEASE_ROOT/current" || true)"
previous_sha="${previous_release##*/}"
if [[ -n "$previous_sha" && "$previous_sha" != "$release_sha" ]]; then
  git -C "$ROOT_DIR" fetch --quiet origin main
  if ! git -C "$ROOT_DIR" merge-base --is-ancestor "$previous_sha" "$release_sha"; then
    if git -C "$ROOT_DIR" merge-base --is-ancestor "$release_sha" "$previous_sha"; then
      echo "Live ist schon $previous_sha, das diesen Stand enthält; nichts installiert." >&2
      exit 81
    fi
    echo "Live-Stand $previous_sha gehört nicht zur Historie von $release_sha; Veröffentlichung abgebrochen." >&2
    exit 1
  fi
fi
if [[ -n "$release_stage" && ! -e "$RELEASE_ROOT/releases/$release_sha" ]]; then
  mv -T "$release_stage" "$RELEASE_ROOT/releases/$release_sha"
fi
ln -s "releases/$release_sha" "$link_stage"
"$ROOT_DIR/scripts/install_backend_units.sh"
mv -Tf "$link_stage" "$RELEASE_ROOT/current"
if ! sudo -n systemctl restart deadlock-website-backend.service || ! curl --fail --silent --show-error --max-time 5 --retry 10 --retry-delay 1 --retry-connrefused http://127.0.0.1:8772/api/health; then
  echo "Neues Release nicht gesund; vorheriges Release wird wiederhergestellt." >&2
  if [[ -n "$previous_release" ]]; then
    ln -s "$previous_release" "$link_stage"
    mv -Tf "$link_stage" "$RELEASE_ROOT/current"
    sudo -n systemctl restart deadlock-website-backend.service
  else
    rm -f "$RELEASE_ROOT/current"
    sudo -n systemctl stop deadlock-website-backend.service
  fi
  exit 1
fi
