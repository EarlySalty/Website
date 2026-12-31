# DDC Website Backend (Rust)

Rust replacement for the former FastAPI backend behind `127.0.0.1:8772`.

## Runtime

The service keeps the same public API prefix as the Python backend and connects
to the central Postgres/TimescaleDB database:

- public reverse proxy path: `/coaching/api/*`
- local bind: `WEBSITE_BACKEND_HOST` / `WEBSITE_BACKEND_PORT`
- database: `DEADLOCK_CENTRAL_DSN` is required
- patch data: the public patch timeline routes read `serve.patch_page_version`
  and `serve.patch_page_line_head` (Brain migration v150) from the Brain
  database over `BRAIN_PG_SOCKET_DIR` (default `/run/deadlock-brain-postgresql`)
  and `BRAIN_PG_PORT` (default 5446) as `BRAIN_PG_READONLY_USER` (default
  `brain_readonly`). `BRAIN_PG_READONLY_PASSWORD` comes from Infisical and is
  required. The pool refuses any database other than `brain` on that port.
  `BRAIN_PG_ACQUIRE_TIMEOUT_MS` and `BRAIN_PG_STATEMENT_TIMEOUT_MS` default to
  5000. The socket needs the group `BRAIN_DB_GROUP` (default
  `deadlock-brain-db`). The system unit `deploy/systemd/deadlock-website-backend.service`
  grants it through `SupplementaryGroups=`; the launcher refuses to start
  when the process lacks it. `scripts/install_backend_units.sh` installs the
  units into `/etc/systemd/system`, and `scripts/deploy_builds_backend.sh`
  runs it before the deploy restart. The daily restart timer and `Restart=always` use the units already installed.
- auth cookie/session envs: `AUTH_*`
- internal bot auth: `TWITCH_INTERNAL_API_TOKEN`, `MASTER_BROKER_TOKEN`, or `COACHING_BOT_TOKEN`
- Discord Linked Role: `DISCORD_OAUTH_CLIENT_ID`, `DISCORD_OAUTH_CLIENT_SECRET`,
  a bot token via `DISCORD_ROLE_CONNECTION_BOT_TOKEN`/`DISCORD_TOKEN`, and
  `DB_MASTER_KEY_V1` for encrypted OAuth token storage. The public callback can
  be overridden with `DISCORD_ROLE_CONNECTION_CALLBACK_URL`; the OAuth authorize
  endpoint defaults to `https://discord.com/oauth2/authorize` and can be
  overridden with `DISCORD_OAUTH_AUTHORIZE_BASE`.

### Linked-Role-Provider (zwei Discord-Applications)

Es gibt zwei getrennte Provider hinter einem Codepfad. Jeder braucht seine
eigene Application; fehlen die Werte, antwortet nur dieser Provider mit
"nicht konfiguriert", der andere laeuft weiter.

- Steam-App (`/linked-role/steam`): `DISCORD_STEAM_APP_ID`,
  `DISCORD_STEAM_CLIENT_ID`, `DISCORD_STEAM_CLIENT_SECRET`,
  `DISCORD_STEAM_BOT_TOKEN`, `DISCORD_STEAM_CALLBACK_URL`. Solange keine der
  ersten vier gesetzt ist, kommen alle Zugangsdaten aus der Master-App
  (`DISCORD_OAUTH_*`), damit der bereits live laufende Steam-Flow nicht
  abreisst. Sobald eine davon gesetzt ist, kommt **keine** mehr von dort:
  ein Mischbetrieb (neue Client-ID, altes Secret) waere `invalid_client` bei
  jedem Token-Tausch. `DISCORD_STEAM_CALLBACK_URL` loest den Wechsel nicht aus
  und wirkt in beiden Faellen; das Startskript setzt sie passend zur
  Application, weil Discord die `redirect_uri` exakt gegen die App der
  `client_id` prueft.
- Creator-App (`/linked-role/creator`): `DISCORD_CREATOR_APP_ID`,
  `DISCORD_CREATOR_CLIENT_ID`, `DISCORD_CREATOR_CLIENT_SECRET`,
  `DISCORD_CREATOR_BOT_TOKEN`, `DISCORD_CREATOR_CALLBACK_URL`. Kein Fallback:
  die Creator-Metadaten gehoeren einer anderen Application.
- `TWITCH_ANALYTICS_DSN`: Quelle der Creator-Merkmale (Partnerstatus,
  Twitch-Login, Autorisierung unserer Twitch-App). Fehlt sie, kann kein
  Creator-Zustand berechnet werden — der Start loggt das als Fehler. Der Pool
  setzt `default_transaction_read_only`, aber das ist ein Session-Schalter und
  keine Rechtegrenze: solange derselbe DB-User Schreibrecht hat, verhindert nur
  der Code das Schreiben. Ein eigener User ohne Schreibrecht waere die Grenze.
- Folgeziele nach dem Callback: `LINKED_ROLE_STEAM_LINK_URL`,
  `LINKED_ROLE_TWITCH_AUTH_URL`, `LINKED_ROLE_CREATOR_INFO_URL`
  (Default `https://deutsche-deadlock-community.de/streamer`).
- `DISCORD_ROLE_CONNECTION_CREATOR_RECONCILE_SECONDS` (Default 3600): Untergrenze
  fuer den Abstand, in dem der Sync-Worker alle aktiven Creator-Tokens erneut
  einstellt. Gezaehlt werden Worker-Durchlaeufe, nicht Sekunden — der reale
  Abstand liegt systematisch darueber (Sleep plus Verarbeitung je Durchlauf). Fuer Steam
  kommt der Anlass aus einem DB-Trigger, den Creator-Zustand aendert dagegen
  die fremde Twitch-Datenbank ohne Ereignis.

Die beiden oeffentlichen Routen brauchen einen Caddy-Block (`@linked_roles` in
`Caddy/hosts/v50671/Caddyfile`). Der muss **vor** dem Backend live sein, sonst
laeuft Discords Callback in einen 404.

#### Deploy-Reihenfolge (nicht vertauschbar)

1. Caddy-Block installieren und reloaden.
2. `dl-central-migrate` auf der zentralen DB laufen lassen (Migration
   `2026081301_discord_role_connection_provider` aus
   `Deadlock-Bots/rust/crates/dl-central-db/migrations/`).
3. Erst danach das neue Binary tauschen und den Dienst neu starten.

Das Backend prueft die `provider`-Spalte beim Start und bricht ab, wenn sie
fehlt — bewusst, weil es ohne sie stumm falsche Zeilen schreiben wuerde. In die
andere Richtung gilt: nach der Migration laeuft das **alte** Binary nicht mehr
(SQLSTATE 42P10 auf `ON CONFLICT`). Ein Rollback per Binary-Swap allein reicht
also nicht; der Rueckweg steht im Kopf der Migrationsdatei.

`scripts/run_builds_backend.sh` loads Infisical secrets first, then starts
`/opt/deadlock/website-backend/current/ddc-website-backend`. Der Dienst startet
ein veröffentlichtes Release; ein Wiederanlauf baut nichts und prüft keinen
veränderlichen Arbeitsbaum. `scripts/deploy_builds_backend.sh` prüft dagegen
zwingend vor und nach dem Build den sauberen, freigegebenen Remote-Stand und
veröffentlicht ein neues Release, bevor es den Dienst neu startet. Der Build
läuft ohne Deploy-Sperre als `website-backend:ddc-website-backend` über
`cargo-slot`; ein neuerer Deploy-Build ersetzt einen älteren wartenden oder
bauenden, auch aus einem anderen Checkout. Exit-Code 81 heißt: Der Stand steckt
im neueren Deploy, hier wird nichts installiert und nichts neu gestartet. For the
Rust backend, `DEADLOCK_CENTRAL_DSN` must be exported by Infisical; the wrapper
fails fast when it is missing and never prints the value. There is no `DB_PATH`
runtime mode for the Rust backend anymore.

The removed Python backend is no longer available as a runtime fallback.

## Agent sessions

A request with the cookie `agent_dash_session` is read-only. The backend accepts
an `agt_` token only in this cookie. It answers 401 when such a token arrives in
another cookie or in a credential header, or when the URL contains a token of the
issued shape (`agt_` plus at least 43 letters, digits, `-` or `_`).
`src/agent/table.rs` lists every route with its access class; a route that is not
listed is refused. The session is checked with the issuer on every request.

The refusal pages and the frontends link to
`https://deutsche-deadlock-community.de/agent-login`. This route does not belong
to this repository:

- owner: `dl-web` in the repository Deadlock-Bots,
  `rust/crates/dl-dashboard/src/agent_access/http.rs`
- purpose: without a code it shows the page with the button
  "Agenten-Sitzung beenden", which ends the agent session in this browser
- reach: only from the server itself, every other address gets 404

Check on the server, expected 200 and the page title:

```bash
curl -sS -w '%{http_code}\n' https://deutsche-deadlock-community.de/agent-login | grep -E '<title>|^[0-9]{3}$'
```

Prerequisites, without them every agent session is refused; other visitors are
not affected:

- The issuer runs and lists `website` in its `enabled_services`.
- The backend has a token for the issuer (`MASTER_BROKER_TOKEN`,
  `MAIN_BOT_INTERNAL_TOKEN` or `TWITCH_INTERNAL_API_TOKEN`). Without one the
  session check answers 503.
- The proxy connects to this backend from a loopback address. A session cookie
  from another peer address is answered with 401.
- The proxy in front of this backend sets the header `X-DDC-Client-IP` exactly
  once to the address of the visitor and drops any value the visitor sent. If
  the header is missing, doubled or unreadable, the backend logs a warning with
  `cause="client_ip_missing"`, `"client_ip_doubled"` or `"client_ip_unreadable"`,
  at most once per minute.

## Public patch timeline

`GET /api/public/patch-timeline` returns the global `summary`, `patches` and
`entities` overview, without an `events` array. Both timeline routes answer from
one copy of the published lines per application instance. Each request reads only
`serve.patch_page_version`; the lines are read again, together with their version
in one statement, when that version changed. Concurrent requests share one reload.
If the version or the lines cannot be read, or the published table is empty, the
last loaded lines stay in use and the backend logs a warning. Without loaded
lines the routes answer with an error, never with an empty patch list, and the
page falls back to the patch notes. A backend started before migration v150
starts normally and answers these two routes with an error until v150 is live.

`GET /api/public/patch-timeline/events` returns `events`, `has_more` and
`next_offset`. Filters:

- `search`: literal, case-insensitive substring
- `entity_type`: `hero`, `item`, `ability`, `objective` or `general`. `hero`
  includes the ability lines of the hero.
- `entity`: exact name; ability lines match by hero and by ability name
- `change_type`: `buff`, `nerf`, `changed`, `bugfix`, `added`, `removed`,
  `rework`, `rename`, or `none` for lines without a type. The former names `fix`,
  `mechanic_change`, `balance_delta` and `change` still work.
- `source`: `forum`, `steam` or `other`, derived from the host of the patch URL
- `patch`: patch ID, `patch_<id>` or the patch URL

`limit` defaults to 20 and is clamped to 1–50; `offset` defaults to 0. Patches
are newest first, their lines follow the order of the patch text. Offset
pagination applies to the current dataset, so a new version can shift subsequent
pages. Overview totals remain global when the feed is filtered.

Before releasing the updated frontend, add `/api/public/patch-timeline/events`
to the existing Caddy public-patch matcher that proxies to the website backend.
Keep the base timeline path and `/api/public/patch-notes` in that matcher.
The patch-notes endpoint remains unchanged.

## Cutover Runbook

Pre-review checks:

```bash
bash -n scripts/run_builds_backend.sh
cd builds/backend-rust
cargo fmt --check
cargo check
cargo clippy --all-targets --all-features -- -D warnings
```

Read-only database checks must use the throwaway Central test wrapper, for
example `/home/naniadm/Documents/Deadlock-Bots/rust/scripts/central_test_db.sh`.
Do not point verification commands at a live or production DSN.

After review approval only:

```bash
./scripts/deploy_builds_backend.sh
```

## Verification

```bash
cargo fmt --check
cargo check
cargo build --release
```

After restart:

```bash
curl -fsS http://127.0.0.1:8772/api/health
```
