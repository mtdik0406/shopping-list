#!/usr/bin/env bash
# 利用者の承認が要る操作（development.md「承認ゲート」「Pull Request運用」）を、エージェントに実行させない。
set -euo pipefail

input=$(cat)
command=$(jq -r '.tool_input.command // ""' <<<"$input")
# worktree で作業しているときは、CLAUDE_PROJECT_DIR ではなく cwd や cd・-C の先がその worktree を指す。
dir=$(jq -r '.cwd // "."' <<<"$input")

deny() {
  echo "承認が要る操作のため拒否した：$1。利用者に確認を求めること。" >&2
  exit 2
}

resolve() {
  if [[ $2 == /* ]]; then echo "$2"; else echo "$1/$2"; fi
}

# 引用符の中（コミットメッセージや PR 本文）を除き、&&・||・;・|・改行でコマンドに分ける。
segments=$(perl -0pe 's/\x27[^\x27]*\x27/\x27\x27/g; s/"(?:[^"\\]|\\.)*"/""/gs; s/&&|\|\||;|\|/\n/g' <<<"$command")

while IFS= read -r segment; do
  segment=$(perl -pe 's/^[\s({]+//; s/^(?:[A-Za-z_]\w*=\S*\s+)*//' <<<"$segment")

  if [[ $segment =~ ^cd[[:space:]]+([^[:space:]]+) ]]; then
    dir=$(resolve "$dir" "${BASH_REMATCH[1]}")
    continue
  fi

  if [[ $segment =~ ^gh[[:space:]]+pr[[:space:]]+merge([[:space:]]|$) ]]; then
    deny 'PR の merge'
  fi
  if [[ $segment =~ ^gh[[:space:]]+api[[:space:]] && $segment =~ /merges?([[:space:]/?]|$) ]]; then
    deny 'API による merge'
  fi
  if [[ $segment =~ ^((pnpm|npx|pnpm[[:space:]]+exec|pnpm[[:space:]]+dlx)[[:space:]]+)?firebase[[:space:]].*deploy ]]; then
    deny 'Firebase へのデプロイ'
  fi

  if [[ $segment =~ ^git(([[:space:]]+-C[[:space:]]+([^[:space:]]+))|([[:space:]]+-[^[:space:]]+))*[[:space:]]+(commit|push)([[:space:]]|$) ]]; then
    subcommand=${BASH_REMATCH[5]}
    git_dir=$dir
    [ -n "${BASH_REMATCH[3]}" ] && git_dir=$(resolve "$dir" "${BASH_REMATCH[3]}")

    if [[ $segment =~ [[:space:]]--no-verify([[:space:]]|$) ]]; then
      deny '検査を飛ばす --no-verify'
    fi
    if [ "$(git -C "$git_dir" branch --show-current 2>/dev/null || true)" = main ]; then
      deny "main での git $subcommand"
    fi
    if [ "$subcommand" = push ]; then
      if [[ $segment =~ [[:space:]:+/]main([[:space:]]|$) ]]; then
        deny 'main への push'
      fi
      if [[ $segment =~ [[:space:]]--(all|mirror)([[:space:]]|$) ]]; then
        deny 'すべてのブランチの push'
      fi
    fi
  fi
done <<<"$segments"

exit 0
