# Gate round 1: BLOCK, 3 findings

| # | Cause | Class | Search over the branch diff | Members |
|---|---|---|---|---|
| 1 | tool | removed UI files without a page in the check catalogue | removed `.html`, `.css`, `.mjs` under `dl-landing` and `dl-brand` | 10, all fixed: the claude-config catalogue maps them to `/community-clips/`, the page that replaced them |
| 2 | tool | live walk builds the studio from an outdated checkout | `CCS_DLBOT_REPO` default in the `website-mitglieder` recipe | 1, fixed for this run: the variable points to a current Deadlock-Bots checkout. The missing Vite binary was a consequence: the failed build skipped the directory change |
| 3 | spec | link to a route owned by another repository, without a contract here | every new `href` in the diff | 1 (`/community-clips/`), fixed: route contract in `docs/internal/deployment.md`, preview proxy in `dl-landing/vite.config.js` |

Checked against the live site on 2026-12-22: `/community-clips/` 200; `/clips` and the seven old paths 308 to the new pages.
Follow-up outside: the main checkout `/home/nathanael/repos/Deadlock-Bots` is 674 commits behind `origin/main`.
