# 0019. 公式のエージェントスキルを入れる

- 状態：承認
- 日付：2026-12-06
- 関連：`development.md`「承認ゲート」、ADR 0006

## 背景

ADR 0006 は、MCP サーバー・プラグインを今は何も入れず、firebase-security-rules-auditor は読み物として参照するだけ（インストールしない）とした。画面の確認には、Issue #11 の共通部品で Playwright MCP を入れるとした。

画面の確認・E2E の作成と、Security Rules の点検を効率よく行うため、公式の配布元のエージェントスキルを使いたい。スキルは手順書とコマンドの例で、エージェントの設定に MCP サーバーを加えない。ADR 0006 の対象（MCP サーバー・プラグイン）には当たらない。

## 選択肢

1. ADR 0006 のとおり、スキルを入れず、Playwright MCP を入れる。
2. 公式のスキルを `.claude/skills/` に置き、MCP サーバーは入れない。

## 決定

選択肢2。

- Playwright CLI のスキル（devDependency の `@playwright/test` が依存する `playwright-core` に同梱）を `.claude/skills/playwright-cli/` に置く。画面の確認は Playwright MCP ではなく、このスキルで行う。
- `firebase/agent-skills` の firebase-security-rules-auditor を `.claude/skills/firebase-security-rules-auditor/` に置く。
- `firebase/agent-skills` のうち、デプロイやプロジェクトの作成を実行させるもの、`architecture.md` 第7章と競合する Rules の書き方を求めるものは入れない。
- MCP サーバーは入れない。
- ADR 0006 の決定のうち、firebase-security-rules-auditor をインストールしないとした部分と、Playwright MCP を入れるとした部分を、これで変更する。ADR 0006 のほかの決定は変わらない。「今は何も入れない」は MCP サーバー・プラグインについての決定なので、スキルを入れても変わらない。

## 根拠（PoCの結果・公式資料）

- 入れるスキルは、Firebase のデプロイ・プロジェクトの作成を実行させない。PR の merge と Firebase へのデプロイは、`.claude/settings.json` の `permissions.deny` で引き続き拒否する。
- Playwright CLI のスキルは `playwright-core` に同梱されるので、版が `@playwright/test` の版にそろう。

## 影響

- `playwright-cli` の frontmatter の `allowed-tools` により、スキルの使用中は `playwright-cli`・`npx playwright` のコマンドを確認なしで実行できる。このリポジトリでは `pnpm exec playwright cli` で使う。
- Playwright CLI は、ブラウザを動かすデーモンを起動する。スキルには、利用者のブラウザへの接続（`attach`）、任意のコードの実行（`eval`・`run-code`）、スクリーンショットと動画を PR に添付する手順（外部への送信）がある。
- スキルは、手元の版が見つからないとき `npm install -g @playwright/cli@latest` を実行させる。版を固定しないグローバルなインストールなので、このリポジトリでは使わず、`pnpm exec playwright cli` を使う。
- Playwright を更新したら、`pnpm exec playwright cli install --skills` を実行し直し、`prettier --write` で整形する。
- 導入は Issue #68（PR #69）で行い、この ADR は後から記録した。

## 見直し条件

- スキルで足りず、Playwright MCP が必要になったとき（新しい ADR で決め、ADR 0006 の Playwright MCP の条件を参考にする）。Chrome DevTools MCP は ADR 0006 のとおり。
- 配布元のスキルが、承認ゲートと食い違う手順を含むようになったとき。
