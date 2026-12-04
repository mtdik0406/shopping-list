#!/usr/bin/env bash
# 編集したファイルを整形し、ESLint の指摘をエージェントに返す。
set -euo pipefail

file=$(jq -r '.tool_input.file_path // ""')
[ -n "$file" ] && [ -f "$file" ] || exit 0

root=$(git -C "$(dirname "$file")" rev-parse --show-toplevel 2>/dev/null) || exit 0
# このリポジトリ（とその worktree）の外のファイルには触れない。
[ -f "$root/.claude/hooks/format-edited.sh" ] || exit 0
cd "$root"
case "$file" in
  "$PWD"/node_modules/* | "$PWD"/dist/*) exit 0 ;;
  "$PWD"/*) ;;
  *) exit 0 ;;
esac

pnpm exec prettier --write --ignore-unknown --log-level warn "$file" >&2 || exit 2

case "$file" in
  *.ts | *.vue | *.js)
    pnpm exec eslint --no-warn-ignored "$file" >&2 || exit 2
    ;;
esac
