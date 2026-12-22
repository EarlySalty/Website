# Clip studio menu entry and removal of the old clip pages

## Menu
- `dl-brand/nav.js`: `Clips`, `/community-clips/`, floor `K`, between Helden and Streamer. `C` belongs to Coaching. Letter and position are the worker's choice.
- `dl-brand/speculation.json`: `/community-clips*` is excluded from prerender and prefetch, because the new link would otherwise preload a logged-in app on hover. Not in the brief, worker's choice.

## Removed
- `dl-landing/community-clips/` (4 pages), `dl-landing/src/community-clips.css`, `dl-landing/src/delta-web-*.mjs` including the test
- `dl-brand/ccs-header.mjs`, `dl-brand/ccs.css`, `dl-brand/ccs-chevron.svg` (used only by `ccs.css`)
- 4 Vite inputs, and the `test` script in `dl-landing/package.json` (its glob matched only the deleted test)
- Sitemap: neither `sitemap.xml` nor `build-sitemap.mjs` had clip entries.

## Proof of no other user
Searched `ccs-header`, `ccs.css`, `ccs-chevron`, `delta-web`, `src/community-clips.css`:
- Website: only the removed files used each other.
- Deadlock-Bots and Deadlock-Twitch-Bot, `origin/main`: no code reference; Deadlock-Bots has mentions in `.tasks` notes only. Its `static/ccs.css` is a separate file embedded in dl-bot.
- `/etc/caddy/sites/*.caddy`: no reference. `/community-clips*` goes to 127.0.0.1:8809. `/brand/*` serves the whole `dl-brand` folder, so the old brand files answer 200 until the deploy.
- Live studio start page loads `tokens.css`, `nav.css`, `world.css`, `nav.js` and the favicon from `/brand`. All are kept.

## Checks
- `npm ci && npm run build` in `dl-landing`: ok, no `dist/community-clips`.
- `node --check dl-brand/nav.js`, JSON check of `speculation.json`: ok.
- `scripts/test_deploy_devfeed_web.sh`: exit 0.
- `scripts/test-*.py` and `test_cf_analytics.py` against an export of the base commit: no failure that the base does not have. Failing on both: phase0-brand-patch, phase2-wordmark, discord-blogpost, preferred-source, transparenz-seite. `test-phase4-logo-round.py` did not run (Pillow missing).

## Menu at each size (T3 browser, `/`, `/devfeed/` and a local copy of the live studio page)
| Viewport | List visible / content px | Content before |
|---|---|---|
| 390x844 | 676 / 741 | 692 |
| 768x1024 | 785 / 785 | 733 |
| 1280x800 | 604 / 785 | 733 |
| 1280x720 | 564 / 725 | 677 |
| 1440x900 | 704 / 785 | 733 |
| 1920x1080 | 785 / 785 | 733 |

The panel stays inside the viewport everywhere, no horizontal overflow, no cut label, and Clips is visible without scrolling. Where the list scrolls, it already scrolled with 14 entries. On `/community-clips/` K is the only active entry and the indicator shows K. Subpages match through the prefix rule in `isActive`; that was read in the code, not opened.

Screenshots of the open menu come from Moli, because the T3 browser stopped producing frames after the first image. The open menu on the studio page was measured, not seen.

## Open
- Unmerged older branch `origin/feat/ccs-rebuild` contains the same removal plus a Vite proxy and a route section in `docs/internal/deployment.md`. Those two extras are not taken over here.
