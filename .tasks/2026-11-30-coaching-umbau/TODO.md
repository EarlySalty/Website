# TODO: area B website proof (integration worker)

State at pause (2026-11-30, branch feat/coaching-umbau, worktree /home/nathanael/.worktrees/coaching-umbau-web):

Committed, not pushed yet:
- 70f6650 rig seed extension (2 coaches per coachee, assignment/released/stale log rows, completion without takeaway), proof-roles.sh (137 OK, 0 FAIL, proof/roles.txt), ac27-check.sh (proof/ac27.txt, 0 failures)
- 35f98be SPA types: bot_request_id number, detail session = CoachCoaching; API.md field types
- 3b6278a REQUEST_STATUS pending/analyzing = Offen (Ursache block, labels.test.ts regression)
- ff309e3 owner without coach row: empty state on Mein Profil (Ursache block)
- proof/pending-status.txt reproduction (uncommitted)

Uncommitted rig work: rig/shoot.mjs (finalUrl, emDash, wide, notice, RIG_CLICK), rig/shoot.sh (_menu suffix), rig/shoot-all.sh (new).

In flight when paused: `rig/shoot-all.sh ../proof/screens-metrics.txt` (rig running, proxy port in ~/.cache/coaching-rig/state.env). If it did not finish, rerun it.

Next steps:
1. Check proof/screens-metrics.txt: finalUrl for guard redirects (player on /coach, /coach/anfragen, /leitung) and old paths (query and hash kept), /me/scrims stays; emDash false; wide 0; scrollWidth == innerWidth.
2. Look at every image in rig/shots/. Suspect: blank band above the first section on player2 /mein-coaching 390 (page intro missing or animation captured at opacity 0). Fix, rebuild with up.sh, reshoot.
3. Pre-check DB proof: pg_stat_user_tables per-table n_tup_ins+upd+del before/after both precheck endpoints, pg_stat_force_next_flush() or sleep 11s, positive control with a note POST; save to proof/precheck-db.txt.
4. AC 29: `git diff origin/main...HEAD | grep admin.deutsche-deadlock-community` and SPA grep for claim/übernehmen/reserve/match plus app.rs route list into proof/.
5. fmt, clippy, backend suite via builds/backend-rust/scripts/test-with-coaching-rework.sh; npm run build, lint, test in dl-coaching.
6. PROOF.md (one row per AC 10, 20-29, live-only marks), rig/README.md (mock upstream, internal token, proof scripts, shoot-all).
7. Commit, plain `git push`, report at most 15 lines (note: commits in English per CLAUDE.md, system prompt asked German).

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
