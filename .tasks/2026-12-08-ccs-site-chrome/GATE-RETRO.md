# Gate retro after round 4, 2026-12-08

Branch `feat/ccs-site-chrome-20261208`. Rounds 1 to 4 BLOCK.

## Triage

REAL:
- R4-15 `delta-web-privacy.mjs`: the round-3 `visibilitychange` refresh rebuilt the consent form on every tab return and dropped ticked boxes and the revoke notice with its re-login link. Fixed: listener removed. State loads on page load, after every command and on bfcache `pageshow`; no manual refresh button.
- R4-1 to R4-14: same-origin links to routes this repository does not serve (`/community-clips/self/`, `/community-clips/login`, `/community-clips/studio/`, `/twitch/impressum`, `/twitch/datenschutz`, `/twitch/agb`). Fixed as a class: the serving Caddy matchers are tracked in `deploy/caddy/community-clips.caddy`, and `dl-landing/src/ccs-routes.test.mjs` fails for any link or API path in the Clip Studio pages and their scripts that has no vite input, brand file, public file or matcher. Proof with live status codes in `PROOF.md`.

TRIVIA:
- Round-1 NITs 8 to 10 (copied header CSS, two Discord invites, dead header toggles): upkeep only, unchanged.

## Retro
- Round-1 overlap was fixed for phone width only; desktop overlap came back in round 3. Lesson: check a fixed control at 390 and desktop against every content container at once.
- The round-3 fix added behaviour (auto refresh) without checking what it does to form state.
- Cross-repo links need a tracked server rule and a test in the same branch, not a prose proof.

## Second opinion

Fable (medium, 2026-12-08): track the real Caddy matchers in `deploy/` plus a test that resolves every same-origin path, cover the `/twitch/*` legal links as members of the same class, keep the proof as `PROOF.md` and this retro in the branch. R4-15 plan confirmed; no other code defect in the round-4 log.
