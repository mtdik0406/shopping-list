# 0020. 層の参照の向きと Repository の置き場所

- 状態：承認
- 日付：2026-12-06
- 関連：FR-001、FR-002、ADR 0004、ADR 0008、ADR 0010

## 背景

`development.md`「リポジトリ推奨構成」は、`domain` と `shared` の参照の向きを決めた。`components`・`application`・`infrastructure` の向きと Repository の置き場所など7つの点は、最初のユースケース（ログイン・はじめに・起動時の振り分け、Issue #100）で決めるとした。

前提：

- ユースケースは `application` で調整し、Firestore へは Repository インターフェースを通してアクセスする。UI の層から Firestore を直接変更しない（`architecture.md` 第3章）。
- 業務ルールは `domain` に純粋関数で書き、`components`・`application` に判定を書かない（ADR 0004・0008）。
- 起動時の振り分けは、ログイン（`auth`）と所属（`groups`）の両方の状態から画面を決める（`ui.md` 3.3）。

## 選択肢

Repository インターフェースの置き場所：

1. `features/*/domain` に置く。
2. 使う側の `features/*/application` に置く。
3. `shared/` に置く。

`application` が Repository の実装を得る方法：

1. `application` が `infrastructure` を import する。
2. 組み立てる場所（`src/app`）が実装を作り、引数で渡す。

`components` からの `application` の呼び出し：

1. `components` が `application` を呼ぶ。実装は provide/inject で受け取る。
2. `components` は表示と入力だけを担う。`src/app/pages` の画面が `application` を呼び、結果を `components` に渡す。

複数の `features/*` にまたがるユースケースの置き場所：

1. 利用者が操作する概念を管理する `features/*` の `application` に置く。
2. `src/app` に置く。
3. ユースケースだけを集めたフォルダを作る。

値オブジェクトの表し方：

1. 型の別名（`string` など）のままにする。
2. クラスにする。
3. branded type（値は元の型のまま、型だけを区別する）にする。

## 決定

参照してよいアプリ内のコードは、次の表のとおりとする。表の「すべての `domain`」は、`features/*/domain` のどれでもよいことを表す。`domain`・`shared/domain`・`shared/utils` の向きは `development.md` のまま変えない。

| 参照元                                           | 参照してよいアプリ内のコード                                                                                                |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| `features/*/components`                          | 同じ `features/*` の `components`、すべての `domain`、`shared/components`・`shared/domain`・`shared/utils`                  |
| `features/*/application`                         | 同じ `features/*` の `application`、すべての `domain`、`shared/domain`・`shared/utils`                                      |
| `features/*/infrastructure`                      | 同じ `features/*` の `infrastructure`・`application`、すべての `domain`、`shared/firebase`・`shared/domain`・`shared/utils` |
| `shared/firebase`                                | `shared/firebase`、`shared/utils`                                                                                           |
| `shared/components`                              | `shared/components`、`shared/domain`、`shared/utils`                                                                        |
| `src/app`（`src/main.ts`・`src/App.vue` を含む） | すべて                                                                                                                      |

- `src/app` は、ほかから参照しない。
- Firebase の SDK を使うのは、`features/*/infrastructure` と `shared/firebase` だけとする。`shared/firebase` は Firebase の初期化と Emulator への接続だけを持つ。
- Repository インターフェースは選択肢2とし、使う `features/*` の `application` に置く。実装は同じ `features/*` の `infrastructure` に置く。
- 実装の受け渡しは選択肢2とする。`application` は Repository を引数で受け、`src/app/providers` が実装を作って渡す。`application` どうしは参照しない。
- `components` は選択肢2とする。`components` は入力の判定の表示に `domain` の関数を呼んでよいが、`application` は呼ばない。`src/app/pages` の画面が `application` を呼ぶ。ほかの `features/*` の `components` は参照しない。
- 複数の `features/*` にまたがるユースケースは選択肢1とする。ほかの `features/*` の `domain` を参照し、書き込みは置いた `features/*` の Repository が1つのトランザクションで行う（例：グループの作成は所属の印 `users.currentGroupId` も書くが、`groups` に置く）。
- 起動時の振り分けのように、複数の `features/*` の状態から画面を決める処理は `src/app` に置く。振り分けは UX のためのもので、認可は Security Rules が担う（`ui.md` 3.3）。
- 値オブジェクトは選択肢3とする。ID と、確かめた後の名前・数量を branded type にし、`parseXxx` などの確かめる関数の戻り値をその型にする。`infrastructure` は、Firestore から読んだ値に型を付けるだけにし、確かめ直さない。
- これらの参照の制限は、型だけの参照にも適用し、dependency-cruiser で検査する（`.dependency-cruiser.mjs`）。

## 根拠

- Repository インターフェースを使う側の `application` に置くと、`domain` を Firebase の型と非同期の処理から切り離したまま、`application` が `infrastructure` を参照せずに済む。`shared/` に置くと、`features/*` の概念を `shared/` が知ることになり、`shared/` から `features/` を参照しない決まりと合わない。
- 実装を引数で受けると、`application` を Firestore なしで単体試験できる。
- `components` が `application` を呼ばなければ、`components` は props と events だけで試験でき、ユースケースの呼び出しと画面の移動が `src/app/pages` に集まる。
- 複数の `features/*` にまたがるユースケースを `application` どうしの参照で組み立てると、`features/*` の間の参照の向きが `domain` の表とは別に増え、循環を検査で防ぎにくい。1つの書き込みで成立させる操作（グループの作成・参加・脱退、ADR 0010）は、1つの Repository のトランザクションにまとめる必要がある。
- branded type は、実行時の値を変えずに、ID の取り違えと確かめていない値の混入をコンパイル時に防ぐ。読み込み時に確かめ直さないのは、上限を変える前に保存した値を拒否しないため。

## 影響

- 画面を作るたびに、`src/app/pages` に `components` と `application` をつなぐ画面が増える。
- 1つの `features/*` の Repository が、ほかの `features/*` が管理する文書も書くことがある（例：`groups` の Repository が `users` を書く）。どの文書をどの Repository が書くかは、コードを読まないと分からない。
- `src/app` は検査の対象外で、何でも参照できる。判定が `src/app` に入らないよう、レビューで確かめる。
- 単体の試験で ID を作るときは、型を付けるだけの関数を使う（`tests/unit/domain/ids.ts`）。

## 見直し条件

- `src/app/pages` の画面に、ユースケースの呼び出し以外の処理が増えたとき。
- 1つの操作を変えるたびに、`application`・`infrastructure`・`src/app` の多くを直すようになったとき。
- ADR 0008 の見直しで、境界づけられたコンテキストを決めるとき。
