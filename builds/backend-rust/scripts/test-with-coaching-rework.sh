#!/usr/bin/env bash
set -euo pipefail

export PATH="$HOME/.local/bin:$HOME/.cargo/bin:$PATH"

CRATE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BOT_WORKTREE="${COACHING_BOT_WORKTREE:-$HOME/.worktrees/coaching-umbau-bot}"
BOT_REF="${COACHING_BOT_REF:-origin/feat/coaching-umbau}"
MIRROR="${COACHING_TEST_MIRROR:-$HOME/.cache/coaching-rework-test}"
TEST_DB_RUN="${TEST_DB_RUN:-$HOME/Documents/claude-config/tools/test-db/test-db-run}"
TOOLCHAIN="${COACHING_TEST_TOOLCHAIN:-+1.97.1}"

git -C "$BOT_WORKTREE" fetch -q origin feat/coaching-umbau
sha="$(git -C "$BOT_WORKTREE" rev-parse "$BOT_REF")"
git -C "$BOT_WORKTREE" cat-file -e "$sha:rust/crates/dl-central-db/migrations/20261130120000_coaching_rework.sql"

mkdir -p "$MIRROR/Website/builds" "$MIRROR/Deadlock-Bots"
chmod 700 "$MIRROR"
if [ "$(cat "$MIRROR/bot.sha" 2>/dev/null || true)" != "$sha" ]; then
  rm -rf "$MIRROR/Deadlock-Bots/rust"
  git -C "$BOT_WORKTREE" archive "$sha" rust | tar -x -C "$MIRROR/Deadlock-Bots"
  printf '%s\n' "$sha" >"$MIRROR/bot.sha"
fi
if [ ! -d "$MIRROR/Deadlock-Bots/.git" ]; then
  git -C "$MIRROR/Deadlock-Bots" init -q
fi
rsync -a --delete --exclude target "$CRATE_DIR/" "$MIRROR/Website/builds/backend-rust/"

echo "coaching-rework-test: dl-central-db from $BOT_REF at $sha" >&2
cd "$MIRROR/Website/builds/backend-rust"
exec "$TEST_DB_RUN" deadlock_test -- cargo-slot "$TOOLCHAIN" test -p ddc-website-backend "$@"
