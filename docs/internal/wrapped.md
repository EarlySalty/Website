# Deadlock Wrapped: running it again next year

Wrapped is a personal year film for every member of the Discord guild 1289721245281292288 at https://deutsche-deadlock-community.de/wrapped/. Members see only their own year. Names of other members appear unless they opted out in `core.user_privacy`.

Wrapped is built to be reused without code changes. This file lists what opens by itself and what you still check before announcing it.

## What opens by itself

- Each year opens on 1 November (Berlin time):
  - The backend (`builds/backend-rust/src/wrapped/mod.rs`, `latest_year`) serves every year from 2026 up to the newest open year. Other years answer 404.
  - The page (`dl-wrapped/wrapped.js`, `defaultYear`) uses the same rule.
  - `?year=2026` keeps working in later years.
- All queries take the year as a parameter (`builds/backend-rust/src/wrapped/sql/`). A year still running is counted up to now.
- Payloads are cached in Postgres per member and year for 15 minutes. Twitch profile images come from the Twitch bot. All of this works the same in every year.

## Data the film needs

| Source | Where | Kept |
| --- | --- | --- |
| Voice sessions | `activity.voice_session_log` (DB `deadlock`) | permanently |
| Discord messages per member | `activity.message_metadata_events` (DB `deadlock`) | permanently, see note |
| Text conversations, co-participants | `activity.text_conversation_log` (DB `deadlock`) | since 2026-04-17, permanently |
| Twitch watching, chat, raids, own streams | `twitch_*` tables (DB `twitch_analytics`, read only) | since early 2026 |
| Deadlock matches | api.deadlock-api.com match history, cached per account and year | live |
| Twitch profile images | Twitch bot `GET 127.0.0.1:8776/internal/twitch/v1/users/avatars`, header `X-Internal-Token` (`TWITCH_INTERNAL_API_TOKEN`) | live |

Note on messages:
- Every message figure (own count, text rank, community total) counts these events inside the year when the events are complete for that year. That holds when either:
  - the year starts on or after the start of live event capture, 2026-07-02 (`LIVE_CAPTURE_START` in `builds/backend-rust/src/wrapped/discord.rs`), so every year from 2027 on; or
  - the Deadlock-Bots backfill is complete for the guild (`sql/coverage.sql`): `activity.message_archive_backfill` has at least one row for the guild, none with `completed_at` NULL, and the guild's first event is no later than one day after 1 January (Berlin time).
- Otherwise the queries fall back to the lifetime counter `activity.message_activity` minus the events after the year end. That counter starts 2025-12-29 and has no lower bound, so it is a valid year figure only for 2026. The rule above makes the fallback reachable only for 2026: live events since 2026-07-02 are kept permanently, so later years never depend on the backfill markers. Opt-out and bot exclusions apply on both paths.
- The switch is decided once per request in Rust (`events_cover_year`, unit tested) and passed to `text.sql`, `profile.sql` and `community.sql` as the boolean `cov` in CTE `b`. The backfill pages each channel newest-first, so one channel can reach January while others still miss months; the oldest event alone proves nothing, which is why the completion marker is required for 2026.
- Until December 2026 the Discord bot deleted raw message events after 180 days. The user decided on 2026-12-10 that they are kept permanently.
- The backfill of the whole server history from Discord is in progress (started 2026-12-11). It registers every channel and thread first, then fills them one by one.
- A channel the bot cannot read keeps `completed_at` NULL with `last_error = 'forbidden'`. Such a row keeps Wrapped 2026 on the fallback for good, which is correct for 2026; later years are not affected. If the backfill otherwise finished, decide with the Deadlock-Bots owners whether that channel counts as done.
- Task folder: `.tasks/2026-12-10-discord-message-history/` in Deadlock-Bots.
- Before announcing, check that the year has message events from January onward:

```sql
SELECT date_trunc('month', occurred_at)::date, count(*)
FROM activity.message_metadata_events
WHERE occurred_at >= make_timestamptz(2027, 1, 1, 0, 0, 0, 'Europe/Berlin')
GROUP BY 1 ORDER BY 1;
```

## Checklist for the next year

1. **Data.** In November, run the query above for the new year. If a month is empty, find out why before going further.
2. **Text.**
   - `THEMES` in `dl-wrapped/wrapped.js` can get an entry for the new year, with its own cold open and outro. Without one, the `default` theme is used.
   - The signed personal note to the community is per year: `COMMUNITY_MESSAGES` in `builds/backend-rust/src/wrapped/payload.rs`. Without an entry for the new year, the "Danke" scene is skipped.
3. **Browser check.** Use the T3 preview:
   - `dl-wrapped/?demo` checks layout at 1280 px and 390 px.
   - Live `/wrapped/` checks real data with a Discord session.
4. **Routes.** These stay unchanged: Caddy `hosts/v50671/Caddyfile` (`/wrapped` with noindex, its own CSP that allows `static-cdn.jtvnw.net`, and `/api/wrapped/*` to port 8772). Wrapped is not in the sitemap and not in the navigation.
5. **Announcement.** Use the `community-ankuendigung` skill, and post only after the owner's explicit go.

## History

- 2026: beta from 2026-12-10, unlisted.
- Build notes, proofs and gate sweeps: `.tasks/2026-12-10-deadlock-wrapped/`.

## Background music

The music in `dl-wrapped/assets/audio/` comes from the GameBanana sound mod "Old Deadlock (2024) Music" by Mene1: https://gamebanana.com/sounds/92520

- File: `deadlock_2024_music_alt.zip` ("Alternate version (Complete Old Theme)"), containing `pak01_dir.vpk`
- Track: `sounds/music/music_title_155bpm.vsnd_c`, the old Deadlock (2024) main menu theme, 247 s
- Extraction: Source2Viewer-CLI 21.2 (ValveResourceFormat, `cli-linux-x64.zip`), `-i pak01_dir.vpk -f sounds/music/music_title -d`
- ffmpeg processing: trimmed to 0.30 s to 241.60 s (leading and trailing silence removed), 3 s fade-out at the end for a clean loop, linear loudness normalisation to -16 LUFS (true peak -1.5 dBTP), 48 kHz stereo
- Output: `wrapped-theme.ogg` (Opus, about 96 kbit/s VBR, 3.2 MB) and `wrapped-theme.m4a` (AAC-LC 96 kbit/s, 2.8 MB, fallback for older Safari)

The player fetches the file only after the first tap, click or key press (`preload="none"`), fades in, loops and pauses while the tab is hidden. The "Ton aus"/"Ton an" button in the film header stores the choice in `localStorage` under `wrapped-muted`.

The CSP for `deutsche-deadlock-community.de` sets no `media-src`, so `default-src 'self'` applies and same-origin audio is allowed.
