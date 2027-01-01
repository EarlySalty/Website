# Gate round 1

Finding: the card grid on `/videos/` shows one column at 1440 px in the gate shot.

- Real browser (T3 preview, before the fix): three columns of 400 px at 1440. The single column comes from the Moli renderer, which does not resolve `repeat(auto-fill, minmax(min(100%, 300px), 1fr))`.
- Fix: `.videos-grid` uses fixed steps like the old skin: one column, two from 720 px, three from 1080 px. Real browsers keep three columns at 1280 and 1440.
- Class: `auto-fill|auto-fit` in the new skin. Members in `ddl.css`: 1, fixed. The inline grids in `VideosPage.tsx` only apply to the unchanged builds skin: exempt.
- Must keep working: one column at 390, no horizontal overflow, playlist and creator pages use the same class.
