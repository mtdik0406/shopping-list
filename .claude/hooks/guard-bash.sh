#!/usr/bin/env bash
# 利用者の承認が要る操作（development.md「承認ゲート」「Pull Request運用」）を、エージェントに実行させない。
set -euo pipefail

input=$(cat)
command=$(jq -r '.tool_input.command // ""' <<<"$input")
# worktree で作業しているときは CLAUDE_PROJECT_DIR ではなく cwd がその worktree を指す。
cwd=$(jq -r '.cwd // "."' <<<"$input")
branch=$(git -C "$cwd" branch --show-current 2>/dev/null || true)

deny() {
  echo "承認が要る操作のため拒否した：$1。利用者に確認を求めること。" >&2
  exit 2
}

if grep -Eq '\bgh[[:space:]]+pr[[:space:]]+merge\b' <<<"$command"; then
  deny 'PR の merge'
fi
if grep -Eq '\bgh[[:space:]]+api\b.*/merges?\b' <<<"$command"; then
  deny 'API による merge'
fi
if grep -Eq '\bfirebase\b.*\bdeploy\b' <<<"$command"; then
  deny 'Firebase へのデプロイ'
fi
if grep -Eq '\bgit\b.*\bpush\b' <<<"$command"; then
  if grep -Eq '(^|[[:space:]:+])main([[:space:]]|$)' <<<"$command"; then
    deny 'main への push'
  fi
  if [ "$branch" = main ]; then
    deny 'main からの push'
  fi
fi
if grep -Eq '\bgit\b.*\bcommit\b' <<<"$command" \
  && [ "$branch" = main ]; then
  deny 'main への直接の commit'
fi
if grep -Eq '\bgit\b.*[[:space:]]--no-verify([[:space:]]|$)' <<<"$command" \
  && grep -Eq '\bgit\b.*\b(commit|push)\b' <<<"$command"; then
  deny '検査を飛ばす --no-verify'
fi

exit 0
