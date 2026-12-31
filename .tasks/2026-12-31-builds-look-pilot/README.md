# Two looks for the tool pages, tried on /builds/

## Goal

Two preview pages show the tier list with the same data and functions in two looks, so one can be chosen from real pages. The live page `/builds/` stays as it is.

- `/builds/look-a/`: brass accent, parchment tier headers, one table per tier.
- `/builds/look-b/`: flat dark data surfaces, one filter panel, one table with a meter around 50 %.

Both pages are `noindex, nofollow`, are not linked and are not in the sitemap. Header, footer and hero are the shared ones.

## Where things live

- Shared rules per look for later tool pages: `dl-brand/app-a.css`, `dl-brand/app-b.css`, scoped to `.app-page`.
- Behaviour shared by the live page and both looks: `dl-tierlist/src/tierlist-core.js`.
- Parts used only by the two looks: `dl-tierlist/src/look-parts.js`.

## Checked

- Live page: DOM equal before and after the code split in 11 states.
- Shared header, menu and footer: computed styles of 140 elements equal to the live page at 390 and 1280 in both looks.
- Search, detail, copy, vote, skill change and the failed, slow, offline and empty states in the browser.

## Open

- Choose a look. After that the other look, its brand file and both preview pages are removed and the chosen one moves to `/builds/`.
- The change value is almost always 0.00 in the data; decide whether the final page shows it.
