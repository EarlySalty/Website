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

## Round 3 (BLOCK, gate-jahr-r4)

Class A: every yearly message figure read from `activity.message_metadata_events` bounded by `b.lo`/`b.hi`.
- Pattern: `message_metadata_events` with `b.lo` and `b.hi` in `builds/backend-rust/src/wrapped/sql/*.sql`. Members: `text.sql` 'messages', `profile.sql` CTE t, `community.sql` CTE t. All 3 fixed.
- Fix: CTE `b` now carries `ye` and `cov`. `cov` is true when the guild's first event is no later than `lo + 1 day`.
- Covered: count the events in `[lo, hi)`. Not covered: the origin/main formula (lifetime `message_activity` minus events from `ye` on). Opt-out and bot exclusions are the same as before on both paths.
- Exempt: `text.sql` CTE m (line 10) and the other event-based blocks (months, channels, active days). They are unchanged from main.
- Live read-only proof (q.sh, PREPARE of the real files, guild 1289721245281292288):
  - `cov` is false for 2025 and 2026 and true for 2027 and 2028. First event: 2026-07-02.
  - 2026 community: `{"messages": 58578, "active_members": 3159, ...}`. This is identical to origin/main.
  - With `cov` forced true: 34365 messages, the same as a direct event count. So the events path works.
  - Profile for user 662995601738170389, 2026: identical to main (text_rank 1, text_users 2826).
  - Text: identical to main (messages 7833); a user without data gives null.
  - EXPLAIN ANALYZE community 2026: 275 ms. The `min()` uses an index-only scan on `(guild_id, occurred_at)`.

Class B: user-facing text per 404 case of `/api/wrapped/me` (`dl-wrapped/wrapped.js`).
- Pattern: branching on backend `detail` text. Before: 1 member (match on 'Aktivitätsdaten'). After: 0.
- The page now decides by year, with `FIRST_YEAR = 2026` mirroring `mod.rs`:
  - year < FIRST_YEAR: "Kein Wrapped für {year}" / "Wrapped gibt es erst ab 2026."
  - year > defaultYear(): the 1-November text.
  - otherwise: the too-little-data text.
- Browser (T3 preview, local stub, 390 and 1280 px), overflow 0 everywhere:
  - `?year=2025`: "Wrapped gibt es erst ab 2026."
  - `?year=2031`: the 1-November text.
  - `?year=2026`: "Noch kein Wrapped für dich".
- Page-walk evidence patterns in `ziele.json`: none quote the changed lines.

Checks: clippy --all-targets 0 warnings, rustfmt --check clean, `cargo test --bin ddc-website-backend wrapped::` 8 passed, node --check ok.
