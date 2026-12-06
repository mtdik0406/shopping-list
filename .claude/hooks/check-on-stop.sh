#!/usr/bin/env bash
# 作業ブランチの変更が pnpm run check を通るまで、作業を終えさせない。
# Rules とその試験を変えたときは、pnpm run test:rules も通るまで終えさせない。
set -euo pipefail

input=$(cat)
root=$(git -C "$(jq -r '.cwd // "."' <<<"$input")" rev-parse --show-toplevel 2>/dev/null) || exit 0
[ -f "$root/.claude/hooks/check-on-stop.sh" ] || exit 0
cd "$root"

# 2回目の停止では止めない（失敗が直せないときに終われなくなるのを防ぐ）。
[ "$(jq -r '.stop_hook_active // false' <<<"$input")" = true ] && exit 0
[ "$(git branch --show-current)" = main ] && exit 0

state=$( (
  git rev-parse HEAD
  git status --porcelain
  git diff HEAD
  git ls-files --others --exclude-standard | git hash-object --stdin-paths
) | git hash-object --stdin)
marker="$(git rev-parse --git-dir)/claude-check-passed"
[ -f "$marker" ] && [ "$(cat "$marker")" = "$state" ] && exit 0

run() {
  local output
  if ! output=$(pnpm run "$1" 2>&1); then
    echo "pnpm run $1 が失敗した。直してから終えること。" >&2
    tail -n 60 <<<"$output" >&2
    exit 2
  fi
}

run check

# Rules の試験の結果を左右するファイル。分岐点が分からないときは、見逃さないよう試験を実行する。
rules_paths='^(firestore\.rules|firebase\.json|vitest\.rules\.config\.ts|scripts/with-emulator\.mjs|tests/security-rules/.*|tests/support/.*|src/shared/domain/.*)$'
if base=$(git merge-base HEAD origin/main 2>/dev/null || git merge-base HEAD main 2>/dev/null); then
  changed=$(
    git -c core.quotePath=false diff --no-renames --name-only "$base"
    git -c core.quotePath=false ls-files --others --exclude-standard
  )
  if grep -qE "$rules_paths" <<<"$changed"; then
    run test:rules
  fi
else
  run test:rules
fi

echo "$state" >"$marker"
