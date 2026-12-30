# Deployment

## Laufzeitaufteilung

Das Repository enthält mehrere statische Frontends und ein gemeinsames
Rust-Backend. Der produktive Checkout ist
`/home/naniadm/Documents/Website`; Caddy und systemd lesen ausschließlich aus
diesem Pfad. Ein Merge in einem anderen Worktree aktualisiert die laufende
Website daher noch nicht.

| Öffentlicher Pfad | Live-Ziel |
|---|---|
| `/` | `deco-elevator-new/index.html` |
| `/updates/` | `deco-elevator-new/updates/` ohne Build, Bilder unter `/new/assets/updates/`; Route `handle @updates` in `EarlySalty/caddy-config`, `hosts/v50671/sites/ddc.caddy` |
| `/earlysalty/` | `earlysalty/` ohne Build, Profilseite von EarlySalty. Dieselben Dateien liefert `https://earlysalty.com/` aus (`hosts/v50671/sites/legacy-hops.caddy`, davor `conf/Caddyfile` auf dem IONOS-Host). Eigene Dateien relativ einbinden, `/brand/` absolut, Links zur Community mit vollem Host |
| `/patch/` | `dl-patch/dist` (bestehende Balance-Timeline) |
| `/patchnotes/` | `/home/nathanael/Documents/Runtime/patchnotes-web` (vom Patchnotes-Bot erzeugt) |
| `/aktivitaet/` | `dl-activity/dist` |
| `/coaching/` | `dl-coaching/dist` |
| `/builds/` | `dl-tierlist/dist` |
| `/videos/` | `/home/naniadm/Documents/Runtime/website-videos/current` |
| `/community-clips/` | Clip-Studio des dl-bot (Repository Deadlock-Bots), siehe „Externer Routenvertrag: Community-Clips“ |
| `/brand/` | direkt aus `dl-brand` |

Das Rust-Backend unter `builds/backend-rust` läuft auf `127.0.0.1:8772` und
bedient unter anderem `/coaching/api/*`, die Video-API und die öffentlichen
Patch-Endpunkte. `/builds/api/*` und `/aktivitaet/api/*` gehören dagegen zum
separaten Dienst auf Port `8771`.

## Backend prüfen

```bash
cd /home/naniadm/Documents/Website/builds/backend-rust
cargo fmt --check
cargo clippy --all-targets --all-features -- -D warnings
cargo build --release
```

DB-Tests laufen ausschließlich gegen die zentrale Wegwerf-Testdatenbank. Für
die Scrim-Tests muss dieselbe DSN zusätzlich als `DATABASE_URL_TEST` gesetzt
werden:

```bash
cd /home/naniadm/Documents/Deadlock-Bots/rust
./scripts/central_test_db.sh bash -lc \
  'unset SQLX_OFFLINE; export DATABASE_URL_TEST="$CENTRAL_TEST_DSN" DATABASE_URL="$CENTRAL_TEST_DSN"; cargo test --manifest-path /home/naniadm/Documents/Website/builds/backend-rust/Cargo.toml --all-features'
```

Das zentrale Scrim- und Coaching-Schema gehört ausschließlich dem Repo
`Deadlock-Bots`; die Website dupliziert diese Migrationen absichtlich nicht. Vor
diesem Stand müssen dort `2026071601`, `2026071602`, `2026071603`, `2026071662`
und `20261130120000` (`20261130120000_coaching_rework.sql`) erfolgreich über
`dl-central-migrate` angewendet sein. Das Website-Backend prüft diese fünf
Versionen beim Start und verweigert einen Betrieb gegen ein veraltetes Schema,
bevor Scrim-, Coaching-Routen oder der Aushilfen-Sweeper laufen. Fehlt eine
davon, startet der Dienst nicht und `/api/health` antwortet nicht.

## Backend deployen

```bash
cd /home/naniadm/Documents/Website/builds/backend-rust
cargo build --release
old_pid="$(systemctl show deadlock-website-backend.service -p MainPID --value)"
sudo -n systemctl restart deadlock-website-backend.service
new_pid="$(systemctl show deadlock-website-backend.service -p MainPID --value)"
test "$old_pid" != "$new_pid"
readlink "/proc/$new_pid/exe"
readlink "/proc/$new_pid/cwd"
curl -fsS http://127.0.0.1:8772/api/health
```

Das neue Binary muss unter
`/home/naniadm/Documents/Website/builds/backend-rust/target/release/` liegen und
darf bei `/proc/<PID>/exe` nicht als `(deleted)` erscheinen. Anschließend sind
der öffentliche Healthcheck und das Journal auf Startfehler zu prüfen:

```bash
curl -fsS https://deutsche-deadlock-community.de/coaching/api/health
sudo -n journalctl -u deadlock-website-backend.service --since "2 minutes ago" --no-pager
```

Der Service startet über `scripts/run_builds_backend.sh`; nur dieser Wrapper
lädt die Laufzeit-Secrets aus Infisical. Das Backend wird nicht direkt aus der
Shell gestartet.

Das Backend läuft als System-Unit `deadlock-website-backend.service` mit
`User=nathanael` und `SupplementaryGroups=deadlock-brain-db`; ohne diese Gruppe
verweigert der Wrapper den Start, weil der Brain-Socket
`/run/deadlock-brain-postgresql` nicht erreichbar wäre. Die Unit-Dateien liegen
in `deploy/systemd/` und werden mit `scripts/install_backend_units.sh` nach
`/etc/systemd/system` installiert; `scripts/deploy_builds_backend.sh` ruft das
vor dem Neustart auf. Eine Benutzer-Unit gleichen Namens darf nicht existieren.

## Frontends deployen

Nach Backend und Healthcheck werden die betroffenen Vite-Anwendungen gebaut:

```bash
for project in dl-landing dl-patch dl-activity dl-coaching dl-tierlist; do
  (cd "/home/naniadm/Documents/Website/$project" && npm run build)
done
```

Caddy liefert die jeweiligen `dist`-Verzeichnisse direkt aus; Merge und Push
allein aktualisieren diese Artefakte nicht. `dl-brand` und
`deco-elevator-new` werden ohne Build direkt ausgeliefert. Ein Caddy-Reload ist
nur bei einer Konfigurationsänderung nötig.

Die Video-Anwendung ist ein Sonderfall: `/builds/` kommt aus `dl-tierlist/dist`,
`/videos/` dagegen aus dem versionierten Runtime-Release des
`builds/frontend`-Frontends. `scripts/release_videos_frontend.sh deploy` baut
aus einem sauberen `main`, dessen SHA mit `origin/main` übereinstimmt. Es legt
den vollständigen DDL-Build unter
`/home/naniadm/Documents/Runtime/website-videos/releases/<SHA>` ab und
kopiert gehashte Assets vor dem Wechsel in einen gemeinsamen, nur ergänzten
Bestand und wechselt `current` atomar per Symlink. Damit bleiben alte HTML-Tabs
und Rollbacks mit ihren bisherigen CSS-/JS-URLs funktionsfähig. Ein fehlgeschlagener Build oder ein
abweichender Wiederholungsbuild derselben SHA lässt `current` unverändert.
`npm run build:builds` prüft zusätzlich den zweiten Build-Modus, ändert aber
keine `/builds/`-Live-Datei.

Erstmaliger Umstieg von den früher getrackten `builds/frontend/dist-ddl`-Dateien:

1. Den bereits ausgelieferten Stand mit `scripts/release_videos_frontend.sh bootstrap`
   unter der aktuellen Main-SHA nach Runtime kopieren. HTML, CSS und JS prüfen.
2. Den zugehörigen Caddy-PR `EarlySalty/caddy-config#4` auf
   `Runtime/website-videos/current` und die separate Route
   `/videos/assets/*` auf `Runtime/website-videos/assets` umstellen,
   Caddy validieren und neu laden. `/videos/`, CSS, JS und API live prüfen.
3. Erst dann diesen Website-PR mergen und den bisherigen getrackten
   `dist-ddl`-Baum aus dem Live-Checkout entfernen. Fremde untracked Dateien,
   insbesondere `dl-brand/social-preview/`, bleiben erhalten.
4. `scripts/release_videos_frontend.sh deploy` auf dem neuen sauberen `main`
   ausführen und erneut die öffentlichen HTML-/Asset-URLs prüfen.

Rollback: `current` auf den vorhandenen vorherigen Release-Symlink zurücksetzen;
Quell- und Zielverzeichnis müssen vor dem Wechsel vollständig geprüft sein.

## Abschlussprüfung

- neuer Backend-PID und aktuelles, nicht gelöschtes Binary
- lokaler und öffentlicher Healthcheck erfolgreich
- Journal ohne neue `error`, `panic` oder `fatal`-Einträge
- geänderte Frontend-Routen liefern HTTP 200 und aktuelle Assets
- keine Migration oder ignoriertes `dist`-Artefakt bleibt nur in einem anderen
  Worktree liegen


## Deutsche Patchnotes: gemeinsamer Release aus drei Repositories

Die neue Lesefassung ist bewusst **keine zweite Vite-Anwendung in diesem Repository**. `EarlySalty/Deadlock--Patchnotes-Bot` erzeugt aus den schon gespeicherten deutschen Übersetzungen statische Seiten unter `/home/nathanael/Documents/Runtime/patchnotes-web`. Dort liegen `index.html`, `patch-<ID>/index.html`, versionierte Assets und eine eigene `sitemap.xml`. Quellcode: `web_publish.py` und `web/`. Die Publikation und ihre Wiederholungen laufen im bestehenden Patchnotes-Dienst; das Website-Backend wird dafür nicht geändert oder neu gestartet.

`EarlySalty/caddy-config`, `hosts/v50671/Caddyfile`, ergänzt die Auslieferung mit `handle_path /patchnotes/*` vor dem breiten Legacy-Matcher `/patch*`. Auch die CSP für Discord-Emoji-Bilder steht dort. `/patch/` bleibt als Balance-Timeline unverändert. Es wird weder dessen Vite-Basis geändert noch dessen bisherige API umbenannt.

Die Navigation dieses Repositories darf **erst nach** der Caddy-Ergänzung, dem Publisher-Deploy und dem erfolgreichen öffentlichen Abruf von Archiv und Einzelpatch aktiviert werden. Danach werden `dl-brand/nav.js` und `deco-elevator-new/index.html` aus dem geprüften Stand übernommen, ohne andere Brand-Dateien oder `social-preview/` zu löschen. Auf `/patch/` bleibt die Patchnotes-Etage des Menüs aktiv.

Die Prüfnachweise und konkreten Gegenstücke dieses Releases stehen in `.tasks/2026-09-20-patchnotes-web/CONTRACT.md`. Für die Patchnotes-Änderung ist kein Website-Rust-Build und keine Migration nötig.

## Deadlock Wrapped (Beta)

Wrapped besteht aus der statischen Seite `dl-wrapped/` ohne Build und dem Endpunkt `GET /api/wrapped/me?year=<Jahr>` im Website-Backend auf 8772. Wie Wrapped jedes Jahr wieder öffnet und was vorher zu prüfen ist, steht in `docs/internal/wrapped.md`. Beide laufen nur auf `deutsche-deadlock-community.de`, nie auf dem Admin-Host.

Die Routen stehen in `EarlySalty/caddy-config`, `hosts/v50671/Caddyfile`, Branch `feat/deadlock-wrapped`, vor `handle /api/public/*`:

- `/api/wrapped/*` geht an `127.0.0.1:8772`, ohne `X-Admin-Validated` und `X-Admin-User`.
- `/wrapped` leitet per 308 auf `/wrapped/` weiter.
- `/wrapped/*` kommt per `handle_path` aus `/home/naniadm/Documents/Website/dl-wrapped`, mit `X-Robots-Tag: noindex, nofollow` und `Cache-Control: no-cache`.

`tests/wrapped-routes.test.mjs` im Caddy-Repository prüft die adaptierten Routen. Wrapped steht bewusst nicht in `scripts/build-sitemap.mjs` und hat keinen Navigationseintrag.

Reihenfolge: zuerst Backend-Deploy mit der neuen Migration und Prüfung von `/api/wrapped/me` (ohne Sitzung 401), dann `dl-wrapped/` in die Runtime übernehmen, danach Caddy-Branch zusammenführen, validieren und neu laden. Abschließend `/wrapped/` öffentlich abrufen und den Header `X-Robots-Tag` prüfen. Nachweise und Messwerte stehen in `.tasks/2026-12-10-deadlock-wrapped/PROOF.md`. Die Nachrichtenzahlen hängen nicht vom Discord-Nachrichten-Backfill ab, es gibt dafür keine Deploy-Reihenfolge: 2026 zählt immer über den Lebenszeitzähler wie auf main, jedes Jahr ab 2027 über die Ereignisse (Regel und Begründung in `docs/internal/wrapped.md`).

Unbekannte Pfade unter `/updates/` beantwortet Caddy mit 404, `/updates` leitet auf `/updates/` weiter. Eine neue Seite dort braucht keine Caddy-Änderung, ein neuer Pfad außerhalb davon schon: erst Caddy, dann die Website.

## Suchindexierung und Trainingscrawler

`node scripts/build-robots.mjs` erzeugt die gemeinsame Regel für alle Crawler. Öffentliche Community-Inhalte sind freigegeben. Rechtstexte, Authentifizierung, APIs, Dashboards und persönliche Seiten sind ausgeschlossen. `scripts/crawler-policy.mjs` enthält die gemeinsamen Ausschlüsse für robots.txt und Sitemap. Die Freigabe ermöglicht den Abruf; über Indexierung und Aufnahme in Trainingsdaten entscheidet der jeweilige Anbieter.

`node scripts/build-sitemap.mjs [ausgabedatei]` erzeugt die öffentliche Sitemap aus den Website-Einstiegen und den bestehenden Einträgen. `/docs/` und `/faq/` gibt es seit dem 2026-12-09 nicht mehr öffentlich; der Generator entfernt sie. Rechtstexte, private Pfade und die alte weitergeleitete Blogadresse gehören nicht hinein. Änderungsdaten stammen aus Git statt vom Anlegen des Build-Worktrees.

Das Supportwissen liegt in Deadlock-Brain unter `knowledge/` und wird nur über das Brain beantwortet, nicht als Webseite ausgeliefert. Caddy liefert `/docs/` und `/faq/` als 404 aus.

## Externer Routenvertrag: Community-Clips

`/community-clips*` gehört nicht zu diesem Repository. Caddy leitet den Pfad
auf der Hauptseite vor dem statischen Dateiserver an den Clip-Studio-Listener
des dl-bot (`127.0.0.1:8809`, Repository Deadlock-Bots,
`rust/bin/dl-bot/src/clip_studio`). `/clips` und `/clips/*` antworten in Caddy
mit 308 auf `/community-clips/`.

| Alter Pfad | Ziel (dl-bot, permanente Weiterleitung) |
|---|---|
| `/community-clips/submit/`, `/vote/`, `/privacy/`, `/self/`, `/review/`, `/team/`, `/owner/` | die neuen Clip-Studio-Seiten laut `LEGACY_REDIRECTS` in `clip_studio/pages/mod.rs` |

Regeln:

- Dieses Repository darf unter `/community-clips*` nichts ausliefern oder
  spiegeln, weder in `dl-landing/dist` noch als Vite-Eingang.
- Die Navigation verlinkt `/community-clips/`; der Link funktioniert nur mit
  der Caddy-Route und dem dl-bot zusammen.
- Reihenfolge beim Ausrollen: erst Caddy und dl-bot, danach die Website.
- Lokale Vorschau: `npm run dev` und `npm run preview` in `dl-landing`
  leiten `/community-clips*` an `CLIP_STUDIO_ORIGIN` weiter
  (Standard `http://127.0.0.1:8809`, etwa
  `dl-bot ccs-preview --port 8809 --brand <dl-brand>`). Läuft dort nichts,
  antwortet der Proxy mit einem Fehler statt mit der Startseite.
- `web.config` (IIS) hat keine SPA-Rückfallregel; der Pfad endet dort mit 404.
