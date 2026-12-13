# shopping-list

[![CI](https://github.com/mtdik0406/shopping-list/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/mtdik0406/shopping-list/actions/workflows/ci.yml)

家族で共有する買い物リストのPWA（Vue 3 / TypeScript / Firebase）。

## 概要

2人までのグループで、購入先（スーパー・ドラッグストアなど）ごとの買い物リストを共有する。

- Googleでログインし、宛先を指定した招待で相手を加える
- 購入先ごとにリストを作り、担当（自分／相手）を付けて商品を追加し、買った商品にチェックを付ける
- よく買う商品を定番として登録し、リストへ追加する
- 買い物を終えたリストを履歴に残し、残った商品を次のリストへ引き継ぐ
- オフラインでも、保存済みのリストを見てチェックを付けられる

目的・提供価値・中核機能は [docs/product.md](docs/product.md)、MVPの範囲と期待する動作は [docs/requirements.md](docs/requirements.md) にある。実装と検証の状況は GitHub の Issue と [docs/validation.md](docs/validation.md) にある。

![2台の端末で、追加した商品と購入チェックが相手の画面にも反映される様子](docs/images/demo.gif)

## 目的

紙の買い物リストを置き換え、買い物の準備・購入チェック・次回の準備までをスマートフォンで済ませる。2人で担当を分けて買い物をし、通信のない店内でもチェックできることを重視した。

## 設計の要点

- 層と依存の向き：機能ごとに domain・application・infrastructure・components に分け、業務ルールは domain に純粋関数で置く。参照の向きは dependency-cruiser で検査する（[ADR 0008](docs/adr/0008-domain-placement-and-dependencies.md)・[0020](docs/adr/0020-application-layers-and-repositories.md)）
- 同時編集：追加・合算に操作 ID を付け、送り直しても二重に適用しない（[ADR 0014](docs/adr/0014-operation-ids-and-undo.md)）
- オフライン：購入チェックだけをオフラインで受け付け、拒否された操作は利用者に知らせるまで保持する（[ADR 0016](docs/adr/0016-offline-operation-record.md)）
- 権限：Security Rules で判定し、Emulator 上の試験で確かめる。Rules で拒否しない書き込みは残るリスクとして記録した（[ADR 0017](docs/adr/0017-rules-residual-risks.md)）

全体の構成は [docs/architecture.md](docs/architecture.md)、設計の判断は [docs/adr/](docs/adr/) にある。

## 開発プロセス

- 要件（FR・NFR・AC）を決めてから実装し、不確かな点は PoC で確かめてから決める（[docs/requirements.md](docs/requirements.md)・[docs/acceptance.md](docs/acceptance.md)・[docs/validation.md](docs/validation.md)）
- 1つの Issue を1つの PR にし、CI（静的な検査・単体の試験・Security Rules の試験・E2E）が通ったものを merge する
- 設計の判断は ADR に残す
- AI エージェント（Claude Code・Codex）で開発する。承認が要る操作は利用者が判断し、完了の条件は hook で検査する（[AGENTS.md](AGENTS.md)・[docs/development.md](docs/development.md)「承認ゲート」）

## 必要なもの

- Node.js（版は `.nvmrc`）
- pnpm（版は `package.json` の `packageManager`）
- Java（Firebase Emulator が使う。版は `.github/workflows/ci.yml` の setup-java）
- Playwright のブラウザ（E2E を実行するときだけ。対象は `playwright.config.ts` の projects）

## はじめかた

```sh
pnpm install --frozen-lockfile  # 依存関係のインストール（pnpm-lock.yaml どおり）
pnpm run dev:emulator           # Emulator につないだ開発サーバー（データは終了で消える）
```

表示された URL を開き、ログインでは用意済みのアカウントを選ぶ（グループを作成できるのはこのアカウントだけ。[docs/operations.md](docs/operations.md)「グループを作成できる利用者」）。

## テスト

```sh
pnpm run check                                # 静的な検査・単体の試験・ビルドをまとめて実行
pnpm run test:rules                           # Security Rules の試験（Emulator）
pnpm exec playwright install chromium webkit  # E2E のブラウザ（初回だけ）
pnpm run test:e2e                             # E2E（Emulator）
pnpm run storybook                            # 部品の見た目を確かめる
```

ほかのコマンドは `package.json` の `scripts` にある。テストの分け方は [docs/development.md](docs/development.md)「テスト戦略」。

## ディレクトリ構成

```text
src/             アプリのコード
tests/           単体・Security Rules・E2E の試験
docs/            文書
scripts/         Emulator の起動などの補助
public/          そのまま配信するファイル（アイコンなど）
assets/          アイコンの元の画像
.storybook/      Storybook の設定
.github/         GitHub Actions（CI・デプロイ）と Dependabot の設定
.claude/         Claude Code の hook と権限の設定
firestore.rules  Security Rules
firebase.json    Firebase（Hosting・Emulator）の設定
```

`src/` の中の構成と依存の向きは [docs/development.md](docs/development.md)「リポジトリ推奨構成」。

## 文書

[docs/README.md](docs/README.md) に、文書の一覧と、どの事実をどこに書くかをまとめている。

## ライセンス

[MIT License](LICENSE)
