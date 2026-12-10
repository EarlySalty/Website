# Twin sweep: fix/wrapped-ziffern-ohne-kasten, before gate round 2

Round 1 BLOCK: mid-word breaks in name fields (instance), no shrink floor, lost glow on "WRAPPED year".

## Class: every user or channel name rendered in the film

Pattern: `grep -nE '\$\{(esc|nameHtml)\([^)]*(name|rank|login|title)' dl-wrapped/wrapped.js`, plus share canvas `fillText` with names.

| Site | Status |
|---|---|
| rank list `.name` (crew, chat, twitch, streamer, stammgaeste) | fixed: `.fit.one`, nowrap measure, shrink |
| title kicker "Hey name" | fixed: `.fit` |
| crew-top, channel, chronotype, hero, rank posters | fixed: `.fit`, wrap only at spaces |
| journey rank `<b>` | fixed: `.fit` |
| summary face name, both summary lists | fixed: `.fit.one`; avatar `flex: none` so the measured width is real |
| summary bigtext | fixed: `.fit` |
| share canvas user name and list items | fixed: `drawFit` shrink then ellipsis |
| avatar initials (line 95) | exempt: two letters |
| theme title (line 139) | exempt: fixed text |
| twitch sub sentence `#channel` (line 248) | exempt: body text in prose, breaks only in a single 30+ char word |
| herocover `data-word` (line 373) | exempt: decorative, nowrap, clipped |

## Floor

Scale floor is `max(3cqw, min(0.55 * size, 4.5cqw))`; only after the floor does the text break anywhere.

## Browser proof (T3 preview, 390x844 and 1280x800)

Injected 14 to 21 char names into every `.fit` of scenes 5, 6, 12, 17, 21: overflow 0 px everywhere, single words stay on one line, two-word ranks wrap at the space, underscore names break at `_`.
