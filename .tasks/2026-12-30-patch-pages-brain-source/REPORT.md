# WP9l part 2: the patch pages read the Brain's published patch lines

Branch `earlysalty/patch-pages-brain-source`, based on `origin/main` 3a51a19. Not merged, not deployed.

## Result

- `/api/public/patch-timeline` and `/api/public/patch-timeline/events` answer from `serve.patch_page_version` and `serve.patch_page_line_head`. No production code of the Website reads `brain.patch_events` any more. Two texts still name it as the origin of old figures: `dl-landing/blog/deadlock-stimmung-2026/data.js:47` and `dl-patch/public/hero/holliday.html:212`.
- New module `builds/backend-rust/src/patch_book.rs`. Version and lines come from one statement. A request reads only the version; an unchanged version is answered from memory. On a new version one request reloads and the others wait for it.
- The page has German labels, filters and styles for all eight change types, for lines without a type and for `objective`.
- The host rule for the source lives only in the backend; `dl-patch/src/source-from-url.mjs` is deleted.

## Proof

| Check | Result |
|---|---|
| `cargo fmt --check` | green |
| clippy `--all-targets --all-features -D warnings` | green, in a copy next to a fresh Deadlock-Bots clone |
| Backend tests as the gate runs them (`gate_hook.py --repo-tests`, throwaway Postgres) | 253 passed at aee7231 |
| `node --test` in `dl-patch` | 8 passed |
| `git diff --check`, `gitleaks` over the branch | clean |
| Seven Python page tests in `scripts/` | same failures as before the change: `phase0`, `phase2-wordmark` and `phase4` were already red, the other four are green |
| Production build (`npm run build` in `dl-patch`) | **not run**, see open points |
| Rendered page, 1280 px and 390 px | checked with sample answers recorded from the real Rust code, served by a local mock through the Vite dev server |

Browser check at 390 px, each seen as an image: the sticky filter bar, the Shiv panel with its ability lines, a patch with 260 lines (20 rows, then 70 after "load more"), the Kartenziele feed, and every badge including "Ohne Einordnung" and "Sonstiges". At 1280 px the top of the dashboard was seen as an image; the hero panel, the long patch, all entity filters and all change filters were checked there by reading the page content and measuring. No horizontal overflow at either width. The first version made the sticky filter bar 323 px high on a phone; the change filter now stays in one scrolling row and the bar is 247 px high (aee7231).

Console: no JavaScript errors. The messages came from the local setup: 404 for the shared `nav.js` and two fonts, a blocked analytics request, and 400 from the mock for filter combinations that were not recorded. The shared navigation, images, fonts and hero styling were therefore not checked.

Four new backend tests cover paging and reload on a new version, the filters, missing data, and one reload for concurrent requests.

Not tested: the real v150 objects and the `brain_readonly` role. The tests create the two objects themselves. The v150 migration grants `brain_readonly` SELECT on exactly these two objects.

## Failure behaviour

| State | Before | Now |
|---|---|---|
| Version or reload fails, lines in memory | error 500, although an answer was cached | last lines, plus a warning in the log |
| Version or reload fails, nothing in memory | error 500 | error; the page falls back to the patch note posts |
| No version row, or zero lines | empty list | 503 "Die Patchdaten sind gerade nicht verfügbar.", or the last lines if there are any |
| Backend starts before v150 is live | not applicable | starts; both routes return an error until v150 is there (covered by a backend test) |

These routes never had an ETag, so there is none to follow the version. The answer held in memory follows it.

## Who receives each value and what a visitor sees

| Value | Reader | Visitor sees |
|---|---|---|
| `version` | backend only | nothing |
| `patch_id`, `line_no`, `piece` | order, patch filter, `id` of a line | lines in the order of the patch |
| `title`, `url`, `released_at` | patch card, line, detail panel | title, link, German date |
| `section` | search, `top_entities` when a line has no name | nothing directly |
| `entity_type` | filter and label | Heroes, Items, Abilities, Kartenziele, Systeme; unknown: Sonstiges |
| `entity_name` NULL | sent as `General` | "Allgemein" |
| `ability_name` | line title, own entry in the hotspots | "Shiv · Bloodletting" |
| `change_type` | badge, filter, counts | Buff, Nerf, Geändert, Bugfix, Neu, Entfernt, Rework, Umbenannt |
| `change_type` NULL | badge, filter `none` | "Ohne Einordnung" |
| unknown `change_type` | badge | "Sonstiges" in grey; no filter of its own, found under "Alle" |
| `line_text` | line, search | the line |
| `old_value`, `new_value` | value chip, value counts | "520 → 550"; no chip when both are NULL |
| `stat_name` | search only | nothing directly |
| unknown host | source filter | "Andere" |
| empty head | failure state | patch note posts instead of an empty list |
| old names `fix`, `mechanic_change`, `balance_delta`, `change` | backend, for direct API calls only; the page keeps no filter in its URL or in storage | nothing on the page; an API call gets the lines of the matching new filter |

## Changed response fields

- Events. Removed: `subject`, `normalized_line`, `confidence`. New: `line_text`, `ability_name`, `piece`. `id` is now a string `patch-line-piece`. `patch_id` is the Brain's number as a string. `line_index` is `line_no`. `change_type` can be null and uses the new names. An ability line carries the hero in `entity_name`.
- Patches. New: `objective_events`. `hero_events` includes ability lines, `fix_events` counts `bugfix`, `top_entities` counts abilities for their hero.
- Entities. `mechanic_events` counts `changed`, `fix_events` counts `bugfix`, `latest_change_type` can be null. Objectives are included. An ability line counts for its hero and for the ability.
- Summary. `change_types` uses the new names and `none` for NULL.
- Order inside a patch is now ascending by line; it was descending.

`/api/public/patch-notes` is unchanged.

## Consumers

- `dl-patch/src/patch.js` is the only code that parses these routes.
- `src/agent/table.rs:18-20` and `src/route_access.rs:38-40` list the routes; unchanged.
- Caddy `hosts/v50671/sites/ddc.caddy:964` forwards all three paths; unchanged.
- `/patchnotes/` comes from the patch notes bot, and the Deadlock-Bots dashboard serves its own patch notes. Neither uses these routes.

## Deployment on this host (looked up, nothing deployed)

Order: v150 live, then the backend, then `dl-patch/dist`. Between the last two steps, and in tabs that stay open, the old page shows "Patch change" instead of the line text because `normalized_line` is gone. Keep that gap short.

- Backend: system unit `deadlock-website-backend.service` runs `/opt/deadlock/website-backend/current/ddc-website-backend`; `current` points to `releases/92dc3aede2e8e84fe134866f79549ccf3296af15`.
- `scripts/deploy_builds_backend.sh` needs a clean checkout on `main`. It runs plain `cargo build --release --locked` only if `releases/<HEAD>` does not exist. Plain cargo is not allowed on this host until 2027-01-04, so the binary has to be built elsewhere and placed there with `source-sha.txt` and `SHA256SUMS`; the script then activates it, restarts, checks health and rolls back on failure.
- Build from a clean clone next to a fresh Deadlock-Bots clone. The local Deadlock-Bots checkout is stale and breaks `--locked` builds and the tests. How release 92dc3ae was built is not documented.
- Page: Caddy serves `/home/naniadm/Documents/Website/dl-patch/dist` (link to `/home/nathanael/repos/Website`). Run `npm run build` in `dl-patch` of that checkout once the branch is on `main`.

## My own choices

- The last lines stay visible when the database fails, instead of an error.
- The limit of 220 entities is gone. The page limits stay: 20 lines by default, 50 at most. `top_entities` stays at five per patch.
- Filter name `none` and label "Ohne Einordnung" for lines without a type; all other German label wording.
- The patch filter also accepts the post URL and `patch_<number>`. An old link by URL matches only if the Brain holds the same URL.
- Lines are shown in the order of the patch.
- One scrolling row for the change filter on phones.

## Compared with the user's words

- "AUFTRAG.md fully implemented, reviewed, merged, deployed and proven" (12-24 10:08, paraphrased): this is one part. It is implemented and tested; review, integration, deployment and live proof are still to come. Dropping the old table waits for the user's go and is not prepared here.
- "die Infos müssen über das brain kommen" (12-28 08:45): the patch lines on this page now come from the Brain's published data.
- "Deploy ist nur auf den host gesperrt remote aber nicht" (12-27 08:52): the route above builds the binary elsewhere.
- The other forwarded messages (abbreviation list, bot actions, Twitch announcements, Steam builds, live coach, release DMs, standard answers, status questions) do not concern this part. Nothing was done for them here.
- Not seen by me: the message of 2026-12-26 15:07 UTC, withheld because of a credential word, and one attachment that was not forwarded. If either concerns the patch page, it is not considered.

## Open points

1. The production build of `dl-patch` has not run. The guardrail refuses it on a branch that differs from `origin/main`, also in a scratch copy, and I did not work around it. The integrator has to run it before switching `dist`; until then the frontend is proven only through the dev server and its tests.
2. Once v150 is live, check both routes against the real data with the service's own role.
3. Expected on the live page: about 11,750 lines in 139 patches instead of 15,879 rows in 312 posts. According to part 1 most of the difference is duplicates and non-patch posts, but 86 Hero Labs lines from 10 posts (October 2024 to February 2025) have no source in the Brain and disappear. The page does not say so. Whether that is acceptable is for the orchestrator or the user to decide before the switch.
