# Deadlock Wrapped 2026

## State (2026-12-10)
- Film template: `dl-wrapped/` (index.html, wrapped.css, wrapped.js, assets). Untracked, not deployed.
- Owner preview with real data: private artifact https://claude.ai/artifact/UMyjjVdmR3yL4FX4c9pM4N (data embedded via `<script id="wrapped-data">`, avatars stripped because the artifact sandbox blocks remote images).
- Queries used for the preview: `queries/` (read-only psql via `q.sh`, `build.py` assembles the schema-2 payload). Match history comes from api.deadlock-api.com `/v1/players/{account}/match-history`, win = `player_team == match_result`.

## Open
1. Owner feedback on look and scene order.
2. Backend `GET /api/public/me/wrapped?year=` in Rust: Discord session subject only, opt-out via core.user_privacy, Twitch via core.discord_platform_connections, filter private channels (moderator-only, bot-logs) from text top channels.
3. Entry point for members (/wrapped command or verify-channel button) and the link flow for Twitch.
4. Strip code comments from wrapped.js/wrapped.css before commit.
5. Community voice total is a raw session sum (own overlaps not merged).
