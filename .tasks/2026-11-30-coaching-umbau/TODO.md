# TODO: area B website proof (integration worker)

State 2026-11-30, branch feat/coaching-umbau, worktree /home/nathanael/.worktrees/coaching-umbau-web.

Integration worker steps 1 to 7: done (see PROOF.md for every AC row and the evidence files).
- [x] 1. proof/screens-metrics.txt regenerated (123 shots), proof/screens-check.txt 0 failures
- [x] 2. every shot viewed; blank page intro (Moli runs no CSS animations, shots now use reduced motion) and empty hero
  portraits (rig proxy did not serve /heroes) fixed in the rig; no product defect found
- [x] 3. proof/precheck-db.txt (0 changed tables after 6 pre-check calls, positive control 1 insert)
- [x] 4. proof/ac29.txt (0 admin host hits, no claim path)
- [x] 5. fmt, clippy -D warnings, backend suite 182 passed, dl-coaching build, lint, 32 tests green
- [x] 6. PROOF.md, rig/README.md
- [x] 7. committed and pushed

## Merge and deploy state (2026-12-01)

Schema is live: Deadlock-Bots main 39b3a2c6 (all four coaching migrations, byte-identical to bot branch ca9701f9)
applied via dl-central-migrate on 2026-12-01 22:04 CET; `proof/live-schema-gap.txt` reran with 0 errors, so gate
finding 9 is closed. Old bot `deadlock-bot-rust` stayed up with an empty error journal.
Main orchestrator decision (2026-12-01): HOLD this branch until launch. Deploying it while the old bot runs is safe
but user-visibly misleading (wish-coach DM, thread/card/role texts, /coach/hilfe, vacation hint, /coach and /leitung
matching numbers all describe new-bot behaviour). Web, docs and bot ship together at launch.

## Gate state (2026-11-30)

Round 4 BLOCK on fa99543. Round-four review done: triage, Fable second opinion, one fixer pass (536db79..95f5873), plus
4dbd047 (German 404/409 server texts stay visible). Final round BLOCK (2026-12-01): English guard and helper details
(`require_coach_user` "Coach only" and twins in auth.rs, coaching.rs, platform.rs, error.rs) reached the SPA; fixed as a
class, see API.md "Error texts". That was the final round; another gate run needs the user's decision (ABLAUF.md).
If approved, run it right before launch on the then-current origin/main (schema precondition is met since 2026-12-01).
Open outside this branch: the docs branch `feat/coaching-so-laeufts` may carry the old wish-coach texts (owner and
vacation exceptions missing); align it before launch.

## Sub-orchestrator B, after the integration worker

Already on the branch: BE-1, BE-2, FE-1, FE-2, rig. Docs branch feat/coaching-so-laeufts at f795c5e.
1. Fresh integration worker finishes steps 1 to 7 above.
2. One independent critic on the integrated SHA, then gate-review for the web and docs worktrees with gate-learning and a fresh fixer per round.
3. Handover to the main orchestrator. Contract points to raise:
   - owner predicate `COACHING_OWNER_DISCORD_IDS`, because core.meta_users has no admin row
   - pre-check `{request_id}` is bot_request_id
   - role name „Coaching aktiv“ vs live "Coaching Zugriff"
   - 1c0338c closed two public holes (GET /api/coaching/requests, POST coaches/profile) without an Ursache block
   - the bot stores sessions without coachee_id (area A)
   - Brain audit hashes of the docs pages need a re-audit at launch

## Gate round 1 fixer, contract points and backlog

Gate #41 (done in round 3): the removed Spieler-Akte was the only view of `coach_only` session protocols and of the
coachee `current_focus`. `GET coach/coachings/{session_id}` now returns `protocols` (private and legacy NULL-visibility
notes of that coachee, own only for a coach, all for the owner) and `player.current_focus`; the coaching page shows
them read-only under „Frühere Protokolle“. Guard: backend test
`coaching_detail_shows_only_own_private_protocols_and_focus`.
Decided (user, 2026-11-30): a `shared_with_user` note always belongs to a session of that coachee, coach and player
both see it, and it stays until the player deletes it. The notes endpoints enforce this (API.md), the player deletes
via `DELETE me/notes/{id}`. Guard: backend test `shared_notes_need_a_session_and_only_the_player_deletes_them`.

Backlog (gate NITs left on purpose):
- #86, #88, #92, #95, #106 from the round 1 gate output
- #78/#85/#105: the coach profile PATCH writes `apply_profile_patch` and the column update in two statements without a
  transaction; a failure between them leaves a half saved profile
- scrim evidence links (`ScrimCommandCenterPage.tsx`, `evidence.url`) render a scrim backend URL as href without a
  scheme check; scrim code is outside this branch
- rows with coach_id NULL (written by the admin-host header admin, as on main through `acting_coach_id`, and legacy
  rows) still drop out of `notifications_due` (INNER JOIN on coaches) and the 'mine' appointment list
- English 400/403/404 details on SPA-reachable scrim proxy paths (`routes/scrim_proxy.rs`, list in API.md
  "Error texts"); scrim code is outside this branch
- upstream calls that still drop the reqwest error: `scrim_upstream.rs:82`, `video.rs:276/390/400` (outside this branch)
