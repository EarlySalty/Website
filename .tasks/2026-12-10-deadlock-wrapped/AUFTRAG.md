# Auftrag: Deadlock Wrapped 2026 for every member

## Goal
Every Discord member of guild 1289721245281292288 logs in with Discord at `https://deutsche-deadlock-community.de/wrapped` and plays their own 2026 film. The owner approved the film look with his own data (private preview built from `queries/`).

## Scope
1. Frontend: move `/home/nathanael/repos/Website/dl-wrapped/` (untracked in the main checkout, copy it into your worktree) into the repo as is. Strip all code comments from `wrapped.js` and `wrapped.css`. Point it at the new API path below. Keep schema 2 and the scene engine; do not redesign scenes.
2. Backend in `builds/backend-rust`: `GET /api/wrapped/me?year=2026`.
   - Subject only from the Discord session (`auth::require_authenticated_user`). 401 when logged out; the page then shows a German login screen that sends to `/api/auth/discord/login?next=/wrapped` (check the `next` allowlist accepts `/wrapped`).
   - Respect the opt-out in `core.user_privacy` for the subject (friendly German "du hast der Auswertung widersprochen" state) and for every other person shown by name (buddies, chat partners, top chatters).
   - Port the SQL in `.tasks/2026-12-10-deadlock-wrapped/queries/` (`10_discord_voice.sql`, `11_discord_text.sql`, `20_twitch.sql`, community and match parts in `build.py`). Discord and community data from the central pool, Twitch only through the existing read-only `twitch_pool` and only when the subject has a verified Twitch link in `core.discord_platform_connections`. Without a link the payload carries a flag so the film shows a hint how to link (user route `/twitch-verknuepfen`).
   - Deadlock matches: for a linked Steam account (`core.steam_links`) fetch `api.deadlock-api.com/v1/players/{steam64-76561197960265728}/match-history`, keep only the year, win = `player_team == match_result`. Cache per account and year in Postgres (new migration in `builds/backend-rust/migrations` wired like the existing ones in `src/db.rs`; never edit applied ones).
   - Cache the whole computed payload per (user, year) in Postgres with a short TTL so a reload does not rerun the heavy queries. A cold request must answer in an acceptable time for a member on mobile; measure it against real data with the owner's id 662995601738170389 and one ordinary member.
   - Text top channels must not leak private or staff channels (moderator-only, bot-logs and similar). Find a real visibility source; do not hard-code a name list.
   - Avatars only from the Discord CDN (already allowed by `safeImg` in wrapped.js).
3. Serving: static `/wrapped` files and the `/api/wrapped/*` route on the user origin need Caddy entries in `/home/nathanael/repos/Caddy/hosts/v50671/Caddyfile` (site `deutsche-deadlock-community.de`, never the admin host). Write the exact Caddy snippet into `PROOF.md`; the integrator applies it. `/wrapped` is beta: unlisted, `noindex`, not in sitemap or nav.

## Not in scope
Discord command or button entry point, announcement, other years, design changes.

## Acceptance
- Logged in as the owner, `/api/wrapped/me?year=2026` returns schema 2 with numbers matching the preview values in `TODO.md`/`queries` (voice 63,944 min, 7,827 messages, Twitch and match blocks present).
- A member without Twitch or Steam link gets a valid payload; those scenes are skipped and the link hint shows.
- An opted-out member gets the opt-out state, never data.
- Logged out gets 401 and the login screen.
- No private channel names in any payload checked.
- `cargo fmt`, `clippy`, existing tests pass; gate-review ALLOW.

## Handover
Branch from `origin/main` in your own worktree under `~/.worktrees/`. Run `gate-review --repo <worktree> --base origin/main` until ALLOW, then hand back the branch (do not merge, do not deploy). Proof and the Caddy snippet go to `.tasks/2026-12-10-deadlock-wrapped/PROOF.md` in your branch.
