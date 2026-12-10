# Deadlock Wrapped 2026: proof

Branch `feat/deadlock-wrapped`, base origin/main 6eb463d. Handover point: branch only, no merge, no deploy.

## What was built

- `dl-wrapped/` moved into the repo with the design unchanged and no code comments. The page calls `GET /api/wrapped/me?year=2026` on its own origin. Logged out (401), it shows the Discord login with `next=` set to the current path. It also shows a German opt-out state, and a link hint in the summary scene: "Twitch verknüpfen" goes to `/twitch-verknuepfen`, and a Steam hint points to the Discord link flow. `index.html` has `meta robots noindex`. The page is not in a sitemap and not in the nav. The footer and the share image show `DEUTSCHE-DEADLOCK-COMMUNITY.DE/WRAPPED`. The tap zones sit below the scene, so links and buttons inside a scene stay clickable. If the native share sheet fails with anything other than a user cancel, the image is downloaded instead. `?demo` loads the synthetic `dl-wrapped/demo.json` (invented names, no avatars, scaled numbers).
- Backend `builds/backend-rust/src/wrapped/`:
  - **Subject:** taken only from the Discord session. No session returns 401. Any year other than 2026 returns 404. Responses are `Cache-Control: private, no-store`.
  - **Opt-out:** checked through `core.user_privacy`.
    - An opted-out subject gets `{schema:2, year, state:"opted_out"}`, and their cache rows are deleted.
    - Opted-out people are removed from the people lists, from shown Twitch logins and from the community data.
    - On every cache hit, the shown person ids are checked against the opt-out table again.
    - A purge worker (every 5 min) deletes expired payloads, payloads of opted-out or deleted subjects, payloads that list an opted-out or deleted person, match lists older than 7 days and match lists of opted-out users' Steam accounts.
  - **Text top channels:** only channels that are visible to @everyone in the newest `server_config.live_snapshot_*` snapshot (VIEW_CHANNEL 1024 from the base permissions plus the channel overwrite). This fails closed: an unknown channel is not shown.
  - **Voice:** known private channels are hidden. If the longest session was in a hidden channel, its `channel` is null. This is a deliberate denylist, not fail-closed: 2995 of 3029 voice channels (70 % of the voice hours) are temporary lobby channels that never appear in a snapshot, so a fail-closed rule would empty the voice scene. Every channel that the newest snapshot marks as not visible to @everyone stays hidden.
  - **Twitch:** read only, through `twitch_pool`, using at most one connection (`TWITCH_SLOT`). Data appears only with a verified link. Without a link the payload has `links.twitch=false` and `twitch=null`. A Twitch DB error does not fail the request: the block is left out and the payload is marked incomplete.
  - **Messages per year:** `activity.message_activity` is a lifetime counter. The year count is that counter minus the `activity.message_metadata_events` at or after the year end (events are complete since 2026-07-02), and only rows that started before the year end count. The same rule applies to the text rank and the community message total.
  - **Community:** opted-out, deleted and bot users are left out of every community number. Partners are counted with the canonical rule `twitch_partners_all_state.is_partner_active = 1` (35 today).
  - **Deadlock matches:** from `api.deadlock-api.com/v1/players/{account}/match-history`. Only matches from the Berlin calendar year 2026 count. A win is `player_team == match_result`.
    - Match lists are cached per (account, year) in `website_wrapped.match_history` for 6 h. If the API fails, the stale copy is used. A cached row that does not deserialize is fetched again.
    - Hero and rank names from the assets API are cached in memory for 6 h; an empty answer keeps the last good copy.
    - The Steam account comes from `core.steam_links` (verified). `steam_id64` is used, and the text column `steam_id` is the fallback.
  - **Payload cache:** per (user, year) in `website_wrapped.payloads`, TTL 15 min. Community block TTL 15 min. Only complete builds are cached: if the Twitch block, the match history or the asset names could not be loaded, the payload is served without caching it, and the next call tries again. A build with nothing to show that is also incomplete returns 503 instead of 404.
  - **Load limits:** at most 2 cold builds at the same time (semaphore). A request waits at most 20 s for a slot, then gets 503 with a German retry message. Reads run in a read-only transaction with a 20 s statement timeout.
  - **Avatars:** only `https://cdn.discordapp.com/...`. Hashes are turned into CDN URLs, and anything else becomes null.
- New migration `migrations/2026121001_wrapped_cache.sql`, applied from `src/db.rs` through a shared `WEBSITE_MIGRATIONS` list.
- New dependency `chrono-tz` for the Berlin year bounds.
  - In `Cargo.lock`, `hmac` also appears under `dl-central-db`. It comes from the current Deadlock-Bots main, which the path dependency resolves to. Cargo writes this line itself on every build against that main.

## Live measurements (read-only, local, pools as in production)

The measurements come from an ignored probe test that used the real builder code against the production DB (read only) and the real deadlock-api. The probe was removed before the commit.

| Case | Cold build (ms) | Result |
|---|---|---|
| Owner 662995601738170389 | 1807 (earlier runs 1603 and 922) | schema 2, voice 63944 min, 7827 messages, Twitch block, Deadlock block |
| Member 663120661430140948 (no links) | 494 | schema 2, `links.twitch=false`, `links.steam=false`, `twitch=null`, `deadlock=null`, voice and text present |

Owner payload details:
- **Voice:** 63944 min, 1342 sessions, top 1 % (rank 7). Longest session 749 min on 2026-11-05. 551 people, 299 active days, longest streak 46 days.
- **Text:** 7827 messages. Top channels: 🌐allgemein, 💬frag-die-community, ❓feedback-kanal, 💬coaching-chat, 🔎mitspieler-suche. None of them are moderator or staff channels.
- **Twitch:** watch time 80859 min, 17620 chat messages, 111 channels, 209 own stream sessions.
- **Deadlock:** 723 matches in 2026, win rate 48 %. Top hero Mo & Krill with 206 matches. Rank path: first Emissary (2026-08-02), best Oracle (2026-11-15), latest Oracle (2026-12-07).

Mobile view: a cold call takes about 0.5 to 1.8 s. A warm call is one indexed lookup in the payload cache.

## Tests and checks

- `cargo fmt --check`: clean.
- `cargo clippy --all-targets --all-features -- -D warnings`: exit 0.
- `test-db-run deadlock_test -- cargo-slot test` (ionos): see TESTNACHWEIS below. New tests:
  - `wrapped_me_ohne_session_ist_401`
  - `wrapped_me_widerspruch_liefert_nur_den_status_und_loescht_den_cache`
  - `wrapped_me_ohne_verknuepfungen_zeigt_keine_privaten_kanaele_und_keine_widersprecher`: a private channel with a deny overwrite and an opted-out co-player do not appear in the payload.
  - `wrapped_cache_purge_loescht_abgelaufenes_und_widersprochene_personen`: the purge removes expired payloads, payloads of and mentioning an opted-out user, old match lists and the opted-out user's match list (Steam link through the `steam_id` text fallback).
  - Unit tests for the rank path, the Berlin year bounds, the CDN-only avatar rule and the top percentage.
- SQL after the gate round 1 fixes, run read-only against production: owner text messages 7827, text rank 1 of 2826, voice rank 7 of 1470. Community: 58564 messages, 3387 new members, 3158 active members. Twitch community: 2506 raids, 35 partners, 68614 stream hours.
- Frontend checked in Moli against a local static server using the probe payloads:
  - 401 stub: the login screen shows "Mit Discord anmelden" with a link to `/api/auth/discord/login?next=...`.
  - `opted_out`: shows "Kein Wrapped für dich".
  - Member without links: the summary scene shows "Verknüpf Twitch und Steam, ..." and the "Twitch verknüpfen" link to `/twitch-verknuepfen`.
  - Sichtprüfung target `website-wrapped` in `claude-config/tools/sichtpruefung/ziele.json` (static server from the checked tree, `?demo` pages, run through `fuer-kritiker.mjs` for the branch range): 4 shots at 390 px, 0 findings, images looked at (prolog, crew, top streamers, summary). The footer URL fits on one line.
  - Desktop widths are excluded in the catalogue with a measured reason: Moli resolves `cqw` against the window instead of the container (10cqw in a 200 px container at a 1920 px window gives 192px instead of 20px), and the whole film is set in `cqw`. At 390 px the film is as wide as the window, so the mobile shots are correct. The desktop layout is the unchanged template.
  - With `prefers-reduced-motion: reduce`, scene content now appears at once instead of staying hidden behind the entrance animations.
  - Gate round 2 fixes:
    - Long user names (32-character Discord names, 25-character Twitch logins) now wrap in the rank lists, the Top-Buddy headline and both summary columns, instead of being clipped. The summary columns are `minmax(0, 1fr)` grid tracks.
    - With reduced motion, the month and hour bars are shown at full height (`transform: none`) instead of staying at `scaleY(0)`.
    - The month labels sat 3cqw inside the caption below the bars. The bar block now keeps 8cqw below it, and Moli measures a 52 px gap.
    - Checked against a copy of `dl-wrapped` with long names at 390 px. The images were looked at for the crew, top streamers, months and summary scenes, and nothing is cut off or overlapping.
  - Product walk (`produkt.mjs website-wrapped`, `produkt` section in `ziele.json`): 14 page and state combinations at 390 px, all OK, 0 missing. The states are `anonym` (401, login screen), `widersprochen` (opt-out screen), `ohne-verknuepfung` (link hint), `voll`, and `lange-namen`.

TESTNACHWEIS[TW-1]: 202 passed, 1 ignored | Baseline: 0 rot (the backend-rust suite on ionos, all wrapped tests included)

## Known differences and notes

- **Rank path:** `queries/build.py` from the preview had hard-coded rank values (Phantom/Eternus). The real match history for account 1066648163 has 723 matches in 2026, and 154 of them have a badge: first badge 71 on 2026-08-02, maximum 82, last 82. The backend follows the API data, so it shows Emissary, then Oracle, then Oracle.
- **Twitch opt-out delay:** if a person opts out after a payload was cached, the subject cache drops them on the next hit through the person_ids check, and the purge worker deletes such rows within 5 min. Shown Twitch logins without a Discord link can stay visible for up to 15 min (the cache TTL).
- **Community voice total:** a raw sum of sessions. Overlaps between a user's own sessions are not merged (as in the preview).

## Caddy snippet (site `deutsche-deadlock-community.de`, never the admin host)

This change is committed on its own branch, `feat/deadlock-wrapped`, in `EarlySalty/caddy-config`, at worktree `/home/nathanael/.worktrees/caddy-wrapped` (not pushed). The snippet sits in the `deutsche-deadlock-community.de { ... }` block, right before `handle /api/public/*`. `caddy adapt` passes.

The new `tests/wrapped-routes.test.mjs` covers three things:
- the routes match in the adapted config;
- `/api/wrapped/me` goes to 8772 without admin headers;
- `/wrapped/` comes from `dl-wrapped` with noindex and `/wrapped` gives a 308, with no `wrapped` on the admin host.

It fails 3 of 4 on `origin/master` and passes 4 of 4 on the branch. The rest of the Caddy suite gives 20 pass and 3 fail. The 3 failures are `dead-lock-alias.test.mjs`, which already fails 3 of 3 on `origin/master`.

The deploy order is in `docs/internal/deployment.md`, section "Deadlock Wrapped (Beta)".

```caddy
	handle /api/wrapped/* {
		reverse_proxy 127.0.0.1:8772 {
			header_up -X-Admin-Validated
			header_up -X-Admin-User
			header_up X-Forwarded-Proto https
			header_up Host deutsche-deadlock-community.de
		}
	}

	@wrapped_bare path /wrapped
	redir @wrapped_bare /wrapped/ 308
	handle_path /wrapped/* {
		root * /home/naniadm/Documents/Website/dl-wrapped
		header X-Robots-Tag "noindex, nofollow"
		header Cache-Control "no-cache"
		try_files {path} /index.html
		file_server
	}
```

Beta: no sitemap entry, no nav link, noindex through both the meta tag and the header.

## Open points

- **Steam twin bug outside scope:** `routes/precheck.rs::steam_account` only reads `core.steam_links.steam_id64`, which is NULL for 251 of 416 verified links (including the owner). Wrapped uses its own fallback to `steam_id`. Precheck still misses these accounts. This belongs in the repo-review backlog / OFFENE-URSACHEN.
- Deploy, the live check, and merging and pushing the Caddy branch `feat/deadlock-wrapped` (`/home/nathanael/.worktrees/caddy-wrapped`) are left to the integrator.
- The Caddy repo test `dead-lock-alias.test.mjs` already fails 3 of 3 on `origin/master`. This is unrelated to Wrapped.
- The Sichtprüfung target `website-wrapped` is written into the working tree of `/home/nathanael/Documents/claude-config/tools/sichtpruefung/ziele.json` but not committed there: that checkout is on `main` with unrelated uncommitted changes from other sessions in the same file. The integrator commits the `website-wrapped` hunk (catalogue pages and the `produkt` section).
