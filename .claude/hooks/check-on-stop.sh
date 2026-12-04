#!/usr/bin/env bash
# 作業ブランチの変更が pnpm run check を通るまで、作業を終えさせない。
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

if output=$(pnpm run check 2>&1); then
  echo "$state" >"$marker"
  exit 0
fi

echo "pnpm run check が失敗した。直してから終えること。" >&2
tail -n 60 <<<"$output" >&2
exit 2
