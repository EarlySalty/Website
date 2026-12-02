Role: worker_gross (claude-opus-5-5, medium). Orchestrator: thread mcp:launch:d7073e62793bf469b110a0fdb9b9a457b22e367382b1129bad853194d971cdc4 (Coaching-Umbau B Website).
Repo EarlySalty/Website. Your worktree: /home/nathanael/.worktrees/Website-coach-hilfe-layout, branch feat/coach-hilfe-layout, base origin/main 658f9ea. Work only there. Follow ~/.claude/CLAUDE.md, ABLAUF.md, skills ui-ux-design, rolle-sicht-pruefer, rolle-merge-schleuse.

Goal (user): the live page https://deutsche-deadlock-community.de/coaching/coach/hilfe should look nicer, and its layout should fit proportionally (percentage based) to the viewport. User screenshot of the live page at about 2000 px width: /home/nathanael/.t3/userdata/attachments/mcp-launch-d7073e62793bf469b110a0fdb9b9a457b22e367382b1129bad853194d971cdc4-655592e2-ab3e-4f88-bec5-f2dfa6301400.png (look at it first).

Observed:
- The content column is a fixed narrow block with a large empty area to the right; the cards do not use the available width.
- The H1 "Coach-Hilfe" slides under the sticky header when scrolling.
- The sections are long bullet walls with little visual hierarchy.

Scope:
- dl-coaching only: the CoachHilfePage page, dl-coaching/src/content/coachHilfe.ts (keep the meaning of every text), and the shared layout CSS only if the fit problem lives there. If you touch the shared Layout, check every other coaching page for regressions.
- Widths scale with the viewport (percentages or clamp/min) and stay readable at 390, 1280 and 2000 px. On wide screens the cards use the space well, for example a responsive two-column card grid with a sensible line length.
- No new texts unless needed. UI text in natural German with real umlauts, no em dashes.

Proof:
- Moli only (/home/nathanael/.local/bin/moli). Read claude-config/wissen/agent-browser.md first. Never Brave.
- Before and after screenshots at 390, 1280 and 2000 px; actually look at them. For a logged-in view use the rig in .tasks/2026-11-30-coaching-umbau/rig (session.sh coach or owner).
- npm run build and lint pass.

Completion:
1. gate-review --repo /home/nathanael/.worktrees/Website-coach-hilfe-layout --base origin/main until ALLOW.
2. Merge to main per rolle-merge-schleuse.
3. In the production checkout /home/naniadm/Documents/Website, fast-forward to origin/main, then run npm run build in dl-coaching.
4. Live check with Moli. Report the SHA and screenshot paths to the orchestrator thread.
5. Remove the worktree and branch after is-ancestor exit 0, then settle yourself with python3 ~/Documents/tools/t3-thread.py settle --selbst as the very last step.
