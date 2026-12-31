# API-Contract – Deadlock Tier-Liste

Dieses Dokument beschreibt die HTTP-Schnittstellen, die das Backend für die Tier-Listen-Frontend-Anbindung bereitstellen muss.

## Auth

- Authentifizierung via `master_dash_session` Cookie (Discord OAuth2 Flow)
- Login: `https://admin.deutsche-deadlock-community.de/auth/discord/login?next=%2Fbuilds%2Fadmin%2F`. Nach der Anmeldung geht es zurück auf `https://deutsche-deadlock-community.de/builds/admin/`. Quelle für Route und Rücksprungziel: `TIERLIST_ADMIN_URL` in Deadlock-Bots, `rust/crates/dl-dashboard/src/web.rs`. Live geprüft am 31.12.2026 mit Release `c6269bf3e`: Die Route leitet mit 302 zu Discord weiter, und der Rückweg `/callback/discord` behält das Ziel `/builds/admin/`.
- Session läuft über den bestehenden Deadlock-Bots Auth-Flow

---

## Endpunkte

### `GET /api/tierlist`

Gibt die aktuelle Tier-Einteilung zurück.

**Auth:** nicht erforderlich

**Response `200`:**
```json
{
  "lastUpdated": "2026-04-15T12:00:00Z",
  "description": "Tier-Liste der Deutschen Deadlock Community.",
  "tiers": {
    "S": {
      "label": "S Tier – Empfohlen",
      "color": "#FFD700",
      "heroes": ["haze", "infernus", "dynamo"]
    },
    "A": {
      "label": "A Tier – Meta-Defining",
      "color": "#FF8C00",
      "heroes": ["abrams", "ivy"]
    },
    "B": {
      "label": "B Tier – Viable",
      "color": "#3B82F6",
      "heroes": ["mcginnis", "lash"]
    },
    "C": {
      "label": "C Tier – Situativ",
      "color": "#06B6D4",
      "heroes": ["paradox", "pocket"]
    }
  }
}
```

---

### `PUT /api/tierlist`

Speichert eine neue Tier-Einteilung. Nur für authentifizierte Admins.

**Auth:** erforderlich (`master_dash_session` Cookie)

**Request Body:**
```json
{
  "tiers": {
    "S": { "label": "S Tier – Empfohlen", "color": "#FFD700", "heroes": ["haze"] },
    "A": { "label": "A Tier – Meta-Defining", "color": "#FF8C00", "heroes": ["abrams"] }
  }
}
```

**Response `200`:**
```json
{
  "ok": true,
  "lastUpdated": "2026-04-16T10:30:00Z"
}
```

**Response `401`:** Session abgelaufen oder fehlend

---

### `GET /api/tierlist/history`

Gibt den Änderungsverlauf der Tier-Liste zurück, sortiert nach Datum (neueste zuerst).

**Auth:** nicht erforderlich

**Response `200`:**
```json
[
  {
    "patch": "Patch 1.4",
    "date": "2026-04-10T12:00:00Z",
    "changes": [
      {
        "heroId": "haze",
        "heroName": "Haze",
        "heroImage": "/heroes/haze.png",
        "oldTier": "A",
        "newTier": "S",
        "oldColor": "#FF8C00",
        "newColor": "#FFD700"
      }
    ]
  }
]
```

Leere History → `[]`

---

### `GET /api/tierlist/me`

Gibt den aktuell eingeloggten Admin zurück. Wird vom Frontend zur Auth-Prüfung verwendet.

**Auth:** erforderlich (`master_dash_session` Cookie)

**Response `200`:**
```json
{
  "id": "1234567890",
  "username": "DiscordUser#0000"
}
```

**Response `401`:** Nicht eingeloggt → Frontend zeigt Login-Screen

---

### `GET /api/heroes`

Gibt alle konfigurierten Heroes zurück. Einen statischen Ersatz gibt es nicht.

**Auth:** nicht erforderlich

**Response `200`:**
```json
{
  "abrams": { "id": "abrams", "name": "Abrams", "image": "/heroes/abrams.png", "type": "Tank" },
  "haze": { "id": "haze", "name": "Haze", "image": "/heroes/haze.png", "type": "Carry" }
}
```

---

### `GET /api/admin/overview`

Zahlen für die Übersicht der Verwaltung. Query `bucket` wie bei `/api/tierlist` (`all`, `phantom_plus`, `eternus`), Standard `all`. Öffentlicher Pfad: `/builds/api/admin/overview`.

**Auth:** erforderlich (`master_dash_session` Cookie oder Agenten-Sitzung mit Leserecht)

Alle Zeiten in Unix-Sekunden, Siegquoten in Prozent mit zwei Nachkommastellen. Unbekannte Werte sind `null`, nie `0`.

**Response `200`:**
```json
{
  "bucket": "all",
  "generated_at": 0,
  "patch": {"id": "...", "unix": 0, "manual": false, "skipped": [{"title": "...", "unix": 0}]},
  "refresh": {"last_at": 0, "interval_seconds": 28800, "overdue": false},
  "thresholds": {"s_plus_min": 0, "s_min": 0, "a_min": 0, "b_min": 0},
  "min_matches": 500,
  "week": {"from": 0, "to": 0},
  "previous_week": {"from": 0, "to": 0},
  "week_available": true,
  "heroes": [{
    "hero_id": 1, "name": "...", "slug": "...", "image_url": "/heroes/x.png",
    "patch_winrate": 0, "patch_matches": 0, "patch_tier": "S",
    "week_winrate": 0, "week_matches": 0, "week_tier": "S",
    "previous_week_winrate": 0, "previous_week_matches": 0,
    "builds_active": 0, "upvotes": 0, "downvotes": 0,
    "has_description": false, "streamers_active": 0
  }]
}
```

- `patch.skipped`: neuere Beiträge im Patch-Feed, die nicht als Spielpatch zählen; `[]` ohne solche, `null`, solange seit dem Start keine Aktualisierung lief.
- `week_available: false`: die Werte der letzten 7 Tage fehlen, alle `week_*`- und `previous_week_*`-Felder sind `null`.

**Response `400`:** unbekannter Bucket (`invalid_bucket`). **`401`:** nicht angemeldet.

---

### `GET /api/admin/hero/{hero_id}`

Liefert die bearbeitbaren Daten eines Helden, auch abgeschaltete Builds und Streamer.

**Auth:** wie `GET /api/admin/overview`

**Response `200`:**
```json
{
  "hero_id": 1,
  "name": "...",
  "description": "...",
  "builds_meta": [{"build_id": 1, "build_name": "...", "author_name": "...", "is_active": true, "sort_order": 100}],
  "streamers": [{"id": 1, "twitch_login": "...", "display_name": "...", "sort_order": 100, "is_active": true}]
}
```

`PUT` auf denselben Pfad antwortet mit `{"ok": true, "hero": {...}}` in derselben Form.

**Response `400`:** ungültige ID. **`404`:** `hero_not_found`. **`401`:** nicht angemeldet.

---

### `GET /api/admin/me`

Angemeldetes Konto der Verwaltung.

**Auth:** wie `GET /api/admin/overview`

**Response `200`:** `{"id": 0, "username": "..."}`. **`401`:** nicht angemeldet.

---

### `GET /api/admin/settings`

**Auth:** wie `GET /api/admin/overview`

**Response `200`:**
```json
{
  "thresholds": {"s_plus_min": 52, "s_min": 50, "a_min": 48, "b_min": 46},
  "refresh_interval_seconds": 28800,
  "patch_override_unix": null,
  "description_text": "",
  "min_matches": 500
}
```

`patch_override_unix: null` heißt: Patch automatisch erkennen.

`PUT` auf denselben Pfad braucht eine Admin-Anmeldung, nimmt dieselben Felder einzeln oder zusammen an und antwortet mit dem gespeicherten Stand in derselben Form.

**Response `400`:** `invalid_json`, `invalid_thresholds`, `invalid_refresh_interval`, `invalid_min_matches` oder `invalid_patch_override`. **`401`:** nicht angemeldet.

---

### `POST /api/admin/refresh`

Holt die Zahlen sofort neu und legt je Bucket einen Snapshot an.

**Auth:** Admin-Anmeldung

**Response `200`:** Zusammenfassung mit `"ok": true`. **`502`:** `upstream_unavailable`, die Datenquelle antwortet nicht. **`401`:** nicht angemeldet.

---

## Notizen

- Frontend verwendet `credentials: 'include'` bei allen authentifizierten Requests
- Bei `PUT /api/tierlist` → `401`: Frontend zeigt Toast "Sitzung abgelaufen"
- Bei Netzwerkfehler/Backend offline: Frontend zeigt Toast und bietet JSON-Export an
- `lastUpdated` im Response wird vom Backend gesetzt (nicht vom Client)
- Backend nicht erreichbar: die Tierliste zeigt den zuletzt im Browser gespeicherten echten Stand mit Hinweis, sonst eine Fehlermeldung. Verlauf und Heldenliste zeigen eine Fehlermeldung. Statische Ersatzdaten gibt es nicht.
