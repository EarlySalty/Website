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

## Round 4 (BLOCK, gate-jahr-r5, Gate-Manager round 1)

Rebased onto origin/main 6eeaab2 first (music, save button, streak text, controls hidden on gate screens). One conflict in `docs/internal/wrapped.md`: kept the reuse doc and appended the music notes as "## Background music". `dl-wrapped/wrapped.js` merged without conflict; both sides' behaviour is present.

Class: the switch from the lifetime counter to `activity.message_metadata_events` for a yearly message figure must prove the year is complete, not only that one old event exists.
- Pattern: `cov` in CTE `b` of `builds/backend-rust/src/wrapped/sql/*.sql`. Members: `text.sql`, `profile.sql`, `community.sql`. All 3 fixed with the same expression. No other reader of `message_metadata_events` decides between the two paths.
- Cause of the residue: the Deadlock-Bots backfill (`dl-activity/src/message_archive/backfill.rs`) first registers every channel and thread in `activity.message_archive_backfill`, then pages each one newest-first. One channel can reach January while others still miss months. Live before this fix: first event 2025-10-15, 162 marker rows, 0 completed; the round 3 rule already switched 2026 to events (community 48194 instead of 58582).
- Fix: `cov` = first event <= `lo + 1 day` AND at least one marker row for the guild AND no marker row with `completed_at` NULL.
- Grant: the website backend connects as role `deadlock` (all 42 app connections in `pg_stat_activity`); `has_table_privilege('deadlock', 'activity.message_archive_backfill', 'SELECT')` is true (grant in migration 20261211100000). No blocker.
- Live read-only proof (q.sh, PREPARE of the real files, guild 1289721245281292288, 2026). Simulations replace only the marker table by a scratch subquery, nothing written:

| State | community messages | text messages (one user) | profile text_rank / text_users |
| --- | --- | --- | --- |
| origin/main | 58582 | 1812 | 7 / 2826 |
| round 3 rule | 48194 | 1798 | 4 / 1231 |
| this fix, live partial state | 58582 | 1812 | 7 / 2826 |
| simulated: all done except one channel | 58582 | 1812 | 7 / 2826 |
| simulated: no marker rows | 58582 | | |
| simulated: all channels completed | 48194 | 1798 | 4 / 1231 |

  - 2025 with all channels simulated as completed: 3565, same as main, because the first event (2025-10-15) is after 2 January.
- Docs: `docs/internal/wrapped.md` says the backfill is in progress and states the final rule; `docs/internal/deployment.md` says the backend may be deployed before the backfill ends and why.
- Known limit, not changed here: a channel the bot cannot read keeps `completed_at` NULL (`last_error = 'forbidden'`), which keeps Wrapped on the fallback. Documented in `wrapped.md`.
- Browser (T3 preview, stub on 8839, 390 and 1280 px), overflow 0 everywhere. Gate screens (login, `?year=2025`, `?year=2031`): sound, pause, deck and tap zones all hidden. Player (`?demo`): sound, pause and tap zones visible; deck visible at 1280 px (CSS shows it only from 900 px).

Checks: clippy --all-targets 0 warnings, rustfmt --check clean, `cargo test --bin ddc-website-backend wrapped::` 8 passed, node --check ok.

## Round 5 (BLOCK, gate-jahr-r6, Gate-Manager round 2)

Class: the fallback (lifetime counter `activity.message_activity` minus events after the year end) has no lower bound, so it is a valid year figure only for 2026. Round 4 tied the switch to the guild-wide backfill markers, so any later year with one marker row left NULL fell back and counted all messages since 2025-12-29.
- Pattern: `cov` in CTE `b`. Members: `text.sql` (own count), `profile.sql` (CTE `lifetime`, text rank), `community.sql` (CTE `lifetime`, message total and active_members). All 3 fixed by the same change. No other query reads `message_activity`.
- Fix: the decision moved out of SQL into Rust, once per request. `discord.rs::events_complete(year, backfill_complete)` = year start (Jan 1) >= `LIVE_CAPTURE_START` (2026-07-02, the one place it lives) OR backfill complete. `backfill_complete` comes from the round 4 rule, now in `sql/coverage.sql`. The three queries take the result as bind parameter `$N::boolean cov` (text $5, profile $4, community $3); their `lifetime`/fallback branches stay guarded by `NOT b.cov`.
- Capture start confirmed: `queries/11_discord_text.sql` header ("only from 2026-07-02") and live: the lowest event ids (1, 2, 3) occurred 2026-07-02 12:14 to 12:17 Berlin; backfilled rows have higher ids.
- Test: `wrapped::discord::tests::nur_2026_faellt_ohne_vollstaendigen_backfill_auf_den_zaehler_zurueck` covers 2026 incomplete -> fallback, 2026 complete -> events, 2027 and 2030 -> events regardless of markers.
- Live read-only proof (q.sh, PREPARE of the real files from origin/main and the worktree, guild 1289721245281292288, community plus text and profile of the 25 members with the highest counters; scripts and outputs in scratchpad `r5/`):
  - 2026 with cov false (fallback): output byte-identical to origin/main (md5 3b9b9816 for both), community 58583 messages / 3159 active (counter grew by 1 since round 4).
  - 2026 with cov true (events): community 55137 / 2160.
  - 2027 always gets cov true from Rust, markers are not read for the decision. `EXPLAIN ANALYZE` of `community.sql` for 2027 with cov true: the `message_activity` index scan of CTE `lifetime` is "never executed".
  - Marker simulated NULL for 2027: by construction `events_complete(2027, false)` is true (unit test), so the result equals the cov true run.
- Live state change since round 4: `activity.message_archive_backfill` now has 162 rows, 0 with `completed_at` NULL (completed 2026-12-11 01:38 to 01:51), first event 2024-11-06, so `coverage.sql` returns true for 2026 and the deployed branch would show 2026 on the events path (community 55137 messages, 2160 active members, instead of the counter's 58583 / 3159). That is the round 4 rule working as designed, not changed by this round. 1443 members have counter activity since 2026-01-01 but no 2026 event; whether that gap (deleted messages or channels outside the archive) is acceptable is for the orchestrator to judge.
- Docs: `docs/internal/wrapped.md` states the final rule, that the fallback is reachable only for 2026, and that an unreadable channel keeps 2026 on the fallback for good without affecting later years.

Checks: clippy --all-targets 0 warnings, rustfmt --check clean, `cargo test --bin ddc-website-backend wrapped::` 9 passed. The DB-backed `app::tests::wrapped_*` tests (run via `test-db-run dlcentral_test_wrapped -- cargo-slot test`) fail in `test_state` setup before any Wrapped code runs: "fehlende Deadlock-Bots-Migrationen: [20261130120000]", an environment mismatch between the throwaway schema and the website migration check, independent of this change.

## Round 5b (user decision)

Rule (user, 2026-12-11): Wrapped 2026 always counts messages with the counter (origin/main formula: lifetime `activity.message_activity` minus events after the year end), never with events. Every year whose start is on or after `LIVE_CAPTURE_START` (2026-07-02), so 2027 on, counts events. Reason: the Discord backfill only recovers messages that still exist; deleted messages and deleted channels are missing, so events give 55137 messages / 2160 members vs the counter's 58583 / 3159 (1443 members, mostly 1 to 2 messages before July, have no event). Live capture records every message as sent and the events are kept, so later years are complete.
- Members: `discord.rs::events_cover_year(year)` is the one decision, `(year, 1, 1) >= LIVE_CAPTURE_START`, passed as `cov` to `text.sql` ($5), `profile.sql` ($4) and `community.sql` ($3). `sql/coverage.sql` and its call are removed; the backfill markers are no longer read. Years before 2026 cannot be requested (`FIRST_YEAR`), no behaviour added for them.
- Test: `wrapped::discord::tests::jahr_2026_zaehlt_immer_ueber_den_zaehler_ab_2027_ueber_ereignisse` (2026 counter, 2027 and 2030 events).
- Docs: `docs/internal/wrapped.md` (rule and reason, backfill marker notes removed), `docs/internal/deployment.md` (no deploy-order dependency on the backfill any more).
- Live read-only proof (q.sh deadlock, PREPARE of the real SQL files from origin/main and the worktree, guild 1289721245281292288, community plus text and profile of the 10 members with the highest counters; scratchpad `r5b/`):
  - 2026: worktree with `cov = false` byte-identical to origin/main, md5 `2b57fc7b` for both outputs; community now 58589 messages / 3159 active members.
  - 2027 with `cov = true`: `EXPLAIN ANALYZE` shows the `message_activity` scans as "never executed" in `community.sql` and `profile.sql` (CTE `lifetime`) and in `text.sql` (fallback branch).

Checks: clippy --all-targets 0 warnings, `rustfmt --edition 2021 --check` clean, wrapped unit tests 9 passed.
