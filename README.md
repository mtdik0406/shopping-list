# shopping-list

[![CI](https://github.com/mtdik0406/shopping-list/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/mtdik0406/shopping-list/actions/workflows/ci.yml)

家族で共有する買い物リストのPWA（Vue 3 / TypeScript / Firebase）。目的と提供価値は [docs/product.md](docs/product.md)、MVPの範囲と期待する動作は [docs/requirements.md](docs/requirements.md) にある。実装と検証の状況は GitHub の Issue と [docs/validation.md](docs/validation.md) にある。

## 文書

[docs/README.md](docs/README.md) に、文書の一覧と、どの事実をどこに書くかをまとめている。

## 開発

Node.js（版は `.nvmrc`）と pnpm（版は `package.json` の `packageManager`）を使う。

```sh
pnpm install --frozen-lockfile  # 依存関係のインストール（pnpm-lock.yaml どおり）
pnpm run dev:emulator           # Emulator につないだ開発サーバー（データは終了で消える）
pnpm run check                  # 検査をまとめて実行
```

ほかのコマンドは `package.json` の `scripts` にある。
