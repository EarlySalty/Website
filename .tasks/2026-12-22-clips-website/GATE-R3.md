# Gate round 3: sweep record

Verdict: BLOCK, two medium findings, both older than this branch. Round 2 finding confirmed fixed.

| Finding | Cause | Class |
|---|---|---|
| Header button leaves the phone viewport | critic-miss | a page stylesheet rule loses against a more specific shared rule |
| Menu button covers text | critic-miss | a fixed control without reserved space in the page layout |

The critic also judged `dl-landing/index.html`, which is not live (`/index.html` answers 404). The live start
page is `deco-elevator-new/index.html`. The visual check now serves that file at `/`, as Caddy does, and adds
`/helden/` for the pages with the `.site-header` layout.

## Class 1: shared header rule against page rule

Pattern: `brand-wordmark-img` in all css files.

| Member | State |
|---|---|
| `dl-landing/src/site.css` phone rule | fixed, selector now `.site-header .brand .brand-wordmark-img` |
| `dl-brand/world.css` header | exempt, own `.world-header` scope with its own phone size |
| `dl-brand/world.css` `.world-nav a` | fixed, it removed the side padding of the header button |
| `dl-activity`, `dl-coaching`, `dl-patch`, `dl-tierlist`, `deco-elevator-new/styles.css` | exempt, other packages, not touched by this branch |

## Class 2: fixed menu button without reserved space

Pattern: every horizontal gutter in the two stylesheets of pages that load `/brand/nav.js`.

| Member | State |
|---|---|
| `.container` in `site.css` | fixed, 76px on each side from 641px |
| `.world-wrap`, `.world-header`, `.world-footer`, `.world-portraits` in `world.css` | fixed, 76px |
| Button on phones in `site.css` | fixed, bottom right like `world.css` |
| Info bubble in `blog/deadlock-objectives-2026/post.css` | fixed, it widened the page by 111px on phones |
| `dl-activity`, `dl-tierlist`, `dl-devfeed`, `dl-patch/public/hero/*` | exempt, own stylesheets outside this branch, follow-up |

Proof: `/`, `/beitreten/`, `/mitspieler/`, `/helden/`, `/blog/` at 390, 620, 641, 768, 1280 and 1440px in the
browser. No horizontal overflow and no content under the side button. The script tests show no new failures
compared with a fresh copy of `origin/main`.
