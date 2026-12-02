# Coach-Hilfe layout: findings and proof

## Width (measured with Moli, rig, coach session)

Before: `.app-frame` and `.coaching-header` fixed at `max-width: 80rem` (1280 px), so the frame was 64 % of a 2000 px
viewport and 50 % at 2560. Inside it `.content-prose` capped the cards at 52rem (832 px) in a 1024 px main column.

After: one shared `--frame-width: min(100% - 2rem, max(80rem, 88vw), 112rem)` for header, frame and footer row; up to
1455 px viewport nothing changes (the 80rem floor), above that the frame grows with the viewport (1760 px at 2000,
cap 1792 px). Content pages (`ContentPageView`, used by Coach-Hilfe and So läuft's) render a section chip nav and two
sequentially balanced card columns via `repeat(auto-fit, minmax(28rem, 1fr))`; one column below about 920 px main
width and on phones. CSS multi-column, `min()` inside `minmax()` and container queries were rejected because Moli does
not lay them out, so they could not be proven.

## H1 under the sticky header (Ursache statt Symptom)

1. Mechanism, reproduced (`repro-scroll.sh`): on `/coaching/coach/termine` scroll to 300, click „Coach-Hilfe“ in the
   side menu, the new page keeps `scrollY 300`. The H1 sits at page offset 194, the sticky header ends at 114, so the
   H1 lands under the header. After the fix the same run reads `scrollY 0`.
2. Why possible: the SPA uses `BrowserRouter` (not a data router, so no `ScrollRestoration`) and the Layout never reset
   scroll on a route change. Anchor targets also had no offset for the sticky header (`scroll-padding-top` missing).
3. Why nobody noticed: every rig shot is a fresh full-page load at `scrollY 0`; no proof navigated inside the SPA.
4. Same pattern elsewhere: every route behind the side menu (fixed centrally in `Layout.tsx`), and the hash jump in
   `CoachAnfragenPage` (`scrollIntoView`) which also landed under the header (fixed centrally by
   `html { scroll-padding-top: 8rem }`, the old per-card `scroll-mt-28` is gone so the two no longer add up).
   No other react-router SPA in this repo.
5. The reset runs only for PUSH and REPLACE. Back and Forward (POP) keep the browser's restored position:
   `repro-scroll.sh` leaves Coach-Hilfe at 600, opens Termine (0), goes back and reads 600 again.
6. Deep links like `/coach/hilfe#fristen` mount after the auth spinner, so the browser's own fragment
   jump finds nothing. `useScrollToHash` (shared with `CoachAnfragenPage`) scrolls once the section exists;
   `repro-scroll.sh` reads a scroll position past the intro on a fresh load.
7. `useScrollToHash` skips every POP that is a history traversal: any POP after a `popstate` event, and the first
   render of a document the browser opened by Back or Forward (`PerformanceNavigationTiming.type` `back_forward`).
   A router key is not enough, because the first-load entry and native anchor entries (skip link) both read key
   `default`. Only a first visit (typed, linked or reloaded deep link) and router pushes (section chips) jump.
   `repro-scroll.sh` wraps `scrollIntoView` and lists every jump: before this fix Back into the first-load entry
   `/coach/hilfe#fristen` jumped again (`deepBack.jumps: fristen`, position 1477 kept only because Moli does not move
   the viewport on that call); after it `deepBack`, `chipBack` and `skipBack` read `none` and keep 1477, 700 and 900.
8. Clicking the same section chip twice jumps twice. The hash scroll re-runs on the router location key, not only
   on the hash, because a router `Link` to the current hash keeps the hash and gets a new key. `repro-scroll.sh`
   clicks „Fristen“, scrolls to the top, clicks it again: `chip.repeatJumps` read `none` before, `fristen` now.

## Scripts

- `measure.sh <phase> <role> <path> <width> [scroll]`: Moli shot plus frame, main and card geometry.
- `repro-scroll.sh`: scroll carry-over repro.
- Shots: `/home/nathanael/.claude/sichtpruefung/coach-hilfe-layout/{before,after}/` (not committed).
