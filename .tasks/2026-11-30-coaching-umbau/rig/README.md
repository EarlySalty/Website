# Coaching proof rig (area B)

A local, throwaway stack for curling and screenshotting the coaching SPA as visitor, player, coach and owner.
It does not touch live services or the live database.

## Commands

```bash
R=/home/nathanael/.worktrees/coaching-umbau-web/.tasks/2026-11-30-coaching-umbau/rig
$R/up.sh                      # DB, migrations, seed, backend + SPA build, start backend and proxy
$R/up.sh db                   # only DB, migrations and reseed (fast, no builds, no restarts)
RIG_SKIP_BUILD=1 $R/up.sh     # restart without rebuilding when binaries exist
$R/session.sh coach           # prints the ddc_session cookie value (visitor prints nothing)
$R/shoot.sh visitor /coaching/ 390          # Moli screenshot to $R/shots/visitor_coaching_390.png
$R/down.sh                    # stop proxy and backend, drop the DB container
```

Base URL after `up.sh`: `http://127.0.0.1:$(sed -n 's/^PROXY_PORT=//p' ~/.cache/coaching-rig/state.env)/coaching/`.

Curl as a role:

```bash
B="http://127.0.0.1:$(sed -n 's/^PROXY_PORT=//p' ~/.cache/coaching-rig/state.env)"
curl -s -b "ddc_session=$($R/session.sh owner)" "$B/coaching/api/auth/me"
```

Roles for `session.sh` and `shoot.sh`: `visitor`, `player` (Spieler Eins, has a Steam link, open, matched and
completed requests, a takeaway), `player2` (Spieler Zwei, open request 9001), `coach` (Coach Voll, full profile),
`coach-empty` (Coach Leer, empty profile), `coach-vacation` (Coach Urlaub), `owner` (Discord id 662995601738170389,
JWT role `user`, not a coach row, so owner rights only come from `COACHING_OWNER_DISCORD_IDS`).

## What up.sh does

1. Postgres: container `coaching-rig-pg` (`timescale/timescaledb:2.17.2-pg16`, tmpfs, random password, random
   loopback port), same image as `Deadlock-Bots/rust/scripts/central_test_db.sh`. Uses `sudo -n docker` when the
   docker socket is not accessible.
2. Migrations: `git fetch origin feat/coaching-umbau` in `~/.worktrees/coaching-umbau-bot` (fetch only, the worktree
   is never edited), `git archive` of `rust/` at that SHA into `~/.cache/coaching-rig/migrate-src/<sha>`, build
   `dl-central-migrate` there with `cargo-slot`, run it with the same config and FD3 snapshot as
   `central_test_db.sh`. A new SHA on the branch is picked up on the next `up.sh`. Override with `RIG_BOT_REF`.
3. Seed: `seed.sql`, synthetic rows only (ids `9000...`, bot request ids 9001 to 9005, ids prefixed `rig-`),
   idempotent (deletes its own rows first), dates relative to `now()`. Covers 3 coaches, 2 players, requests in
   `analyzed`, `matched`, `completed` plus a legacy one, sessions with `coach_id` as `coaches.id` and as Discord id
   text, one completed session with a `shared_with_user` and a `coach_only` note, opt-outs, suggestion log rows and
   one `core.steam_links` row.
4. Mock upstream: `mock_upstream.py` on a free loopback port (`MOCK_API_PORT`). It stands in for deadlock-api
   (`DEADLOCK_API_BASE`: `/v1/assets/heroes`, `/v1/players/4242/match-history` with five synthetic matches, 404 for
   every other account) and for the dashboard internal API (`DASHBOARD_INTERNAL_API_BASE`: no-show ban answers
   `banned: false`). The pre-check of a Steam-linked rig player therefore returns real-shaped match data.
5. Backend: `cargo-slot build` (verify profile) of `builds/backend-rust`, binary copied to
   `~/.cache/coaching-rig/bin`, started under `env -i` on a free port with a local random JWT secret
   (`~/.cache/coaching-rig/jwt_secret`) and a local random internal token (`~/.cache/coaching-rig/internal_token`,
   used as `COACHING_BOT_TOKEN` and `TURNIER_INTERNAL_API_TOKEN`); both are rig-only, mode 600, never committed.
   `COACHING_OWNER_DISCORD_IDS` is the owner id above. Broker, turnier, scrim AI and Discord API point at
   `http://127.0.0.1:9` so nothing reaches a live service. Brain DB gets a dummy password and a missing
   socket (patch routes fail, coaching does not need them).
6. SPA: `npm run build -- --outDir ~/.cache/coaching-rig/spa` in `dl-coaching`, so `dl-coaching/dist` is untouched.
7. Proxy: `proxy.py` mirrors the production Caddy layout (`Caddy/hosts/v50671/Caddyfile`): `/coaching/api/*` strips
   `/coaching` and goes to the backend, `/coaching` and `/coaching/*` serve the build with
   `try_files {path} {path}/index.html /index.html`, `/brand/*` serves `dl-brand` and `/heroes/*` serves `dl-landing/public/heroes` (production: `dl-landing/dist`) from this worktree, everything else is 404. It drops inbound `X-Admin-*` and
   `X-Internal-Token` headers, because the backend trusts `X-Admin-Validated` from loopback peers.

## Screenshots

`shoot.sh` starts its own `moli serve` on a free loopback port, connects with `playwright-core` from
`claude-config/tools/sichtpruefung` over CDP (client only, no Chrome), sets the viewport, the `ddc_session` cookie
and `prefers-reduced-motion: reduce`, waits for network idle (4 s cap) and for every `.spinner` to disappear, writes a
full page PNG and prints one JSON line to stderr: innerWidth, scrollWidth, title, finalUrl, emDash (body text holds
U+2014), notice (`.route-notice` text), wide (elements past the right edge, not counting
content of an on-screen `overflow-x: auto|scroll` container such as `.data-table-wrap`) and every HTTP response >= 400.
`RIG_CLICK=<selector>` clicks before the shot (viewport only, file suffix `_menu`). Moli is stopped afterwards.
Shots are gitignored; open them with the Read tool.

`shoot-all.sh <metrics-file>` shoots every SPA page for visitor, player, coach and owner at 390 and 1440, the open
mobile menu per role, the player guard redirects, player2 Mein Coaching and the old-path redirects for coach and player
(query and hash kept), one metrics line per shot. `python3 -I check-metrics.py <metrics-file>` asserts the expected
finalUrl per role and path (guard redirects to `/coaching` with a notice, old paths per CONTRACT 6, `/me/scrims`
stays), no em dash, no wide element, scrollWidth equal to innerWidth and no failed response,
except the owner's 404 on `GET /coaching/api/coaching/platform/coaches/me` (no coach row; Übersicht shows zeros and
Mein Profil the „Kein Coach-Profil“ empty state from ff309e3).

## Proof scripts

All write into the file given as first argument and exit non-zero on a failure. Run them against a freshly seeded rig
(`up.sh db`), they clean up the rows they write.

- `proof-roles.sh`: every coach and owner route as every role, ownership checks on by-id writes, takeaway visibility,
  internal pre-check token, no claim path (`proof/roles.txt`).
- `ac27-check.sh`: Leitung and coach summary numbers against counts derived from `seed.sql` (`proof/ac27.txt`).
- `ac21-check.sh`: unknown experience, time and rank keys are refused by request and coach profile endpoints
  (`proof/ac21.txt`).
- `precheck-db.sh`: `pg_stat_user_tables` insert, update and delete counters before and after six pre-check calls
  (coach and bot token, linked and unlinked player) with an 11 s settle, plus a note POST as positive control
  (`proof/precheck-db.txt`).
- `ac29-check.sh`: admin host in the branch diff, SPA source and rig build, claim paths in the SPA, coaching route list
  (`proof/ac29.txt`). Needs no running rig.

## State and logs

`~/.cache/coaching-rig/`: `state.env` (ports, PIDs, DB password), `backend.log`, `proxy.log`, `*-build.log`,
`migrate-run.log`. `down.sh` only kills PIDs recorded there after checking their command line.

## Known limits

- Moli does not advance CSS animations (a 0.3 s `forwards` opacity keyframe on a blank page still reads opacity 0 after
  1.5 s), so `.animate-in-left` content such as every page intro would stay invisible. `shoot.mjs` therefore emulates
  reduced motion, which the SPA answers with `animation: none; opacity: 1`. The default motion path is covered only by
  the static keyframes (`slideInLeft` ends at opacity 1).
- Moli picks the AVIF `<source>` of the landing hero but does not decode it (`naturalWidth` 0, served 200 `image/avif`),
  so the hero frame on `/coaching/` renders empty in rig shots. The component is unchanged from main.

- The backend's `dl-central-db` path dependency resolves through `~/.worktrees/Deadlock-Bots`, a symlink to an old
  worktree without the coaching rework migration. The rig does not depend on it (schema comes from the bot branch),
  but backend tests through `dl_central_db::testing` would not see the new columns.
- If the backend or SPA does not build because other agents are mid-edit, `up.sh` stops with the build log tail;
  retry later.
