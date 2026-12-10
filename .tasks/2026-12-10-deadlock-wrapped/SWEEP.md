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
