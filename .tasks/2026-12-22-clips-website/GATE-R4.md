# Gate round 4: sweep record

Verdict: BLOCK, `tool 1`. The visual check did not start ("Vorschau-Port binden: Address already in use").
Both round 3 findings confirmed fixed. One low finding: double button spacing.

## Tool block: preview port

Cause: the port came from the ephemeral range, was bound only after a build, and port + 1 was never checked.
Fixed in claude-config `c60a8d6`: `freier-port.mjs` picks a free pair from 20000 to 31999 and the start is
retried up to three times on "address in use". All three callers use it.

## Low: page gutter reserved twice

Pattern: `padding-left` and `max-width: 1520px` in every css file below `dl-landing` and `dl-brand/world.css`,
kept when the rule exists only because of the menu button.

| Member | State |
|---|---|
| `dl-landing/wohin/post.css` (64px up to 1520px) | fixed, removed |
| `dl-landing/blog/twitch-szene-2026/post.css` (20px up to 1520px) | fixed, removed |
| `.container` in `dl-landing/src/site.css` | exempt, this is the shared reserve |
| `.world-*` in `dl-brand/world.css` | exempt, this is the shared reserve |

Proof: both pages measured at 390, 641, 768, 1280, 1500, 1530 and 1700px. No horizontal overflow, text starts
at 24px on phones, 76px from 641px and 150px at 1700px. The button spans 8 to 58px and touches no text.
