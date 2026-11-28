#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
UNIT_SOURCE="$ROOT_DIR/deploy/systemd"
UNIT_TARGET="${UNIT_TARGET:-/etc/systemd/system}"
UNITS=(
  deadlock-website-backend.service
  deadlock-website-backend-failure-notify.service
  deadlock-website-backend-restart.service
  deadlock-website-backend-restart.timer
)

if [[ -e "${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user/deadlock-website-backend.service" ]]; then
  echo "Alte Benutzer-Unit deadlock-website-backend.service existiert noch; zuerst entfernen." >&2
  exit 1
fi

changed=0
for unit in "${UNITS[@]}"; do
  if ! cmp --silent "$UNIT_SOURCE/$unit" "$UNIT_TARGET/$unit"; then
    sudo -n install -m 0644 -o root -g root "$UNIT_SOURCE/$unit" "$UNIT_TARGET/$unit"
    changed=1
  fi
done
if [[ "$changed" == "1" ]]; then
  sudo -n systemctl daemon-reload
fi
sudo -n systemctl enable deadlock-website-backend.service deadlock-website-backend-restart.timer >/dev/null
sudo -n systemctl start deadlock-website-backend-restart.timer
