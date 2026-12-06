# 0005. 静的解析の道具

- 状態：承認
- 日付：2026-11-24
- 関連：`development.md`「CI 必須の確認」

## 背景

CI の lint・型検査・gitleaks・`pnpm audit` に加えて、どの静的解析を入れるかを決める。

## 選択肢

下の表の道具を比べた。

## 決定

| 道具                                                    | 扱い                          |
| ------------------------------------------------------- | ----------------------------- |
| CodeQL（default setup、javascript-typescript・actions） | 有効にする                    |
| knip（未使用のファイル・依存・export の検出）           | Issue #4 で入れる             |
| dependency-cruiser（依存の向きの検査）                  | 入れる（ADR 0008）            |
| eslint-plugin-vuejs-accessibility                       | Issue #99（共通部品）で入れる |
| zizmor・actionlint・Semgrep                             | 入れない                      |

## 根拠

- 判断の理由は記録していない。

## 影響

- knip は Issue #4、eslint-plugin-vuejs-accessibility は Issue #99（共通部品）で CI に加える。

## 見直し条件

- 入れなかった道具でしか見つからない問題が起きたとき。
