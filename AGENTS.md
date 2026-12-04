# AGENTS.md

このリポジトリで作業する AI エージェント（Claude Code・Codex）への指示。
決定の正本は `docs/` にあり、ここには作業の進め方と、正本への参照だけを書く。

## 最初に読むもの

- `docs/README.md`：文書の一覧と、どの事実をどこに書くか
- `docs/development.md`：リポジトリの構成と依存の向き、承認ゲート、PR の運用、テスト戦略、文書の書き方
- 作業する Issue と、そこから参照される要件（FR・NFR・AC）

## 利用者に判断を求めること

次は実行も確定もせず、選択肢と推奨を示して利用者に判断を求める。それ以外は自律的に進める。

- `docs/development.md`「承認ゲート」に挙げた操作と変更
- PR の merge、main への push・commit
- Firestore に保存するデータの形（フィールド名・型・ドキュメントの階層）の確定と変更
- Security Rules で許可する範囲の確定と変更
- 依存の追加（`package.json`）
- ADR の追加と変更、要件・受け入れ条件・UI 設計の解釈が分かれる点
- `AGENTS.md`・`.claude/` の hook と設定の変更

PR の merge、main への push・commit、Firebase へのデプロイ、`--no-verify` は hook（`.claude/hooks/guard-bash.sh`）でも拒否する。hook は引用符の外にあるコマンドを見るので、PR の本文はヒアドキュメントではなく `--body-file` で渡す。

## 層と境界

- 置き場所と参照の向きは `docs/development.md`「リポジトリ推奨構成」と ADR 0008 に従う。`domain` と `shared` の向きは ESLint（`eslint.boundaries.js`）が検査する。
- 「最初のユースケースを作るときに決める」とした点に当たったら、黙って決めずに、案を ADR の草案として PR に含め、利用者に判断を求める。
- 業務ルールは `domain` に純粋関数で書き、`components`・`application` に判定を書かない。

## 作業の進め方

- 1つの Issue を、1つのブランチと1つの PR にする。PR には `Closes #n` を書く。
- 複数の Issue を並行して進めるときは、Issue ごとに git worktree を作り、その中で `pnpm install --frozen-lockfile` を実行してから作業する。ほかの worktree のファイルは変更しない。
- 振る舞いを変えたら、テスト戦略（`docs/development.md`）に沿ってテストを加える。
- 完了の条件は `pnpm run check` が成功すること。Stop hook（`.claude/hooks/check-on-stop.sh`）が作業ブランチで実行し、失敗していれば作業を続けさせる。
- 検査が失敗したときに、検査を弱める・外す・skip して通さない。検査を変えるべきだと考えたら、利用者に相談する。
- PR 本文・コミット・文書に、利用者の実名・続柄・メールアドレス・秘密情報を書かない（`docs/development.md`「デプロイ・運用」）。
