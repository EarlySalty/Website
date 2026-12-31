#!/usr/bin/env bash
# Lokale Code-Qualität und Security-Prüfung
# Voraussetzung: npm ci in builds/frontend

set -euo pipefail

cd "$(dirname "$0")/.."

fail=0

run_check() {
  local name="$1"
  shift
  echo
  echo "=== $name ==="
  if "$@"; then
    echo "✅ $name: OK"
  else
    echo "❌ $name: FEHLGESCHLAGEN"
    fail=1
  fi
}

run_check "Frontend TypeScript" \
  bash -c "cd builds/frontend && npx tsc --noEmit"

run_check "Seitenverträge" python3 scripts/contract-tests.py

worktree_commit() {
  local index tree status
  index="$(mktemp)" || return 1
  cp "$(git rev-parse --git-path index)" "$index" &&
    GIT_INDEX_FILE="$index" git add --all &&
    tree="$(GIT_INDEX_FILE="$index" git write-tree)" &&
    git commit-tree "$tree" -p HEAD -m check-local
  status=$?
  rm -f "$index"
  return "$status"
}

backend_tests() {
  local head
  head="$(worktree_commit)" || return 1
  python3 "$HOME/Documents/.claude/gate/gate_hook.py" --repo-tests --repo . --head "$head"
}

run_check "Backend-Tests (wie im Merge-Gate)" backend_tests

echo
if [ "$fail" -eq 0 ]; then
  echo "✅ Alle lokalen Checks bestanden."
else
  echo "❌ Einige Checks sind fehlgeschlagen."
  exit 1
fi
