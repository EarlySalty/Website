# Evidence: login route of the tier list admin page

Checked live on 2026-12-31 against release `2f6da2abd11cd8e7c7adf8b4a4c18fe34426a7ae` of Deadlock-Bots (`dl-web`). The link under test is `/builds/auth/discord/login` in `dl-tierlist/admin/index.html`.

| Request, without cookies | Answer |
|---|---|
| `GET https://deutsche-deadlock-community.de/builds/auth/discord/login` | `302`, `cache-control: no-store`, to the Discord login of the dashboard with the fixed return target `/builds/admin/` |
| the same with `?next=https://evil.example/` | the same `302`, the foreign target is ignored |
| the address from the first answer | `302` to `discord.com/api/v10/oauth2/authorize`, `redirect_uri` is `https://deutsche-deadlock-community.de/callback/discord` |
| `GET https://deutsche-deadlock-community.de/builds/admin/` | `200 text/html` |

Host routing: Caddy, `hosts/v50671/sites/ddc.caddy`, passes `/builds/auth/*` without `/builds` to the tier list backend. The page itself only links to its own host.

Code: [`handle_login` in `dl-tierlist/src/lib.rs`](https://github.com/EarlySalty/Deadlock-Bots/blob/2f6da2abd11cd8e7c7adf8b4a4c18fe34426a7ae/rust/crates/dl-tierlist/src/lib.rs#L149), test `login_without_session_redirects_to_the_fixed_admin_login`.

## Limit of this evidence

No real Discord account was signed in for this check. The redirect after a successful sign-in is covered by tests in `dl-dashboard` (`src/web.rs`), not by a live request.
