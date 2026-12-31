# Evidence: login route of the tier list admin page

Checked on 2026-12-31, 10:30 CET, against the running release `c6269bf3e17b62ff858dbe9b7de13e17566f6871` of Deadlock-Bots (`dl-web`). The link under test is the one in `dl-tierlist/admin/index.html`.

## 1. The route exists and leads to Discord

`GET https://admin.deutsche-deadlock-community.de/auth/discord/login?next=%2Fbuilds%2Fadmin%2F`, without cookies:

```
HTTP/2 302
location: https://discord.com/api/v10/oauth2/authorize?client_id=…&redirect_uri=https%3A%2F%2Fdeutsche-deadlock-community.de%2Fcallback%2Fdiscord&response_type=code&scope=identify&state=admi…
```

`client_id` and `state` are shortened. Discord sends the browser back to the user host, not to the admin host.

## 2. The return keeps the target

A login attempt with its own cookie, then cancelled: `GET https://deutsche-deadlock-community.de/callback/discord?state=<state of this attempt>&error=access_denied`. Status, heading and login link of the answer:

```
HTTP 401
<h1>Anmeldung abgebrochen
href="https://admin.deutsche-deadlock-community.de/auth/discord/login?next=%2Fbuilds%2Fadmin%2F"
```

The server stored `/builds/admin/` for this attempt and offers it again.

`GET https://deutsche-deadlock-community.de/builds/admin/` answers `200 text/html`.

## 3. Code of the route

Deadlock-Bots, commit `c6269bf3e17b62ff858dbe9b7de13e17566f6871` (on `main`), `rust/crates/dl-dashboard/src/web.rs`:

| Line | Content |
|---|---|
| [58](https://github.com/EarlySalty/Deadlock-Bots/blob/c6269bf3e17b62ff858dbe9b7de13e17566f6871/rust/crates/dl-dashboard/src/web.rs#L58) | `TIERLIST_ADMIN_URL` is `https://deutsche-deadlock-community.de/builds/admin/` |
| [442](https://github.com/EarlySalty/Deadlock-Bots/blob/c6269bf3e17b62ff858dbe9b7de13e17566f6871/rust/crates/dl-dashboard/src/web.rs#L442) | `.route("/auth/discord/login", get(login))` |
| [444](https://github.com/EarlySalty/Deadlock-Bots/blob/c6269bf3e17b62ff858dbe9b7de13e17566f6871/rust/crates/dl-dashboard/src/web.rs#L444) | `.route("/callback/discord", get(callback))` |
| [2948](https://github.com/EarlySalty/Deadlock-Bots/blob/c6269bf3e17b62ff858dbe9b7de13e17566f6871/rust/crates/dl-dashboard/src/web.rs#L2948) | `login_next_path` returns `TIERLIST_ADMIN_URL` for `/builds/admin/` |
| [4385](https://github.com/EarlySalty/Deadlock-Bots/blob/c6269bf3e17b62ff858dbe9b7de13e17566f6871/rust/crates/dl-dashboard/src/web.rs#L4385) | test: a completed sign-in through `/callback/discord` answers 302 with `Location` equal to `TIERLIST_ADMIN_URL` |

The test `only_the_exact_tierlist_path_returns_to_the_user_host` covers the other targets, foreign hosts included. The `dl-dashboard` tests passed on this commit: 252 passed, 0 failed, 3 ignored.

## 4. Host routing

Repository Caddy (private), commit `7eddd546ea2bafc6863624c0642c1c5ee92c44e1`. Both files are identical to the live files in `/etc/caddy/sites/`.

- `hosts/v50671/sites/ddc-admin.caddy`, line 10 (site) and line 187 ff. (`handle` without a matcher, `reverse_proxy` to `dl-web`): serves `/auth/discord/login` on the admin host.
- `hosts/v50671/sites/ddc.caddy`, lines 95 and 102 ff. (`@callback_discord`, `reverse_proxy` to `dl-web`): serves the return on the user host.

## Limit of this evidence

No real Discord account was signed in for this check. The last redirect after a successful sign-in is covered by the test in line 4385, not by a live request.
