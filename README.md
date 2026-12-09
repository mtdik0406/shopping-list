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

## 開発の進め方

進め方・承認ゲート・PRの運用は [docs/development.md](docs/development.md)、AIエージェントへの指示は [AGENTS.md](AGENTS.md) にある。

## ライセンス

[MIT License](LICENSE)
