# Look B on the real /builds/ and /builds/history/

## Goal

The tier list and its history show their content in look B. The shared header, hero and footer stay. Data and API calls stay.

## What changed

- `/builds/` uses the same script and styles as the preview `/builds/look-b/`: `src/look-b.js`, `src/look-b.css`, `dl-brand/app-b.css`.
- `/builds/history/` is grouped by patch. Each snapshot is a native `details` element. The newest one is open, tier changes stay visible while a snapshot is closed.
- Winrates on both pages come from `percent()` in `src/look-parts.js`, in German number format. One value moves by this: 48.55 now reads 48,6 % instead of 48.5%.
- `src/main.css` and `src/tierlist.js` are removed. Only the two old pages imported them. The admin page has its own `admin.css`.
- `resolveHeroCatalog` returns the raw image address, because `portrait()` resolves it.

Both preview pages, the admin page and `world.css`, `tokens.css`, `nav.css`, `app-a.css` are unchanged.

## Checked

- Built CSS of look-a, look-b and admin equal before and after.
- Both pages at 390 and 1440 with the live API answers of 2026-12-31: no horizontal overflow.
- Loading, failed with retry, empty, skill switch, fast skill switch, deep link, search, tiles and list, hero detail, vote, keyboard on the snapshots.

## Undo

Revert the commit of this branch. No data or API change is involved.

## Open

- "Veränderung" reads ±0,00 because of the backend data.
- Remove `look-a`, `app-a.css` and both preview pages once the look is confirmed.
