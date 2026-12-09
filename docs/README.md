# 文書の地図

## 文書

| 文書                               | 書くこと                                                                     |
| ---------------------------------- | ---------------------------------------------------------------------------- |
| [product.md](product.md)           | 目的、対象ユーザー、提供価値、成功基準                                       |
| [requirements.md](requirements.md) | 期待する動作、値と範囲、用語、RISK の定義（FR・NFR・RISK）                   |
| [acceptance.md](acceptance.md)     | 確かめ方（AC・AC-N・T-INV）                                                  |
| [architecture.md](architecture.md) | 実現方法（構成、データモデル、同期、権限、削除）                             |
| [ui.md](ui.md)                     | 画面、文言、見た目と操作（S-xx）                                             |
| [validation.md](validation.md)     | RISK と PoC の対応、検証の手順と結果（PoC・Pnn-nn）                          |
| [development.md](development.md)   | 開発の進め方、リポジトリの構成と依存の向き、承認ゲート、テスト、文書の書き方 |
| [operations.md](operations.md)     | 運用の手順（環境、公開の前の確認、利用者の登録、利用量の確認）               |
| [adr/](adr/README.md)              | 決定の理由                                                                   |

`ui-prototype/Main.dc.html` は、操作できるプロトタイプのソースである。挙動・文言の参照用で、正本ではない。単体のブラウザでは表示できない。文書と食い違うときの扱いは [ui.md](ui.md) の冒頭に書く。

## 文書の関係

```text
product（目的・価値・成功基準）
  └ requirements（MVPの範囲・期待動作）
      └ acceptance（確かめ方）
          ├ architecture（実現方法）
          ├ ui ＋ tokens.css（画面）
          └ validation（RISK と PoC の検証）
development（進め方）・operations（運用の手順）：上の関係の外
```

- 各文書の冒頭の「上位の文書」は、その文書が従う文書を示す。食い違うときは上位の文書に従う。
- 目的・価値・成功基準の正本は product、MVPの範囲と期待動作の正本は requirements。product 第6・7章は requirements の要約で、食い違うときは requirements に従う。
- 要件の文書（product・requirements・acceptance）は、設計と検証（architecture・ui・validation）より優先する。architecture・ui・validation の間に上下はなく、互いの事実は本文から参照する。

## 文書の外にある正本

| 事実                                               | 正本                                           |
| -------------------------------------------------- | ---------------------------------------------- |
| ライブラリと版、コマンド                           | `package.json`、`pnpm-lock.yaml`               |
| Node.js の版                                       | `.nvmrc`                                       |
| 依存のインストールの制限                           | `pnpm-workspace.yaml`                          |
| CI の実装と実行条件（必須の項目は development.md） | `.github/workflows/`、`.github/dependabot.yml` |
| 色・書体・余白などの値                             | `src/shared/styles/tokens.css`                 |
| 作業の単位、検討中の事項                           | GitHub Issue（検討中はラベル「検討中」）       |
| AIエージェントへの指示、hook と権限の設定          | `AGENTS.md`、`.claude/`                        |
| コードレビューの観点                               | `REVIEW.md`                                    |

1つの事実は1か所にだけ書き、ほかの文書からは ID かファイル名で参照する（書き方は [development.md](development.md)「文書の書き方と改訂」）。
