#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

OUT="${1:-/dev/stdout}"
API="$(base_url)/coaching/api"
COACH="$("$RIG_DIR/session.sh" coach)"
DIRECT="http://127.0.0.1:$(state_get BACKEND_PORT)/api/coaching/platform/internal/requests"
SNAP="$STATE/precheck-snap"
fails=0

snapshot() {
  rig_psql -At -F ' ' -c "SELECT schemaname || '.' || relname, n_tup_ins, n_tup_upd, n_tup_del
    FROM pg_stat_user_tables ORDER BY 1" >"$1"
}

diff_snap() {
  python3 -I -c '
import sys
def load(p):
    return {l.split()[0]: tuple(map(int, l.split()[1:])) for l in open(p) if l.strip()}
a, b = load(sys.argv[1]), load(sys.argv[2])
rows = [(k, tuple(y - x for x, y in zip(a.get(k, (0, 0, 0)), v))) for k, v in b.items()]
rows = [(k, d) for k, d in rows if any(d)]
for k, d in rows:
    print("     %s ins=%d upd=%d del=%d" % (k, *d))
print("     changed tables: %d" % len(rows))
' "$1" "$2"
}

body_summary() {
  python3 -I -c 'import json,sys;d=json.load(open(sys.argv[1]));print("available=%s matches=%d" % (d.get("available"), len(d.get("matches") or [])))' "$STATE/proof-body"
}

settle() {
  sleep 11
}

: >"$OUT"
echo "# pre-check DB proof against the throwaway rig DB $(state_get PG_PORT), $(date -u +%FT%TZ)" >>"$OUT"
echo "# 9001 belongs to a player without Steam link, 9002 and 9003 to one with a link; match data comes from mock_upstream.py" >>"$OUT"
echo "# method: pg_stat_user_tables n_tup_ins/upd/del per table, 11s settle so backend stats flush" >>"$OUT"

settle
snapshot "$SNAP.0"
for id in 9001 9002 9003; do
  code="$(curl -s -o "$STATE/proof-body" -w '%{http_code}' -b "ddc_session=$COACH" "$API/coaching/platform/requests/$id/precheck")"
  echo "coach    GET /coaching/platform/requests/$id/precheck -> $code $(body_summary)" >>"$OUT"
  code="$(curl -s -o "$STATE/proof-body" -w '%{http_code}' -H "X-Internal-Token: $(cat "$STATE/internal_token")" "$DIRECT/$id/precheck")"
  echo "internal GET /api/coaching/platform/internal/requests/$id/precheck -> $code $(body_summary)" >>"$OUT"
done
grep -q 'requests/9001/precheck -> 200 available=False matches=0' "$OUT" || fails=$((fails + 1))
grep -q 'requests/9002/precheck -> 200 available=True matches=[1-9]' "$OUT" || fails=$((fails + 1))
settle
snapshot "$SNAP.1"
echo "## delta after 6 pre-check calls (want 0 changed tables)" >>"$OUT"
delta="$(diff_snap "$SNAP.0" "$SNAP.1")"
echo "$delta" >>"$OUT"
grep -q 'changed tables: 0$' <<<"$delta" || fails=$((fails + 1))

echo "## positive control: one note POST must show up (want coaching.session_notes ins=1)" >>"$OUT"
code="$(curl -s -o "$STATE/proof-body" -w '%{http_code}' -X POST -b "ddc_session=$COACH" -H 'Content-Type: application/json' \
  -d '{"content":"rig precheck control","visibility":"coach_only"}' "$API/coaching/platform/coachees/rig-coachee-1/notes")"
echo "coach    POST /coaching/platform/coachees/rig-coachee-1/notes -> $code" >>"$OUT"
settle
snapshot "$SNAP.2"
delta="$(diff_snap "$SNAP.1" "$SNAP.2")"
echo "$delta" >>"$OUT"
grep -q 'coaching.session_notes ins=1' <<<"$delta" || fails=$((fails + 1))

note_id="$(python3 -I -c 'import json,sys;print(json.load(open(sys.argv[1]))["id"])' "$STATE/proof-body")"
code="$(curl -s -o /dev/null -w '%{http_code}' -X DELETE -b "ddc_session=$COACH" "$API/coaching/platform/notes/$note_id")"
echo "cleanup  DELETE control note -> $code" >>"$OUT"
rm -f "$SNAP".*
echo "# failures: $fails" >>"$OUT"
[ "$fails" -eq 0 ]
