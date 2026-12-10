# Twin sweep before gate round 2

Searches run over `git diff origin/main` of the whole branch (including untracked new files).

| Class | Search pattern | Members | State |
|---|---|---|---|
| Lifetime counter read as a year value | `message_count` / `message_activity` in `src/wrapped/sql/*.sql` | 6 | text.sql `messages`, profile.sql rank, community.sql total: fixed (counter minus events after the year end, start before the year end). text.sql top channels and months: exempt, they sum `text_conversation_log` rows already bounded by `started_at` in the year. |
| Non-canonical partner count | `partner` in `src/wrapped` | 2 | twitch_community.sql: fixed to `is_partner_active = 1`; payload.rs only passes the field through. |
| Hard-coded site domain | `\.de/` and `deadlock\.de` in `dl-wrapped` and `src/wrapped` | 2 | index.html footer and `SITE_URL` in wrapped.js: both `DEUTSCHE-DEADLOCK-COMMUNITY.DE/WRAPPED`. |
| Optional source failure fails the whole request | `?` on calls into `twitch::`, `matches::`, `cache::community`, assets in `src/wrapped/mod.rs`, `cache.rs`, `matches.rs` | 5 | twitch::personal, linked_discord_ids, twitch::community, hero_names, rank_names: degrade and mark the build incomplete. twitch::link and the main-pool reads: exempt, they read the primary DB the endpoint cannot work without. |
| Degraded result stored in a cache | `store_payload`, `store_matches`, community row insert | 3 | store_payload only on a complete build; community row only when the Twitch part loaded; store_matches only after a successful fetch. |
| Unbounded wait on a shared limit | `acquire()` / `.lock()` in `src/wrapped` | 5 | COLD_BUILDS: fixed with a 20 s timeout and 503. TWITCH_SLOT (2x), COMMUNITY_REFRESH, asset name cache: exempt, reached only inside a cold build that holds one of the 2 COLD_BUILDS permits, so at most one waiter, and each holder is bounded by the 20 s statement timeout or the upstream HTTP timeout. |
| Cache rows outliving opt-out or expiry | writes to `website_wrapped.payloads` / `match_history` | 2 tables | purge worker every 5 min covers expiry, opted-out or deleted subjects, listed opted-out or deleted persons, old match lists and match lists of opted-out Steam accounts; test `wrapped_cache_purge_loescht_abgelaufenes_und_widersprochene_personen`. |
| Opted-out or bot users in community numbers | person-level CTEs in community.sql | 4 | voice `v`, message `lifetime`, `new_members`, active members (derived from `v` and `t`): all exclude `excluded`. Twitch community totals: exempt, no person is shown. |
| Click targets covered by overlays | `z-index` and `pointer-events` in wrapped.css | 3 | tapzones below the stage; stage passes pointer events through except links and buttons; footer `pointer-events: none`. |

## Twin sweep before gate round 3

| Class | Search pattern | Members | State |
|---|---|---|---|
| User-supplied names in narrow or single-line layouts | `esc(...name...)`, `esc(login)`, `d.user?.name` in wrapped.js; `nowrap`, `ellipsis` in wrapped.css | 12 render sites | `.scene` now passes `overflow-wrap: break-word` to all scene text (kicker "Hey …", channel names in running text, lead lines). Posters, rank names, summary lists, summary headline and face name use `overflow-wrap: anywhere` with `min-width: 0` on their grid and flex children. Remaining `nowrap`: `#foot-url` (fixed text) and `.rank .val` (numbers). The share image cuts the name to 16 characters on purpose. Hero names come from a fixed catalogue. |
| Reduced-motion override that hides the end state | `@media (prefers-reduced-motion` in wrapped.css, every `animation:` whose start frame is invisible | 8 | `.r` with `rise`, `stamp`, `wipe`, `fade`, `zoomin` (base `opacity: 0`) and bars `i` with `grow` (base `scaleY(0)`): all set to their end state. Scene, backdrop and crew focus use `transition` and reach their end state after .01 ms. Aura, grain, kenburns and the loader keep only decorative motion. |
| Absolutely placed labels inside the next block | `position: absolute` with a negative `bottom` in wrapped.css | 1 | `.bars .b small` sits at `-5.2cqw`, and `.bars` now has an `8cqw` bottom margin. Hours bars: the caption is further away, measured at 292 px. |
| Public route without a host rule | new paths in app.rs and links to them in dl-wrapped | 2 | `/api/wrapped/*` and `/wrapped/*` are on Caddy branch `feat/deadlock-wrapped`, with the test `tests/wrapped-routes.test.mjs`, and the order is in `docs/internal/deployment.md`. `/twitch-verknuepfen` and `/api/auth/discord/login` already exist on the user host. |
