# Clip Studio routes served outside this repository

The Clip Studio pages in `dl-landing/community-clips/` link to routes that the Deadlock-Bots service `dl-bot` serves, not this repository. Caddy splits the paths.

## Caddy (`/etc/caddy/Caddyfile`, site deutsche-deadlock-community.de, lines 577-608 on 2026-12-08)

```
@ccs_user_backend {
    path /community-clips/login /community-clips/oauth-complete /community-clips/session /community-clips/logout
    path /community-clips/self /community-clips/self/*
    path /community-clips/submit/api/* /community-clips/vote/api/*
}
handle @ccs_user_backend { reverse_proxy 127.0.0.1:8807 }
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

The `next=privacy` value is accepted by the login route: `admin.rs` `for key in ["self", "submit", "vote", "privacy"]` (line 579) and `navigation.rs:40` maps `privacy` back to `/community-clips/privacy/`.
