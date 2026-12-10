# Gate sweep: feat/wrapped-jahr-wiederverwendbar

## Round 1 (BLOCK, spec 2)

Class A: every yearly figure must be bounded at the year start and the year end.
- Pattern: `message_activity|b\.ye` in `builds/backend-rust/src/wrapped/sql/*.sql`. Before: 3 files (text.sql messages, profile.sql t, community.sql t). After: 0.
- All three now count `activity.message_metadata_events` in `[lo, hi)`.
- Exempt: other blocks already bound both ends (voice, conversations, Twitch). The current partner count (twitch_community.sql) was LOW and is left as is.
- Live read-only check for 2026: community messages 34364 new vs 58577 old. The gap is message events before 2026-07-02, which the Deadlock-Bots backfill restores. Deploy only after the backfill finished.

Class B: the year window uses one clock (Europe/Berlin) on both sides.
- Pattern: `getFullYear|getMonth\(\)` in `dl-wrapped/wrapped.js`.
- defaultYear now uses Intl with timeZone Europe/Berlin.
- Without `?year` the page no longer sends a year, so the backend decides.
- Remaining members are display only (lines 70 and 408, date formatting): exempt.
- 404 for a closed year now shows its own text instead of "too little data".

LOW fixed: the signed community note is per year (`COMMUNITY_MESSAGES`). A year without an entry skips the thanks scene.

Browser check (T3 preview, local stub API, 390 and 1280 px, overflow 0 in every state):
- `/` with no session: request `/api/wrapped/me` without a year; login gate shows "Wrapped 2026".
- `?year=2031`, closed year: shows "Kein Wrapped für 2031 ... Jedes Jahr öffnet am 1. November."
- `?year=2025`, too little data: shows the existing "Noch kein Wrapped für dich" text.

Checks: clippy 0 warnings, rustfmt clean, the wrapped:: unit tests 8 passed. The new queries ran read-only against the live DB for 2026.

## Round 2 (BLOCK, spec 1, hook)

Class: page-walk evidence patterns in `claude-config/tools/sichtpruefung/ziele.json` that quote a changed line.
- Pattern: every `belege` entry whose `datei` is under `dl-wrapped/` or `builds/backend-rust/src/wrapped/`. 4 members.
- The `*` entry for `dl-wrapped/wrapped.js` was updated to the new fetch line, in the live claude-config file only. That file has foreign uncommitted changes.
- All 4 patterns re-checked against this branch: all match.
