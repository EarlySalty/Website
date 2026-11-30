#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

API="$(base_url)/coaching/api"
OUT="${1:-/dev/stdout}"
fetch() { curl -s -b "ddc_session=$("$RIG_DIR/session.sh" "$1")" "$API$2"; }

leitung="$(fetch owner /coaching/platform/leitung)"
summaries="{\"rig-coach-voll\":$(fetch coach /coaching/platform/coach/summary),\"rig-coach-leer\":$(fetch coach-empty /coaching/platform/coach/summary),\"rig-coach-urlaub\":$(fetch coach-vacation /coaching/platform/coach/summary)}"

: >"$OUT"
echo "# AC 27 run on $(git -C "$WEB_ROOT" rev-parse --short HEAD) against the rig, $(date -u +%FT%TZ)" >>"$OUT"
python3 -I - "$leitung" "$summaries" >>"$OUT" <<'PY'
import json, sys
leitung, summaries = json.loads(sys.argv[1]), json.loads(sys.argv[2])
expected = {
    "rig-coach-voll": dict(suggestions=3, claimed=2, no_time=0, no_reaction=2, assignments=1, releases=0, completions=1, completions_with_takeaways=1),
    "rig-coach-leer": dict(suggestions=1, claimed=0, no_time=1, no_reaction=0, assignments=1, releases=0, completions=1, completions_with_takeaways=0),
    "rig-coach-urlaub": dict(suggestions=1, claimed=0, no_time=0, no_reaction=0, assignments=0, releases=1, completions=1, completions_with_takeaways=1),
}
heads = dict(open_requests=2, median_claim_hours=24.0, assignment_share=0.5, takeaway_share=round(2 / 3, 6))
fails = 0
print("# AC 27: Leitung and coach summary against counts derived by hand from seed.sql")
rows = {c["coach_id"]: c for c in leitung["coaches"]}
for coach, want in expected.items():
    for key, value in want.items():
        got_l, got_s = rows[coach][key], summaries[coach][key]
        ok = got_l == value == got_s
        fails += not ok
        print(f"{'OK' if ok else 'FAIL':4} {coach:18} {key:28} seed={value} leitung={got_l} summary={got_s}")
for key, value in heads.items():
    got = leitung["heads"][key]
    got = round(got, 6) if isinstance(got, float) else got
    ok = got == value
    fails += not ok
    print(f"{'OK' if ok else 'FAIL':4} {'heads':18} {key:28} seed={value} leitung={got}")
print(f"# failures: {fails}")
sys.exit(1 if fails else 0)
PY
