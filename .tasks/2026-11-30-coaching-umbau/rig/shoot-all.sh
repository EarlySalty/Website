#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

OUT="${1:?usage: shoot-all.sh <metrics-file>}"
: >"$OUT"
PAGES=(/coaching/ /coaching/coaches/rig-coach-voll /coaching/anfrage /coaching/so-laeufts /coaching/mein-coaching /coaching/coach /coaching/coach/coachings
  /coaching/coach/coachings/rig-session-9003 /coaching/coach/anfragen /coaching/coach/termine /coaching/coach/profil
  /coaching/coach/hilfe /coaching/leitung)
REDIRECTS=("/coaching/me?tab=a#x" "/coaching/dashboard?tab=a#x" "/coaching/overview?tab=a#x"
  "/coaching/coachees/rig-coachee-1?tab=a#x" /coaching/me/scrims)

shot() {
  local role="$1" path="$2" width="$3" line
  line="$("$RIG_DIR/shoot.sh" "$role" "$path" "$width" 2>&1 >/dev/null | tail -1)"
  printf '%s %s %s %s\n' "$role" "$width" "${RIG_CLICK:+menu}" "$line" >>"$OUT"
}

for role in visitor player coach owner; do
  for width in 390 1440; do
    for path in "${PAGES[@]}"; do shot "$role" "$path" "$width"; done
  done
  RIG_CLICK=.mobile-menu-toggle shot "$role" /coaching/ 390
done
for path in /coaching/coach /coaching/coach/anfragen /coaching/leitung; do shot player "$path" 390; done
for width in 390 1440; do shot player2 /coaching/mein-coaching "$width"; done
for path in "${REDIRECTS[@]}"; do shot coach "$path" 390; shot player "$path" 390; done
