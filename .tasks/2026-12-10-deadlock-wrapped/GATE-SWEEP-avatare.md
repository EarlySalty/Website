# Gate sweep: feat/wrapped-twitch-avatare

## Round 1 (mechanical): hard-coded timeout
Pattern: `Duration::from_` and `timeout(` in `git diff origin/main...HEAD`.
Members: 1 (wrapped/twitch.rs avatar request). Fixed: timeout from `TWITCH_INTERNAL_API_TIMEOUT_MS` (config, default 8000).

## Round 2: external person images without CSP allowance and without load-failure fallback
Pattern A: every `<img` in dl-wrapped/wrapped.js whose src comes from a person `avatar_url`.
Members: 2 (avatar() and the crew mosaic tile). Both now carry `data-initials`; a capture-phase `error` listener swaps a failed image for the initials. Hero cover, hero tiles and world backdrop use local assets: exempt.

Pattern B: every image host `safeImg` accepts versus the live CSP img-src of /wrapped.
- cdn.discordapp.com: allowed.
- static-cdn.jtvnw.net: added by Caddy branch fix/wrapped-twitch-img-csp (d696f80, dedicated /wrapped CSP, test in tests/wrapped-routes.test.mjs).
- media.discordapp.net: the backend only emits cdn.discordapp.com URLs (payload.rs avatar_url), so no URL of that host reaches the page; the initials fallback covers it anyway.

Browser proof (T3 preview, demo data with one valid and one dead jtvnw URL per row): scene 12 at 1280 px and scene 14 at 390 px, valid images load (naturalWidth 70), dead ones show the initial, overflow 0.

## Round 3: CSP allowance not provided at HEAD
The allowance lives in the Caddy repo, not in this one. State now:
- Caddy branch fix/wrapped-twitch-img-csp got ALLOW and is on caddy-config master as d696f80.
- Deployed to /etc/caddy/Caddyfile as a patch on the live file (validated, reloaded, caddy active; backup /etc/caddy/Caddyfile.bak-wrapped-csp-20261210).
- Live check: `curl -sI https://deutsche-deadlock-community.de/wrapped/` returns exactly one Content-Security-Policy with `img-src 'self' data: https://cdn.discordapp.com https://static-cdn.jtvnw.net`; /impressum keeps the generic CSP without jtvnw; / answers 200.
So the Twitch images this branch emits are allowed live before this branch merges.
