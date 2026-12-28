# Merge gate

## Round 1 (cc5b99b, BLOCK)

Findings: replay date range wrong on the page and in article.md (both medium, cause `untested`), replay summary in llms-full.txt omits the exception and the match mode (low).

Class: a statement about evidence or provenance typed by hand instead of derived from, or asserted against, the archived source file.

## Twin sweep before round 2

Pattern over added lines of `git diff origin/main` in build_post.py: day-month dates, number words, `300 Sekunden`, `BarrackBossLane`.

| Member | Status |
|---|---|
| Replay date range, match mode, exception count, guardian health | fixed: derived from meta.json and evidence.json |
| "keine Replays für das Fenster" | fixed: derived from window_demo_check.txt (3 matches, HTTP 404) |
| Dump partition and data stand, base query date | fixed: derived from dump_files.json and retrieved_at |
| "vier zur Base-Guardian-Ergänzung" (there are five) | fixed: derived from the published SQL files |
| llms-full.txt replay line | fixed: build fails when it differs from the derived sentence |
| "sechs/zwei Base Guardians" | covered by the assert on guardians_per_lane_team |
| "300 Sekunden", "zwölf Spieler", BarrackBossLane ids | exempt: query parameters, present in the archived SQL |
| 16./21./22. September, "drei zur Erstauswertung" | exempt: text of chapters 1 to 5 already on main, three first queries exist |
