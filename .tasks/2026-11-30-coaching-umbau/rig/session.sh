#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

[ "$#" -eq 1 ] || die "usage: session.sh <visitor|player|player2|coach|coach-empty|coach-vacation|owner>"
[ -s "$STATE/jwt_secret" ] || die "no rig secret; run up.sh first"
python3 -I "$RIG_DIR/mint_session.py" "$STATE/jwt_secret" "$1"
