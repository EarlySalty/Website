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
4. Backend: `cargo-slot build` (verify profile) of `builds/backend-rust`, binary copied to
   `~/.cache/coaching-rig/bin`, started under `env -i` on a free port with a local random JWT secret
   (`~/.cache/coaching-rig/jwt_secret`, never committed). Broker, dashboard, turnier, scrim AI and Discord API all
   point at `http://127.0.0.1:9` so nothing reaches a live service. Brain DB gets a dummy password and a missing
   socket (patch routes fail, coaching does not need them).
5. SPA: `npm run build -- --outDir ~/.cache/coaching-rig/spa` in `dl-coaching`, so `dl-coaching/dist` is untouched.
6. Proxy: `proxy.py` mirrors the production Caddy layout (`Caddy/hosts/v50671/Caddyfile`): `/coaching/api/*` strips
   `/coaching` and goes to the backend, `/coaching` and `/coaching/*` serve the build with
   `try_files {path} {path}/index.html /index.html`, `/brand/*` serves `dl-brand` from this worktree, everything else is 404. It drops inbound `X-Admin-*` and
   `X-Internal-Token` headers, because the backend trusts `X-Admin-Validated` from loopback peers.

## Screenshots

`shoot.sh` starts its own `moli serve` on a free loopback port, connects with `playwright-core` from
`claude-config/tools/sichtpruefung` over CDP (client only, no Chrome), sets the viewport and the `ddc_session`
cookie, waits for network idle, writes a full page PNG and prints innerWidth, scrollWidth and every HTTP response
>= 400 to stderr. Moli is stopped afterwards. Shots are gitignored; open them with the Read tool.

## State and logs

`~/.cache/coaching-rig/`: `state.env` (ports, PIDs, DB password), `backend.log`, `proxy.log`, `*-build.log`,
`migrate-run.log`. `down.sh` only kills PIDs recorded there after checking their command line.

## Known limits

- The backend's `dl-central-db` path dependency resolves through `~/.worktrees/Deadlock-Bots`, a symlink to an old
  worktree without the coaching rework migration. The rig does not depend on it (schema comes from the bot branch),
  but backend tests through `dl_central_db::testing` would not see the new columns.
- If the backend or SPA does not build because other agents are mid-edit, `up.sh` stops with the build log tail;
  retry later.
