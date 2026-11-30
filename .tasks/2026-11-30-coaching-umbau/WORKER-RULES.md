# Worker rules (area B)

- First command in every shell: `export PATH=$HOME/.local/bin:$HOME/.cargo/bin:$PATH`. Absolute paths or `cd` into your
  worktree in every command. Never touch `/home/nathanael/repos/Website` (dirty foreign checkout).
- Code search: `graphify query "<question>" --graph ~/.graphify/global-graph.json` first (the worktree has no local graph,
  a hook blocks grep before a graph query), then grep for targeted reading.
- Cargo only through `cargo-slot` (for example `cargo-slot cargo test --manifest-path builds/backend-rust/Cargo.toml ...`).
  No release builds. Follow `/home/nathanael/Documents/claude-config/machines/v50671/RUST-BUILDS.md`.
- No code comments. No `.unwrap()`/`.expect()` in production paths. Small functions. No new dependencies unless unavoidable.
- User-facing text in natural German with real umlauts and ß, no em dashes, no dashes as sentence breaks, no AI filler.
- Secrets only via `/home/nathanael/Documents/Infisical/export_claude_secret.py --secret NAME` with `eval`, then `unset`;
  never print them. Live DB access only read-only and only aggregates. Tests use a throwaway DB, never the live DB.
- Never link or redirect to `admin.deutsche-deadlock-community.de`.
- Stage only your own files by explicit path (other agents commit in the same worktree). Never `git add -A`, never
  `git stash`, never reset or checkout files you do not own. Commit verified states with English messages ending in
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Push with a plain `git push` as its own command. No merge to
  main, no deploy, no force push.
- Bug fixes: one commit per bug with a block `Ursache:` holding four layers, each with evidence (command, `file:line`):
  1 mechanism, 2 why possible, 3 why unnoticed, 4 siblings found via graphify and grep. Add a regression test that guards it.
- Before reporting: run the matching build, formatter, linter and existing tests for what you touched.
- Do not start subagents. Final report at most 15 lines: commits (SHA), what works, how proven, open points.
