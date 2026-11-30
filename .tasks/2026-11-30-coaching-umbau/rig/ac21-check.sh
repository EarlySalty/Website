#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

OUT="${1:-/dev/stdout}"
API="$(base_url)/coaching/api/coaching"
PLAYER="$("$RIG_DIR/session.sh" player2)"
COACH="$("$RIG_DIR/session.sh" coach)"
fails=0

send() {
  local cookie="$1" method="$2" path="$3" body="$4" code
  code="$(curl -s -o "$STATE/proof-body" -w '%{http_code}' -X "$method" -b "ddc_session=$cookie" \
    -H 'Content-Type: application/json' -d "$body" "$API$path")"
  [ "$code" = 400 ] || fails=$((fails + 1))
  printf '%-6s %-28s %-80s %s (want 400) %s\n' "$method" "$path" "$body" "$code" "$(head -c 120 "$STATE/proof-body")" >>"$OUT"
}

: >"$OUT"
echo "# AC 21: the server accepts only the fixed choices, $(date -u +%FT%TZ)" >>"$OUT"
before="$(rig_psql -At -c 'SELECT count(*) FROM coaching.requests')"
send "$PLAYER" POST /requests '{"rank":"Seeker","current_problems":"x","experience_key":"profi","time_keys":["flexibel"]}'
send "$PLAYER" POST /requests '{"rank":"Seeker","current_problems":"x","experience_key":"neu","time_keys":["nachts"]}'
after="$(rig_psql -At -c 'SELECT count(*) FROM coaching.requests')"
echo "coaching.requests rows before=$before after=$after (want equal)" >>"$OUT"
[ "$before" = "$after" ] || fails=$((fails + 1))
send "$COACH" PATCH /platform/coaches/me '{"coach_experience":"guru"}'
send "$COACH" PATCH /platform/coaches/me '{"time_keys":["nachts"]}'
send "$COACH" PATCH /platform/coaches/me '{"rank_min":"Gott"}'
echo "# failures: $fails" >>"$OUT"
[ "$fails" -eq 0 ]
