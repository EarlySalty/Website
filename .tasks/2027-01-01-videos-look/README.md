# Look B on /videos/

## Goal

The video library, its playlist and creator pages and the not-found view show their content in look B with the shared header, poster head and footer. Data and API calls stay. YouTube videos play again.

## What changed

- `MODE=ddl` of `builds/frontend` loads `/brand/tokens.css`, `nav.css`, `world.css`, `app-b.css` and `nav.js`. Page-only rules live in `src/styles/ddl.css` under `.world-videos`.
- `VideosPage.tsx` carries both skins. `MODE=builds` keeps its old markup and styles, now scoped to `.ddl-page`.
- The player iframe sends `strict-origin-when-cross-origin`. The site answers with `Referrer-Policy: no-referrer`, and YouTube refuses embeds without a referrer ("Fehler 153").
- Sign-in and sign-out moved from the old header into a bar below the head.

## Checked

- Sample data at 390: filled, empty, loading, failed, filters, creator area, playlist, creator, unknown id, refused agent session, failed sign-out. At 1440: filled, empty, loading, failed, filters, playlist, creator area. No horizontal overflow.
- A public video plays at both widths under `no-referrer` and the live CSP.
- `MODE=builds` at `/builds/` and `/builds/videos`, five states at 390 and 1440: computed styles and positions equal before and after.

## Publish

After the merge, in a clean checkout of `main`: `scripts/release_videos_frontend.sh deploy`.

## Undo

Revert this branch and run the same script, or point `Runtime/website-videos/current` back to the previous release.
