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
