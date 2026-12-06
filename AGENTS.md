# AGENTS.md

このリポジトリで作業する AI エージェント（Claude Code・Codex）への指示。
決定の正本は `docs/` にあり、ここには作業の進め方と、正本への参照だけを書く。

## 最初に読むもの

- `docs/README.md`：文書の一覧と、どの事実をどこに書くか
- `docs/development.md`：リポジトリの構成と依存の向き、承認ゲート、PR の運用、テスト戦略、文書の書き方
- 作業する Issue と、そこから参照される要件（FR・NFR・AC）

## 利用者に判断を求めること

何を止めて聞き、何を PR に明記して進め、何を自律的に進めるかは、`docs/development.md`「承認ゲート」に従う。レビューの分担は同じ文書の「Pull Request運用」に従う。

PR の merge と Firebase へのデプロイ（どちらも承認ゲートの区分1。merge の例外は `docs/development.md`「承認ゲート」に書く）は、`.claude/settings.json` の `permissions.deny` でも拒否し、main への push は GitHub のブランチ保護で拒否する。どちらも想定外の呼び出し方までは防がないので、迂回しない。

## 層と境界

- 置き場所と参照の向きは `docs/development.md`「リポジトリ推奨構成」と ADR 0008・0020 に従う。層の参照の向きは dependency-cruiser（`.dependency-cruiser.mjs`）が検査する。`src/app` からの参照は検査しないので、レビューで確かめる。
- 業務ルールは `domain` に純粋関数で書き、`components`・`application`・`src/app` に判定を書かない。

## 作業の進め方

- 1つの Issue を、1つのブランチと1つの PR にする。PR には `Closes #n` を書く。
- 複数の Issue を並行して進めるときは、Issue ごとに git worktree を作り、その中で `pnpm install --frozen-lockfile` を実行してから作業する。ほかの worktree のファイルは変更しない。
- 振る舞いを変えたら、テスト戦略（`docs/development.md`）に沿ってテストを加える。
- 完了の条件は `pnpm run check` が成功すること。Rules の試験の結果を左右するファイル（`firestore.rules`・`tests/security-rules/`・試験が使う `src/shared/domain/` など。対象は hook に書く）を変えたときは、`pnpm run test:rules` の成功も条件に含める。Stop hook（`.claude/hooks/check-on-stop.sh`）が作業ブランチで実行し、失敗していれば作業を続けさせる。
- 検査が失敗したときに、検査を弱める・外す・skip して通さない。検査を変えるべきだと考えたら、利用者に相談する。
- PR 本文・コミット・文書に、利用者の実名・続柄・メールアドレス・秘密情報を書かない（`docs/development.md`「デプロイ・運用」）。
