# Clip Studio routes served outside this repository

The Clip Studio pages in `dl-landing/community-clips/` link to routes that the Deadlock-Bots service `dl-bot` serves, not this repository. Caddy splits the paths.

## Caddy (`/etc/caddy/Caddyfile`, site deutsche-deadlock-community.de, lines 577-608 and 740-743 on 2026-12-08)

The exact matcher blocks are tracked in `deploy/caddy/community-clips.caddy`. `dl-landing/src/ccs-routes.test.mjs` resolves every same-origin `href`, `src` and Clip Studio API path of the four pages, `delta-web-*.mjs` and `dl-brand/ccs-header.mjs` to a vite input, a `dl-brand` file, a `dl-landing/public` file or a matcher in that excerpt, and fails on any path without a server.

```
@ccs_user_backend {
    path /community-clips/login /community-clips/oauth-complete /community-clips/session /community-clips/logout
    path /community-clips/self /community-clips/self/*
    path /community-clips/submit/api/* /community-clips/vote/api/*
}
handle @ccs_user_backend { reverse_proxy 127.0.0.1:8807 }
@ccs_editorial_paths path /community-clips/studio /community-clips/studio/* /community-clips/review ... /community-clips/owner/* /community-clips/team /community-clips/team/* ...
handle @ccs_editorial_paths { reverse_proxy 127.0.0.1:8808 }
@ccs_static path /community-clips /community-clips/ /community-clips/submit ... /community-clips/privacy/
handle @ccs_static { root * <Website>/dl-landing/dist ... file_server }
```

## dl-bot router (Deadlock-Bots `rust/bin/dl-bot/src/community_clips_runtime/navigation.rs`)

- line 10: `LOGIN_PATH = "/community-clips/login"`
- line 106-108: `/community-clips/self` → entry, `/community-clips/self/` → page `self`, `/community-clips/login` → login notice and Discord OAuth
- `admin.rs:760`: `self.html` embedded via `include_str!`

## Live responses (2026-12-08, no cookie)

| Path | Status | Target |
|---|---|---|
| `/community-clips/login?next=privacy` | 303 | Discord OAuth authorize (`redirect_uri=https://deutsche-deadlock-community.de/callback/discord`) |
| `/community-clips/self/` | 303 | `/community-clips/login?next=self` |
| `/community-clips/self` | 303 | `/community-clips/self/` |
| `/community-clips/session` | 401 | guest |
| `/community-clips/login?next=studio` | 303 | Discord OAuth authorize |
| `/community-clips/studio/` | 303 | `/community-clips/1289721245281292288/` (guild studio) |
| `/blog/`, `/streamer/`, `/coaching/`, `/wohin/`, `/transparenz/`, `/twitch/datenschutz`, `/twitch/agb` | 200 | text/html |
| `/twitch/impressum` | 302 | `/twitch/legal/access?next=%2Ftwitch%2Fimpressum` (legal page access gate, same link as the main site footer `dl-landing/index.html:494`) |

Accepted `next` values: `admin.rs` `return_key` (line 302) maps `self`, `submit`, `vote`, `privacy`, `studio`, `ops`, `owner` and `team`; anything else (for example an absolute URL) is rejected (test at admin.rs:582). `navigation.rs:36-44` turns `privacy` into `/community-clips/privacy/` and `studio` into the guild studio of the signed-in editor.
