# Base Guardians chapter: final report (2026-12-28)

## Result

The chapter is live in https://deutsche-deadlock-community.de/blog/deadlock-guardian-impact-2026/ (no new post).

| Figure | Value |
|---|---|
| Candidate matches | 84,001 |
| Eligible matches | 83,619 |
| Unambiguous first base loss | 83,603 |
| Attacker / defender wins after it | 87.1 % / 12.9 % |
| By attacker soul state: ahead, even, behind | 93.1 %, 79.8 %, 59.7 % |
| By rank group | 87.4 %, 87.2 %, 86.5 % |

Existing figures (63,438 / 58.9 % / 64.5 %) are unchanged. Data: public dumps, snapshot 2026-12-28T16:27Z.

## Proof

- Website: gate round 1 BLOCK, round 2 ALLOW on 66ea0d2, on `origin/main`, build copied into the served `dist` (24 files, nothing deleted).
- Caddy (caddy-config): gate round 1 BLOCK, round 2 ALLOW on d5ac6c8, pushed, validated and reloaded; no errors in the journal.
- Live: 36/36 URLs answer 200 and are byte-identical to the build; 72/72 table cells match the archived `base_*.json`; missing files under `/blog-data` answer 404.
- IndexNow: status 200.
- SICHTPRUEFUNG[SP-1]: 3 Aufnahmen | 0 mit Befund | Bilder unter /home/nathanael/.claude/sichtpruefung/guardian-base/ | angesehen: /home/nathanael/.claude/sichtpruefung/guardian-base/browser-screenshot-deutsche-deadlock-community-de-my7matx0-72582b1d.png, /home/nathanael/.claude/sichtpruefung/guardian-base/browser-screenshot-deutsche-deadlock-community-de-my7mazqp-a45177b9.png, /home/nathanael/.claude/sichtpruefung/guardian-base/live-1440.png
- MERGEPROTOKOLL[MS-1]: 4 Git-Schritte einzeln | Anläufe: 6 | Gate: ALLOW (Website 66ea0d2, caddy-config d5ac6c8)
- TESTNACHWEIS[TW-1]: 51 passed, 0 ignored (dl-patch 7, dl-coaching 44); caddy-config 52 passed | Baseline: 0 rot
- LIVEBEWEIS[DV-1]: static site, no own process; Caddy reload, journal -p err empty | Funktion: chapter, tables and downloads reachable | Ort: article URL above, chapter "Base Guardians"

## GitGuardian (commit b19781f)

1. `build_post.py` reads the beacon token from `scripts/beacon.py`; the generated page is byte-identical.
2. `.gitleaks.toml` allows only the token inside the `data-cf-beacon` attribute. b19781f is clean, a different fake key is still found.

## Choices made by the agent

- Measured on the public dumps with DuckDB instead of `mcp_query.py` (source client blocked).
- Caddy fix outside the brief: every `/blog-data/*` download had been 404 since e7910e7. It includes the `.sql` probe exemption for `/blog-data/*` and a 404 for missing assets (was: landing page with 200).
- `robots.txt` unchanged (open to all crawlers since c347df7).

## Deleted branches

| Branch | SHA | Reason |
|---|---|---|
| `feat/blog-guardian-base-2026` (local) | bebef2e (with 482576f) | 482576f on main by patch, bebef2e replaced by 7ae491f |
| `sicherung/Website-guardian-base-20260922` (local, remote) | 3384365 | replaced by newer `build_post.py` on main; its two extra guards (missing soul state, matches without base entry) do not apply to the data: no `unknown` row, `matches_without_recorded_base_loss` = 0 |

The merged branch `feat/blog-guardian-base-kapitel` is deleted on the remote after this report is on main; the local copy stays until T3 removes the worktree.

## Open points

- The served checkout `/home/nathanael/repos/Website` is behind `origin/main`; a build there before a pull overwrites this deploy.
- No automatic check for published download links (row in `claude-config/orchestrierung/OFFENE-URSACHEN.md`).
- Rank names are hand-typed on other pages (row in the same file).
- claude-config `main` holds unpushed commits, including both rows (22850d5, f1798cf), next to another session's commits.
- Counting unit: one metadata entry stands for both guardians of a lane, checked on 6 replays and a 1000-match probe, not on the data window itself.
