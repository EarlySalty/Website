# Deadlock Wrapped 2026: proof

Branch `feat/deadlock-wrapped`, base origin/main 6eb463d. Handover point: branch only, no merge, no deploy.

## What was built

- `dl-wrapped/` moved into the repo with the design unchanged and no code comments. The page calls `GET /api/wrapped/me?year=2026` on its own origin. Logged out (401), it shows the Discord login with `next=` set to the current path. It also shows a German opt-out state, and a link hint in the summary scene: "Twitch verknüpfen" goes to `/twitch-verknuepfen`, and a Steam hint points to the Discord link flow. `index.html` has `meta robots noindex`. The page is not in a sitemap and not in the nav.
- Backend `builds/backend-rust/src/wrapped/`:
  - **Subject:** taken only from the Discord session. No session returns 401. Any year other than 2026 returns 404. Responses are `Cache-Control: private, no-store`.
  - **Opt-out:** checked through `core.user_privacy`.
    - An opted-out subject gets `{schema:2, year, state:"opted_out"}`, and their cache rows are deleted.
    - Opted-out people are removed from the people lists, from shown Twitch logins and from the community data.
    - On every cache hit, the shown person ids are checked against the opt-out table again.
  - **Text top channels:** only channels that are visible to @everyone in the newest `server_config.live_snapshot_*` snapshot (VIEW_CHANNEL 1024 from the base permissions plus the channel overwrite). This fails closed: an unknown channel is not shown.
  - **Voice:** known private channels are hidden. If the longest session was in a hidden channel, its `channel` is null.
  - **Twitch:** read only, through `twitch_pool`, using at most one connection (`TWITCH_SLOT`). Data appears only with a verified link. Without a link the payload has `links.twitch=false` and `twitch=null`.
  - **Deadlock matches:** from `api.deadlock-api.com/v1/players/{account}/match-history`. Only matches from the Berlin calendar year 2026 count. A win is `player_team == match_result`.
    - Match lists are cached per (account, year) in `website_wrapped.match_history` for 6 h. If the API fails, the stale copy is used.
    - The Steam account comes from `core.steam_links` (verified). `steam_id64` is used, and the text column `steam_id` is the fallback.
  - **Payload cache:** per (user, year) in `website_wrapped.payloads`, TTL 15 min. Community block TTL 15 min. Cleanup removes payloads older than 1 day and match lists older than 7 days.
  - **Load limits:** at most 2 cold builds at the same time (semaphore). Reads run in a read-only transaction with a 20 s statement timeout.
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
  - Unit tests for the rank path, the Berlin year bounds, the CDN-only avatar rule and the top percentage.
- Frontend checked in Moli against a local static server using the probe payloads:
  - 401 stub: the login screen shows "Mit Discord anmelden" with a link to `/api/auth/discord/login?next=...`.
  - `opted_out`: shows "Kein Wrapped für dich".
  - Member without links: the summary scene shows "Verknüpf Twitch und Steam, ..." and the "Twitch verknüpfen" link to `/twitch-verknuepfen`.
  - With `--layout`, Moli did not render the film's container-query layout reliably, so there is no pixel check. The design is the unchanged template.

TESTNACHWEIS[TW-1]: 201 passed, 1 ignored | Baseline: 0 rot (the backend-rust suite on ionos, all wrapped tests included)

## Known differences and notes

- **Rank path:** `queries/build.py` from the preview had hard-coded rank values (Phantom/Eternus). The real match history for account 1066648163 has 723 matches in 2026, and 154 of them have a badge: first badge 71 on 2026-08-02, maximum 82, last 82. The backend follows the API data, so it shows Emissary, then Oracle, then Oracle.
- **Twitch opt-out delay:** if a person opts out after a payload was cached, the subject cache drops them on the next hit through the person_ids check. Shown Twitch logins without a Discord link can stay visible for up to 15 min (the cache TTL).
- **Community voice total:** a raw sum of sessions. Overlaps between a user's own sessions are not merged (as in the preview).

## Caddy snippet (site `deutsche-deadlock-community.de`, never the admin host)

Insert this into the block `deutsche-deadlock-community.de { ... }` in `/home/nathanael/repos/Caddy/hosts/v50671/Caddyfile`, next to the existing `handle /api/auth/*` block on 8772. It must come before the catch-all and before `handle /api/public/*`. Leave `/api/auth/*` unchanged.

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
- Deploy, the Caddy change and the live check are left to the integrator.
