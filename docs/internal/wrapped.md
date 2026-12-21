# Deadlock Wrapped: running it again next year

Wrapped is a personal year film for every member of the Discord guild 1289721245281292288 at https://deutsche-deadlock-community.de/wrapped/. Members see only their own year. Names of other members appear unless they opted out in `core.user_privacy`.

Wrapped is built to be reused without code changes. This file lists what opens by itself and what you still check before announcing it.

## What opens by itself

- Each year opens on 1 November (Berlin time):
  - The backend (`builds/backend-rust/src/wrapped/mod.rs`, `latest_year`) serves every year from 2026 up to the newest open year. Other years answer 404.
  - The page (`dl-wrapped/wrapped.js`, `defaultYear`) uses the same rule.
  - `?year=2026` keeps working in later years.
- All queries in `builds/backend-rust/src/wrapped/sql/` except `visibility.sql` (channel visibility) take the year as a parameter. A year still running is counted up to now.
- Payloads are cached in Postgres per member and year for 15 minutes. Twitch profile images come from the Twitch bot. All of this works the same in every year.
- Every 10 minutes a background task recomputes the community figures of the newest open year and the per-channel Twitch watching and chat figures of every linked member (`website_wrapped.twitch_channels`, used up to 1 hour old, not stored for opted-out members). Reading the whole year from the compressed Twitch tables took about 10 seconds per member on opening, one query for all members takes under 4 seconds. A member without a stored row gets the figures computed on opening.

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
- The counting path depends only on the year, decided once per request in Rust (`events_cover_year` in `builds/backend-rust/src/wrapped/discord.rs`, unit tested) and passed to `text.sql`, `profile.sql` and `community.sql` as the boolean `cov` in CTE `b`. Opt-out and bot exclusions apply on both paths.
- Every year whose start is on or after the start of live event capture, 2026-07-02 (`LIVE_CAPTURE_START`), so every year from 2027 on, counts the events inside the year (own count, text rank, community total). Live capture records every message as it is sent and the events are kept permanently.
- 2026 always counts the lifetime counter `activity.message_activity` minus the events after the year end, never the events (user decision 2026-12-11). The counter starts 2025-12-29, so it is a valid year figure for 2026. The Discord backfill only recovers messages that still exist in Discord; deleted messages and deleted channels are missing. Measured after the backfill finished: events give 55137 messages from 2160 members, the counter 58583 from 3159 (1443 members, mostly with 1 to 2 messages before July, have no event). The backfill markers in `activity.message_archive_backfill` are not read.
- Years before 2026 cannot be requested (`FIRST_YEAR` in `builds/backend-rust/src/wrapped/mod.rs`).
- Until December 2026 the Discord bot deleted raw message events after 180 days. The user decided on 2026-12-10 that they are kept permanently.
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

The film plays one music file, `dl-wrapped/assets/audio/wrapped-score.ogg` (Opus 96 kbit/s, 2.3 MB) with `wrapped-score.m4a` (AAC-LC 112 kbit/s, 2.7 MB) as fallback. 48 kHz stereo, -16 LUFS, 181.9 s.

| Part | Position | Content | Grid |
|---|---|---|---|
| Theme | 0 to 61.94 s | 40 bars at 155 BPM: source 1.25 s to 52.34 s, then 41.51 s to 52.34 s again, 10 ms fades at the splice, -3.5 dB | 1 bar, 1.548 s |
| Phonk | 61.94 s to end | 48 bars at 96 BPM: source 10 s to 50 s, three times, -9.8 dB | half bar, 1.25 s |

Sources:

- Theme: GameBanana sound mod "Old Deadlock (2024) Music" by Mene1, https://gamebanana.com/sounds/92520, file `deadlock_2024_music_alt.zip`, track `sounds/music/music_title_155bpm.vsnd_c` (old Deadlock main menu theme), extracted with Source2Viewer-CLI 21.2. After about 52 s the track is nearly silent, so only the first part is used.
- Phonk: "Drift Phonk Beat By JH" by Johnnie_Holiday, https://freesound.org/people/Johnnie_Holiday/sounds/704714, CC BY 4.0. The credit line on the closing scene (title, author, license link, "gekürzt") is required by that license.

### Cuts on the beat

- Each scene in `SCENES` has a length in bars (`bars`). Scenes before `months` ("Dein Jahr") use theme bars, `months` and later use phonk bars. With all scenes the film runs 137 s until the closing scene.
- While music plays, a scene advances on the grid point of the audio clock nearest to its length, starting 0.2 s early so the scene transition lands on the beat (`sceneDue` in `dl-wrapped/wrapped.js`). Without music (muted or not started yet) the plain length applies.
- Entering the other block seeks the music to the position of that scene. When the film flows from the theme into the phonk the file simply plays on. Jumps inside a block do not seek.
- The theme part repeats while the film stays in the first block. The file end restarts the current part.

### Playback

The player fetches the file only after the first tap, click or key press (`preload="none"`), fades in and pauses while the tab is hidden. A scene change never starts music that is paused. The "Ton aus"/"Ton an" button in the film header stores the choice in `localStorage` under `wrapped-muted`. Its label follows actual playback and reads "Ton an" while nothing is playing. A tap in that state with sound not muted starts the music and stores nothing (`createMusic` in `dl-wrapped/wrapped.js`).

The CSP for `deutsche-deadlock-community.de` sets no `media-src`, so `default-src 'self'` applies and same-origin audio is allowed.
