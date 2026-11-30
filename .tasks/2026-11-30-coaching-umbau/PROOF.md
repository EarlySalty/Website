# Area B proof (website, branch feat/coaching-umbau)

Rig: `rig/README.md`. All proof files in `proof/` were produced against the throwaway rig DB (container
`coaching-rig-pg`, seed `rig/seed.sql`, schema from `origin/feat/coaching-umbau` of Deadlock-Bots), never the live DB.
Shots in `rig/shots/` are gitignored; `rig/shoot-all.sh proof/screens-metrics.txt` regenerates them and
`python3 -I rig/check-metrics.py proof/screens-metrics.txt` checks them (`proof/screens-check.txt`). Shots run under
reduced-motion emulation because Moli does not advance CSS animations (README, known limits).

Status values: **proven in rig** (local stack, real backend, real migration, seeded data) or **live-only after launch**
(needs Discord, the bot of area A or real users).

| AC | What | Evidence | Status |
|----|------|----------|--------|
| 10 (web) | „Keine Zeit“ names show on the website, only for that request | `proof/roles.txt` coach and owner `GET /coaching/platform/coach/anfragen` (`no_time` per request); `proof/ac27.txt` no_time per coach equals `suggestion_log`; shots `coach_coaching_coach_anfragen_{390,1440}.png` | proven in rig (web part); the card part is area A, live-only |
| 20 | Public coach profile shows heroes, rank, experience, times | shots `visitor_coaching_{390,1440}.png` (coach list) and `visitor_coaching_coaches_rig_coach_voll_{390,1440}.png`; commit 886c186 | proven in rig |
| 21 | Form allows only the fixed choices for experience and times | `proof/ac21.txt` (unknown keys 400 on request and coach profile, no row written); backend tests `time_keys_are_deduplicated_and_unknown_keys_rejected`, `experience_domains_are_separate`; shot `player_coaching_anfrage_390.png` | proven in rig |
| 22 | Menu per role; player reaches no coach or Leitung page, not even by URL | `proof/roles.txt` (visitor 401, player 403 on every coach and owner GET, coach 403 on Leitung); `proof/screens-check.txt` (player on every `/coach/*` page and player and coach on `/leitung` end on `/coaching` with notice); shots `*_coaching_390_menu.png` per role | proven in rig |
| 23 | Meine Coachings shows only own players; takeaways only for player, coach, owner | `proof/roles.txt` sections "coach sees only own coachings and coachees", "two coaches on one coachee", "takeaways" | proven in rig |
| 24 | Pre-check only for coaches and only with Steam link; no match data stored | `proof/roles.txt` (player 403, foreign coach 403 on taken request, bot token 200, no token 401); `proof/precheck-db.txt` (unlinked `available=False`, linked 5 matches, 0 changed tables after 6 calls, positive control 1 insert); backend test `precheck_writes_nothing_to_the_database` | proven in rig (website side); the suggestion DM part is area A, live-only |
| 25 | Website offers no way to claim a request | `proof/ac29.txt` (no claim path in the SPA, `match_coach_to_request` requires the bot token); `proof/roles.txt` "no website path claims a request" (coach and owner 401, request 9001 unchanged) | proven in rig |
| 26 | „3 Sessions“ count, recent sessions newest first, Mein Coaching with coach name and German status | backend tests `coach_session_counts_match_both_coach_id_forms_and_completed_statuses`, `recent_sessions_order_by_started_or_created_newest_first`; `proof/pending-status.txt` plus `labels.test.ts` (pending and analyzing read „Offen“); shots `player_coaching_mein_coaching_390.png`, `player2_coaching_mein_coaching_{390,1440}.png` | proven in rig |
| 27 | Leitung shows four head numbers and the coach table matching the suggestion log; a coach sees only own numbers | `proof/ac27.txt` (every number equals the count derived from `seed.sql`, 0 failures); `proof/roles.txt` (coach 403 on Leitung, coach summary only own); shots `owner_coaching_leitung_{390,1440}.png`, `coach_coaching_coach_{390,1440}.png` | proven in rig |
| 28 | Coach FAQ channel exists and is coach-only; „So läuft's“ and „Coach-Hilfe“ are filled | SPA pages: shots `*_coaching_so_laeufts_*.png`, `coach_coaching_coach_hilfe_{390,1440}.png`; public docs page: Deadlock-Docs worktree `~/.worktrees/coaching-umbau-docs`, branch `feat/coaching-so-laeufts` at f795c5e (not part of this branch) | pages proven in rig; FAQ channel and Brain audit live-only after launch |
| 29 | No link from bot, DM or website points to the admin host | `proof/ac29.txt` (0 added lines in the branch diff outside `.tasks`, none in SPA source or build) | proven in rig (website); bot and DM links are area A |

## Other checks on this state

- `cargo fmt --check`, `cargo clippy --all-targets --all-features -- -D warnings` (via `cargo-slot`): clean.
- `builds/backend-rust/scripts/test-with-coaching-rework.sh`: 193 passed, 0 failed, 1 ignored (round 4, includes
  `coach_queue_matches_both_assignment_id_forms` and the extended `db.rs` migration guard test).
- `dl-coaching`: `npm run build`, `npm run lint`, `npm test` (38 of 38, round 4) green.
- `proof/screens-check.txt`: 123 shots, 0 failures: every shot without em dash, without horizontal page overflow,
  without failed response, with the expected final URL. Two tolerances, both checked by eye on the shots: the Leitung
  coach table is wider than the viewport inside its `overflow-x: auto` wrapper (`.data-table-wrap`), and the owner gets
  a 404 on `platform/coaches/me` because the owner has no coach row (round 4: Übersicht shows only the
  „Kein Coach-Profil“ note and no numbers, the menu hides Mein Profil for an owner without scrim coach rights; shots
  `owner_coaching_coach_{390,1440}.png` and `coach_coaching_coach_{390,1440}.png` reshot on 77c52e2 and viewed).
- Gate round 3: shots `{coach,owner}_coaching_coach_coachings_rig_session_9003_{390,1440}.png`,
  `{coach,owner}_coaching_coach_termine_{390,1440}.png`, `{coach,owner}_coaching_coach_coachings_{390,1440}.png`
  viewed: coach sees the create forms and only own „Frühere Protokolle“ (1) plus „Aktueller Fokus“, owner without
  coach row sees no create form, the profile note and every coach's protocols (2); scrollWidth equals innerWidth, no
  em dash, no wide element, no failed response on all 12. API: owner `coach/summary` `can_author=false`, coach `true`.
  Owner Termine reshot after the intro fix (its own list is always empty without a coach row, since `scope=mine`
  matches `appointments.coach_id` against `own_ids`). `shoot-all.sh` was not rerun for round 3, so the 123-shot
  line above is the state before round 3.
- `proof/ac21.txt`, `proof/precheck-db.txt`, `proof/ac29.txt` rerun on the rig built from ab429f2 (2026-11-30T15:57Z).
  `proof/roles.txt` (141 OK, 0 failures) and `proof/ac27.txt` (header names the SHA, 0 failures) rerun in round 4 on
  the rig built from 77c52e2; the backend started there, so the migration guard accepts the migrated rig DB.
  `player_coaching_anfrage_{390,1440}.png` reshot on 77c52e2 with the new wish-coach hint.
- `proof/live-schema-gap.txt`: the live `deadlock` DB the website backend uses lacks the columns of area A's migration
  `20261130120000_coaching_rework.sql`; branch SQL fails there with `column ... does not exist`.

## Rig artifacts seen in shots, not product defects

- Page intros invisible without reduced motion: Moli does not run CSS animations (control element stays at opacity 0).
- Empty hero frame on `/coaching/`: Moli selects the AVIF source but does not decode it; the file is served 200.
- Hero portraits on `/anfrage` were empty before the rig proxy served `/heroes/*` like production Caddy does.
