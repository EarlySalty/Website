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

# Twin sweep before gate round 3

## Class: `.fit` elements inserted after the scene starts
Pattern: `grep -n "innerHTML\|appendChild\|insertAdjacentHTML" dl-wrapped/wrapped.js` inside scene `enter`.
Members: crew `[data-caption]` cue at 2900 (no `.fit`) and 3900 (top-buddy poster). Fixed for all present and future members: a MutationObserver on the scene root runs `fitText` on every subtree that gets new children.

## Class: inline values that `fitText` resets
Props touched: fontSize, overflowWrap, whiteSpace. Each now restores its first inline value from `data-fit*` instead of clearing it. Proof: channel poster "Lobby 1" stays 13cqw (50.7 px at 390) after a resize refit.

## Class: second `class=`/`style=` after `${r(...)}` (browser keeps only the first)
Pattern: `grep -nE '\$\{r\([^}]*\)\}[^>]*(style|class)=' dl-wrapped/wrapped.js`. 13 members (title kicker, clock, 11 style merges); `r()` takes a third `style` argument, the pattern now returns 0 hits. Proof: rhythm lead `margin-top` was 0 px live, is 7cqw now; channel lead 6cqw = 23.4 px.
