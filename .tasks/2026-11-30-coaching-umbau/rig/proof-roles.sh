#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

API="$(base_url)/coaching/api"
OUT="${1:-/dev/stdout}"
fails=0
declare -A COOKIES
for role in visitor player player2 coach coach-empty coach-vacation owner; do
  COOKIES[$role]="$("$RIG_DIR/session.sh" "$role")"
done

call() {
  local role="$1" method="$2" path="$3" body="${4:-}"
  local args=(-s -o "$STATE/proof-body" -w '%{http_code}' -X "$method" -b "ddc_session=${COOKIES[$role]}")
  [ -n "$body" ] && args+=(-H 'Content-Type: application/json' -d "$body")
  curl "${args[@]}" "$API$path"
}

check() {
  local role="$1" method="$2" path="$3" expect="$4" body="${5:-}" code verdict
  code="$(call "$role" "$method" "$path" "$body")"
  if [[ "$code" =~ ^($expect)$ ]]; then verdict=OK; else verdict=FAIL; fails=$((fails + 1)); fi
  printf '%-4s %-14s %-6s %-62s %s (want %s) %s\n' "$verdict" "$role" "$method" "$path" "$code" "$expect" \
    "$(head -c 160 "$STATE/proof-body" | tr '\n' ' ')" >>"$OUT"
}

created_id() {
  python3 -I -c 'import json,sys;print(json.load(open(sys.argv[1]))["id"])' "$STATE/proof-body"
}

COACH_GETS=(
  /coaching/platform/overview
  /coaching/platform/queue
  /coaching/platform/coachees
  /coaching/platform/coachees/rig-coachee-1
  /coaching/platform/coach/summary
  /coaching/platform/coach/coachings
  /coaching/platform/coach/coachings/rig-session-9003
  /coaching/platform/coach/anfragen
  /coaching/platform/requests/9004/precheck
  "/coaching/platform/appointments?scope=mine"
  /coaching/platform/coaches/me
)
OWNER_GETS=(/coaching/platform/leitung /coaching/requests)

{
  echo "# Role proof against the rig ($(date -u +%FT%TZ)), API base /coaching/api"
  echo "# columns: verdict role method path status (wanted) body head"
} >"$OUT"

echo "## visitor and player on every coach and owner GET" >>"$OUT"
for path in "${COACH_GETS[@]}" "${OWNER_GETS[@]}"; do
  check visitor GET "$path" 401
  check player GET "$path" 403
done

echo "## coach on owner GETs" >>"$OUT"
for path in "${OWNER_GETS[@]}"; do check coach GET "$path" 403; done

echo "## coach, owner on coach GETs" >>"$OUT"
for path in "${COACH_GETS[@]}"; do check coach GET "$path" 200; done
for path in "${COACH_GETS[@]}"; do
  [ "$path" = /coaching/platform/coaches/me ] && continue
  check owner GET "$path" 200
done
check owner GET /coaching/platform/leitung 200

echo "## coach scope: foreign coachee, foreign coaching, foreign pre-check" >>"$OUT"
check coach-empty GET /coaching/platform/coachees/rig-coachee-1 "403|404"
check coach-empty GET /coaching/platform/coach/coachings/rig-session-9003 404
check coach GET /coaching/platform/coach/coachings/rig-session-9005 404
check coach GET /coaching/platform/coachees/rig-coachee-2 "403|404"
check coach-empty GET /coaching/platform/requests/9003/precheck 403
check coach GET /coaching/platform/requests/9003/precheck 200
check coach-vacation GET /coaching/platform/requests/9001/precheck 200

echo "## writes: own coach succeeds, foreign coach and player are refused" >>"$OUT"
check coach POST /coaching/platform/coachees/rig-coachee-1/notes 200 \
  '{"content":"Rig-Takeaway: Minimap alle zehn Sekunden.","visibility":"shared_with_user","session_id":"rig-session-9002"}'
note_id="$(created_id)"
check coach POST /coaching/platform/coachees/rig-coachee-1/goals 200 \
  '{"title":"Rig-Ziel: weniger Tode in der Lane","session_id":"rig-session-9002"}'
goal_id="$(created_id)"
check coach POST "/coaching/platform/goals/$goal_id/milestones" 200 '{"title":"Rig-Meilenstein"}'
milestone_id="$(created_id)"
check coach POST /coaching/platform/appointments 200 \
  "{\"coachee_id\":\"rig-coachee-1\",\"scheduled_at\":\"$(date -u -d '+2 days' +%FT%T.000Z)\",\"duration_minutes\":60,\"title\":\"Rig-Termin\"}"
appt_id="$(created_id)"
for role in coach-empty player visitor; do
  want="403|404"; [ "$role" = visitor ] && want=401
  check "$role" POST /coaching/platform/coachees/rig-coachee-1/notes "$want" '{"content":"fremd","visibility":"shared_with_user"}'
  check "$role" PATCH "/coaching/platform/notes/$note_id" "$want" '{"content":"fremd"}'
  check "$role" DELETE "/coaching/platform/notes/$note_id" "$want"
  check "$role" POST /coaching/platform/coachees/rig-coachee-1/goals "$want" '{"title":"fremd"}'
  check "$role" PATCH "/coaching/platform/goals/$goal_id" "$want" '{"title":"fremd"}'
  check "$role" DELETE "/coaching/platform/goals/$goal_id" "$want"
  check "$role" POST "/coaching/platform/goals/$goal_id/milestones" "$want" '{"title":"fremd"}'
  check "$role" PATCH "/coaching/platform/milestones/$milestone_id" "$want" '{"achieved":true}'
  check "$role" DELETE "/coaching/platform/milestones/$milestone_id" "$want"
  check "$role" PATCH "/coaching/platform/appointments/$appt_id" "$want" '{"note":"fremd"}'
  check "$role" PATCH /coaching/platform/coachees/rig-coachee-1 "$want" '{"current_focus":"fremd"}'
done
check coach-empty POST /coaching/platform/appointments "403|404" \
  "{\"coachee_id\":\"rig-coachee-1\",\"scheduled_at\":\"$(date -u -d '+3 days' +%FT%T.000Z)\"}"
check coach GET "/coaching/platform/appointments?scope=all" 200
check coach-empty GET "/coaching/platform/appointments?scope=all" 200
python3 -I -c 'import json,sys;a=json.load(open(sys.argv[1]))["appointments"];print("     coach-empty scope=all sees %d appointments (want 0)"%len(a));sys.exit(1 if a else 0)' "$STATE/proof-body" >>"$OUT" \
  || fails=$((fails + 1))

echo "## takeaways: visible to own player, coach, owner; not to another player or another coach" >>"$OUT"
check player GET /coaching/platform/me 200
python3 -I -c 'import json,sys;n=json.load(open(sys.argv[1]))["notes"];v=sorted({x["visibility"] for x in n});print("     player notes: %d, visibilities %s (want only shared_with_user)"%(len(n),v));sys.exit(0 if v==["shared_with_user"] else 1)' "$STATE/proof-body" >>"$OUT" \
  || fails=$((fails + 1))
check player2 GET /coaching/platform/me 200
python3 -I -c 'import json,sys;n=json.load(open(sys.argv[1]))["notes"];print("     player2 notes: %d (want 0, takeaways belong to Spieler Eins)"%len(n));sys.exit(1 if n else 0)' "$STATE/proof-body" >>"$OUT" \
  || fails=$((fails + 1))
check owner GET /coaching/platform/coach/coachings/rig-session-9003 200
check coach-empty GET /coaching/platform/coach/coachings/rig-session-9003 404

echo "## coach sees only own coachings and coachees" >>"$OUT"
check coach GET /coaching/platform/coach/coachings 200
python3 -I -c 'import json,sys;r=json.load(open(sys.argv[1]));print("     coach coachings: %s"%[x["session_id"] for x in r]);sys.exit(0 if {x["session_id"] for x in r}=={"rig-session-9002","rig-session-9003"} else 1)' "$STATE/proof-body" >>"$OUT" \
  || fails=$((fails + 1))
check coach GET /coaching/platform/coachees 200
python3 -I -c 'import json,sys;r=json.load(open(sys.argv[1]))["coachees"];print("     coach coachees: %s"%[x["id"] for x in r]);sys.exit(0 if [x["id"] for x in r]==["rig-coachee-1"] else 1)' "$STATE/proof-body" >>"$OUT" \
  || fails=$((fails + 1))
check coach-empty GET /coaching/platform/coach/coachings 200
python3 -I -c 'import json,sys;r=json.load(open(sys.argv[1]));print("     coach-empty coachings: %s"%[x["session_id"] for x in r]);sys.exit(0 if {x["session_id"] for x in r}=={"rig-session-cancel","rig-session-leer-done"} else 1)' "$STATE/proof-body" >>"$OUT" \
  || fails=$((fails + 1))

echo "## two coaches on one coachee: each sees only own session notes" >>"$OUT"
check coach-vacation GET /coaching/platform/coachees/rig-coachee-1 200
python3 -I -c 'import json,sys;d=json.load(open(sys.argv[1]));ids=sorted({n["id"] for n in d.get("notes",[])});print("     coach-vacation notes on coachee-1: %s"%ids);sys.exit(0 if ids and all(i.startswith("rig-note-urlaub") for i in ids) else 1)' "$STATE/proof-body" >>"$OUT" \
  || fails=$((fails + 1))
check coach GET /coaching/platform/coachees/rig-coachee-1 200
python3 -I -c 'import json,sys;d=json.load(open(sys.argv[1]));ids=sorted({n["id"] for n in d.get("notes",[])});print("     coach notes on coachee-1: %s"%ids);sys.exit(0 if ids and not any(i.startswith("rig-note-urlaub") for i in ids) else 1)' "$STATE/proof-body" >>"$OUT" \
  || fails=$((fails + 1))
check coach-vacation GET /coaching/platform/coach/coachings/rig-session-9003 404
check coach GET /coaching/platform/coach/coachings/rig-session-urlaub-1 404
check player GET /coaching/platform/me 200
python3 -I -c 'import json,sys;n=json.load(open(sys.argv[1]))["notes"];ids=sorted(x["id"] for x in n);print("     player takeaways: %s (want both coaches, no private note)"%ids);sys.exit(0 if "rig-note-urlaub" in ids and "rig-note-urlaub-private" not in ids else 1)' "$STATE/proof-body" >>"$OUT" \
  || fails=$((fails + 1))

echo "## remaining coach, owner and bot routes" >>"$OUT"
check visitor POST /coaching/coaches/profile 401 '{}'
check player POST /coaching/coaches/profile 403 '{}'
for role in player coach; do
  check "$role" PATCH "/coaching/admin/applications/rig-none?status=approved" 403
done
check visitor PATCH "/coaching/admin/applications/rig-none?status=approved" 401
for role in visitor player coach owner; do check "$role" POST /coaching/surveys 401 '{}'; done
for role in coach owner; do
  check "$role" POST /coaching/platform/coaches/sync 401 '{}'
  check "$role" GET /coaching/platform/notifications/due 401
  check "$role" POST /coaching/platform/notifications/ack 401 '{}'
done
check player GET /coaching/dashboard 200
python3 -I -c 'import json,sys;d=json.load(open(sys.argv[1]));print("     player dashboard profile: %s (want null, no coach data)"%d.get("profile"));sys.exit(0 if d.get("profile") is None else 1)' "$STATE/proof-body" >>"$OUT" \
  || fails=$((fails + 1))
check coach GET /coaching/platform/requests/9002/precheck 200
check coach GET /coaching/platform/coach/coachings/rig-session-9002 200

echo "## internal pre-check on the backend port (the proxy strips X-Internal-Token)" >>"$OUT"
direct="http://127.0.0.1:$(state_get BACKEND_PORT)/api/coaching/platform/internal/requests/9001/precheck"
code="$(curl -s -o "$STATE/proof-body" -w '%{http_code}' "$direct")"
echo "     no token: $code (want 401)" >>"$OUT"; [ "$code" = 401 ] || fails=$((fails + 1))
code="$(curl -s -o "$STATE/proof-body" -w '%{http_code}' -b "ddc_session=${COOKIES[owner]}" "$direct")"
echo "     owner cookie only: $code (want 401)" >>"$OUT"; [ "$code" = 401 ] || fails=$((fails + 1))
code="$(curl -s -o "$STATE/proof-body" -w '%{http_code}' -H "X-Internal-Token: $(cat "$STATE/internal_token")" "$direct")"
echo "     internal token: $code (want 200) $(head -c 120 "$STATE/proof-body")" >>"$OUT"; [ "$code" = 200 ] || fails=$((fails + 1))

echo "## no website path claims a request" >>"$OUT"
for role in coach owner; do
  check "$role" PATCH "/coaching/requests/9001/match?coach_id=rig-coach-voll" 401
  check "$role" POST /coaching/platform/sync 401 '{}'
  check "$role" POST /coaching/sessions/rig-session-9002/end 401 '{}'
done
status_after="$(rig_psql -At -c "SELECT status || ':' || COALESCE(assigned_coach_id, '-') FROM coaching.requests WHERE bot_request_id = 9001")"
echo "     request 9001 after the claim attempts: $status_after (want analyzed:-)" >>"$OUT"
[ "$status_after" = "analyzed:-" ] || fails=$((fails + 1))

echo "## cleanup of rows written by this script" >>"$OUT"
check coach PATCH "/coaching/platform/notes/$note_id" 403 '{"visibility":"coach_only"}'
check coach DELETE "/coaching/platform/notes/$note_id" 403
check player2 DELETE "/coaching/platform/me/notes/$note_id" 404
check player DELETE "/coaching/platform/me/notes/rig-note-private" 404
check player DELETE "/coaching/platform/me/notes/$note_id" 200
check coach DELETE "/coaching/platform/milestones/$milestone_id" 200
check coach DELETE "/coaching/platform/goals/$goal_id" 200
check coach PATCH "/coaching/platform/appointments/$appt_id" 200 '{"status":"cancelled"}'

echo "# failures: $fails" >>"$OUT"
[ "$fails" -eq 0 ]
