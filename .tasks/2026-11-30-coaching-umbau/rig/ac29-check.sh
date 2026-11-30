#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

OUT="$(realpath "${1:-/dev/stdout}")"
BASE="${AC29_BASE:-origin/main}"
SPA="$WEB_ROOT/dl-coaching/src"
fails=0
: >"$OUT"
cd "$WEB_ROOT"
echo "# AC 29 and AC 25 greps on $(git rev-parse --short HEAD) against $BASE, $(date -u +%FT%TZ)" >>"$OUT"

echo "## added lines in git diff $BASE...HEAD that name the admin host, outside .tasks (want none)" >>"$OUT"
hits="$(git diff "$BASE"...HEAD -- . ':(exclude).tasks' | grep -E '^\+' | grep -c 'admin\.deutsche-deadlock-community' || true)"
echo "     $hits" >>"$OUT"
[ "$hits" = 0 ] || fails=$((fails + 1))

echo "## admin host anywhere in the SPA source and the rig build (want none)" >>"$OUT"
spa_hits="$(grep -rln 'admin\.deutsche-deadlock-community' "$SPA" "$STATE/spa" 2>/dev/null || true)"
echo "     ${spa_hits:-none}" >>"$OUT"
[ -z "$spa_hits" ] || fails=$((fails + 1))

echo "## SPA paths /match, /claim, /assign, /reserve in any source file (want none)" >>"$OUT"
api_hits="$(grep -rnEi '/(match|claim|assign|reserve)\b' "$SPA" --include=*.ts --include=*.tsx || true)"
echo "     ${api_hits:-none}" >>"$OUT"
[ -z "$api_hits" ] || fails=$((fails + 1))

echo "## SPA words claim/übernehmen/reserve/match, for review (text and Leitung numbers only)" >>"$OUT"
grep -rniE 'claim|übernehm|uebernehm|reserv|/match' "$SPA" --include=*.ts --include=*.tsx | grep -v '\.test\.' \
  | sed "s|$WEB_ROOT/||; s|^|     |" >>"$OUT" || true

echo "## backend routes that change a request's coach, with their guard" >>"$OUT"
grep -n -A1 '"/api/coaching/requests/{request_id}/match"' builds/backend-rust/src/app.rs | sed 's|^|     |' >>"$OUT"
grep -n 'fn match_coach_to_request' -A6 builds/backend-rust/src/routes/coaching.rs | grep -E 'fn |bot|token|require' \
  | sed 's|^|     |' >>"$OUT" || true
echo "     live check: proof/roles.txt section 'no website path claims a request' (coach and owner get 401)" >>"$OUT"

echo "## full coaching route list in app.rs" >>"$OUT"
grep -nE '"/api/coaching[^"]*"' builds/backend-rust/src/app.rs | grep -v '^[0-9]\{4,\}:' | sed 's|^|     |' >>"$OUT"
echo "# failures: $fails" >>"$OUT"
[ "$fails" -eq 0 ]
