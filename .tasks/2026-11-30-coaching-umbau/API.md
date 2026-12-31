# Area B internal API contract (backend <-> SPA)

Binding inside area B. Upstream contract: Deadlock-Bots `.tasks/2026-11-30-coaching-umbau/CONTRACT.md` (read from
`~/.worktrees/coaching-umbau-bot/.tasks/2026-11-30-coaching-umbau/`). Change only via the area B sub-orchestrator.
All paths are relative to `https://deutsche-deadlock-community.de/coaching`. JSON keys snake_case.

## Deploy ordering

The backend has no migrator; the `coaching` schema comes from Deadlock-Bots `dl-central-db`. This branch reads and writes
columns and tables added by area A's `20261130120000_coaching_rework.sql` (`requests.experience_key`, `time_keys`,
`card_*`, `coaches.vacation_*`, `main_heroes`, `suggestion_log`, ...). It must not be merged to `main` or deployed before
that migration is applied to the live `deadlock` DB. Evidence: `proof/live-schema-gap.txt`. The backend enforces this:
`db::init` lists `20261130120000` in `REQUIRED_CENTRAL_MIGRATIONS` and refuses to start until that migration is in
`_sqlx_migrations`, so a deploy of `main` before area A's migration fails at startup instead of answering 500.

## Facts measured on live data (2026-11-30, aggregates)

- `coaching.sessions.coach_id` holds `coaches.id` for 75 rows and the coach's Discord id as text for 41 rows. Every
  coach join must match both: `(s.coach_id = c.id OR s.coach_id = c.discord_user_id::text)`. One shared SQL fragment.
- Session status values: `active`, `waiting_survey`, `completed`, `survey_completed`, `cancelled`, `aborted`. Completed = `completed`
  or `survey_completed`. Request status values: `pending`, `analyzing`, `analyzed`, `matched`, `completed`, `cancelled`, `invalid`.
- `core.meta_users` has no `admin` row.

## Roles

- `is_owner`: `user.role == "admin"` OR Discord id in config list `COACHING_OWNER_DISCORD_IDS` (comma list; unset means
  the default `662995601738170389`, set but empty means no Discord-id owner). One helper `require_owner_user`. Owner passes every coach check too.
- Coach area access: active row in `coaching.coaches` (existing `is_active_coach`) OR owner.
- `GET /api/auth/me` returns `user.is_coach` and `user.is_owner`. `user.is_coach` keeps its scrim meaning: `role == "admin"`
  OR an active coach row, never owner by Discord id alone. The SPA opens the coach area for `is_owner || is_coach` and
  gates scrim pages and menu items on `is_coach` only.
- An owner with a Discord id but without a coach row reads every coach view but cannot author goals, notes or
  appointments: those writes answer 403 because the author coach would be NULL. `coach/summary` reports this as
  `can_author = false`. The admin-host header admin (no Discord
  id) keeps the behaviour of main and writes with coach_id NULL.
- Coach endpoints: 401 without session, 403 for a non-coach. Owner endpoints: 403 for a coach. A coach only ever gets
  own data: own sessions, coachees with at least one own session, own appointments, own numbers. Owner gets all.
- Every by-id handler (coachee, goal, milestone, note, appointment, session) checks ownership, not only the list.

## Error texts

- The SPA shows the server `detail` verbatim for 400, 403, 404 and 409 (`dl-coaching/src/lib/errorText.ts`,
  `serverErrorText`); 401, 5xx and bodies without a JSON `detail` show the page's German fallback. So every 400, 403,
  404 and 409 detail a backend path reachable from dl-coaching can return is a German sentence a player or coach
  understands, without field names or other jargon. This covers the shared guards and helpers, not only the handlers.
- Guards: `require_coach_user` 403 "Nur für aktive Coaches und die Coaching-Leitung.", `require_owner_user` 403
  "Nur für die Coaching-Leitung.", `require_admin_user` 403 "Nur für Admins.", `parse_discord_user_id` 400
  "Die Discord-ID ist ungültig.". `AppError::Json` answers 400 "Die Angaben haben ein ungültiges Format." and logs the
  serde error. Axum extractor rejections answer plain text, so the SPA falls back to its own text.
- Guard: backend test `coaching_roles_gate_coach_and_owner_endpoints` asserts the coach guard detail.
- Open outside this branch: `routes/scrim_proxy.rs` still answers English 400/403/404 details on SPA-reachable
  `/scrim/*` paths (356-391, 538, 2233, 2240, 2336-2392, 2437-2449, 2521, 2548, the "Scrim route not found" fallback
  at 3315 and the upstream passthrough at 2458). Repo-review backlog; `proof/roles.txt` was recorded before this change and still shows the old "Coach only" detail.

## Labels (SPA `src/lib/labels.ts`, owned by the SPA worker)

CONTRACT 3 tables verbatim, plus status:
session `active` "Läuft", `waiting_survey` "Wartet auf Umfrage", `completed`/`survey_completed` "Abgeschlossen",
`cancelled` "Abgebrochen"; request `pending`, `analyzing` and `analyzed` "Offen", `matched` "Angenommen", `completed` "Abgeschlossen",
`cancelled` "Geschlossen", `invalid` "Ungültig". Unknown keys render as the key.
Ranks: existing `RANKS` in `src/lib/coachingRequest.ts`. Heroes: `scripts/data/heroes.json` names.

## Endpoints

Existing, changed:
- `GET /api/coaching/coaches`, `GET /api/coaching/coaches/{id}` (public): add `main_heroes`, `wanted_heroes`, `rank_min`,
  `rank_max`, `coach_experience`, `time_keys`, `completed_sessions` (count of completed sessions via the shared join).
  Never vacation. Explicit column lists only.
- `POST /api/coaching/requests`: body adds `experience_key` (required, CONTRACT 3 player domain), `time_keys` (non-empty,
  CONTRACT 3 domain, deduplicated), `preferred_coach_id` (optional, `coaching.coaches.id` of an active coach).
  Unknown keys = 400 with German message. Free text columns still filled with joined labels. Notification
  `request_created` gains `experience_key`, `time_keys`, `steam_linked`.
- `GET /api/coaching/platform/me` (player, Mein Coaching): `requests: [{ id, bot_request_id, status, hero, rank,
  created_at, coach_display, thread_url }]`, `sessions: [{ id, status, started_at, completed_at, created_at,
  coach_display }]` (coach name via shared join, newest first by `COALESCE(started_at, created_at)`), `notes` = takeaways
  only (`shared_with_user`), goals, appointments as today. The SPA groups the notes by `session_id` under the matching
  session and puts notes whose session is not in `sessions` under „Weitere Coachings“.
- `POST /api/coaching/platform/coachees/{id}/notes`, `PATCH|DELETE /api/coaching/platform/notes/{id}` (coach): shared
  notes follow the product rule „a shared note belongs to a session, coach and player see it, it stays until the player
  deletes it“. POST with `visibility = 'shared_with_user'` needs a `session_id` of a session of that coachee that the
  caller sees; missing, `null`, empty, blank, unknown or another coachee's session = 400 with a German message, nothing
  written. Coach-only notes keep the old rule (optional session, unknown session 404). PATCH may change `content` of
  any visible note; switching a session-less note to `shared_with_user` = 400, switching a shared note to `coach_only` =
  403. DELETE of a shared note = 403 (German message); coach-only notes stay deletable by their coach and the owner.
  Only website writer of `coaching.session_notes`; the bot writes none.
- `GET/PATCH /api/coaching/platform/coaches/me` (coach): adds the profile fields above plus `vacation_from`,
  `vacation_until` (ISO dates, both or none, until >= from), `profile_complete`, `onboarding: { profile_complete,
  heroes_set, ranks_set, experience_set, times_set }`. PATCH validates every key against the domains; rank_min <= rank_max
  by `RANKS` order.
- `GET /api/coaching/platform/appointments`: coach gets own only.
- `/api/coaching/requests/{id}/match` stays bot-token only. `platform_queue` and every "reserve"/"claim" field is unused by
  the SPA; no website path claims a request.

Field types (backend is the source): every `bot_request_id` is a JSON number (`i64`) or `null` when the request has
no bot id yet (website request the bot has not mirrored). This holds for `/platform/me` requests, the `request` of
`coach/coachings/{session_id}` and `coach/anfragen`. The SPA offers the pre-check and the `#anfrage-<id>` anchor only
for a number. `coach/coachings/{session_id}` returns `session` in the same shape as one
`coach/coachings` list entry.

New (coach unless marked):
- `GET /api/coaching/platform/coach/summary`: own 30-day numbers `{ suggestions, claimed, no_time, no_reaction,
  assignments, releases, completions, completions_with_takeaways, active_coachings, profile_complete, on_vacation,
  can_author }`. `can_author` is `CoachActor::can_author`, the same predicate that answers 403 on creating goals,
  notes and appointments. The SPA (`useCanAuthor`) hides the three create forms and every text that promises them
  when it is false, and shows a German note instead.
- `GET /api/coaching/platform/coach/coachings`: `[{ session_id, coachee_id, player_display, status, started_at,
  completed_at, created_at, has_takeaways, thread_url }]`, own only, newest first.
- `GET /api/coaching/platform/coach/coachings/{session_id}`: `{ session, player: { coachee_id, display_name, rank,
  current_focus }, request: { bot_request_id, hero, rank, experience_key, time_keys, current_problems, steam_linked } | null,
  takeaways: [note with is_own], goals: [goal with milestones], protocols: [{ id, session_id, content, created_at,
  coach_display }], thread_url }`. `protocols` are the coachee's notes with `visibility` other than
  `'shared_with_user'` (`coach_only` and legacy NULL), of every session and session-less, newest first, filtered like
  `GET coachees/{id}`: a coach gets only notes whose `coach_id` is one of the own ids, the owner gets all. Read only;
  the SPA shows them with `current_focus` under „Frühere Protokolle“ and offers no write path for them. `is_own` is true when the caller may
  edit that note (own note, or owner); the SPA shows Bearbeiten only then and never a delete control, because only the
  player deletes a takeaway. 404 for someone else's session (owner sees all).
  Takeaways are written with the existing notes endpoints (`visibility = 'shared_with_user'`). `player.coachee_id`
  is resolved from the session's Discord id; a bot session without a coachee row gets one on the first detail read
  (same row the website request path creates). It is `null` only when the session has no Discord id, and the SPA then
  shows a German state instead of the takeaway and goal forms. `coachee_id` in the list can be `null` as well.
- `DELETE /api/coaching/platform/me/notes/{note_id}` (player, any signed-in user): deletes one shared note of the
  caller's own coachee row (`coachees.discord_user_id` = session user). 404 for a coach-only note, someone else's note,
  an unknown id or a session user without a numeric Discord id. `{ ok: true }` on success. Mein Coaching offers it as
  „Notiz löschen“ with an inline confirmation.
- `GET /api/coaching/platform/coach/anfragen`: open requests (`status='analyzed'`), oldest first: `[{ bot_request_id,
  created_at, hero, rank, experience_key, time_keys, current_problems, wish_coach_display, steam_linked,
  no_time: [display_name], card_url }]`. `card_url` from CONTRACT 7 or null. Read only.
- `GET /api/coaching/platform/requests/{bot_request_id}/precheck` (coach) and
  `GET /api/coaching/platform/internal/requests/{bot_request_id}/precheck` (bot token): CONTRACT 5 shape.
- `GET /api/coaching/platform/leitung` (owner): `{ heads: { open_requests, oldest_open_at, median_claim_hours,
  assignment_share, takeaway_share }, coaches: [{ coach_id, display_name, suggestions, claimed, no_time, no_reaction,
  assignments, releases, completions, completions_with_takeaways, profile_complete, vacation_from, vacation_until }] }`.
  30-day window, `is_legacy` excluded from the median, numbers only from CONTRACT 7 sources.

Thread URL: `https://discord.com/channels/1289721245281292288/<thread_id>` from `coaching.requests.thread_id`, falling back
to `coaching.sessions.discord_thread_id`; null when neither exists.
Endpoints that need new columns are built and tested only against the real migration file from area A, never a stand-in.

## SPA routes (CONTRACT 6)

`/` (Coaches), `/coaches/:id`, `/anfrage`, `/so-laeufts`, `/mein-coaching`, `/coach`, `/coach/coachings`,
`/coach/coachings/:sessionId`, `/coach/anfragen` (anchor `#anfrage-<bot_request_id>`), `/coach/termine`, `/coach/profil`,
`/coach/hilfe`, `/leitung`, scrim paths unchanged (`/me/scrims`, `/scrims`, `/scrims/teams/:id`, `/scrims/signup`,
`/scrims/lage`).
Redirects keep query and hash: `/me` (exact) -> `/mein-coaching`, `/dashboard` -> `/coach`, `/overview` -> `/coach`
(owner: `/leitung`), `/coachees/:id` -> `/coach/coachings?spieler=<id>`. `/` and `/coaches` both render the coach list.
