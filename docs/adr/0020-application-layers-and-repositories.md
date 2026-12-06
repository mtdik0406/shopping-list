# 0020. 層の参照の向きと Repository の置き場所

- 状態：承認
- 日付：2026-12-06
- 関連：FR-001、FR-002、ADR 0004、ADR 0008、ADR 0010

## 背景

`development.md`「リポジトリ推奨構成」は、`domain` と `shared` の参照の向きを決めた。`components`・`application`・`infrastructure` の向きと Repository の置き場所など7つの点を、最初に作るユースケースで決めるとしていた。これを Issue #100（ログイン・はじめに・起動時の振り分け）で決めた。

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

- Repository インターフェースは選択肢2とする。Repository 以外の外部とのインターフェース（認証など）も同じ置き方にする。
- 実装の受け渡しは選択肢2とする。`application` どうしは参照しない。
- `components` は選択肢2とする。`components` は入力の判定の表示に `domain` の関数を呼んでよい。
- 複数の `features/*` にまたがるユースケースは選択肢1とする。ほかの `features/*` の状態が要るときは、`src/app` が値を渡す。`src/app` に置くのは、複数の `features/*` の状態から開く画面を決める処理（起動時の振り分け）だけで、業務ルールの判定は置かない。
- 値オブジェクトは選択肢3とする。
- 各層から参照してよいコードの表と決まりの内容は、ADR 0008 と同じく `development.md`「リポジトリ推奨構成」に書き、dependency-cruiser で検査する。

## 根拠

- Repository インターフェースを使う側の `application` に置くと、`domain` を Firebase の型と非同期の処理から切り離したまま、`application` が `infrastructure` を参照せずに済む。`shared/` に置くと、`features/*` の概念を `shared/` が知ることになり、`shared/` から `features/` を参照しない決まりと合わない。
- 実装を引数で受けると、`application` を Firestore なしで単体試験できる。
- `components` が `application` を呼ばなければ、`components` は props と events だけで試験でき、ユースケースの呼び出しと画面の移動が `src/app/pages` に集まる。
- 複数の `features/*` にまたがるユースケースを `application` どうしの参照で組み立てると、`features/*` の間の参照の向きが `domain` の表とは別に増え、循環を検査で防ぎにくい。1つの書き込みで成立させる操作（グループの作成・参加・脱退、ADR 0010）は、1つの Repository のトランザクションにまとめる必要がある。
- branded type は、実行時の値を変えずに、ID の取り違えと確かめていない値の混入をコンパイル時に防ぐ。読み込み時に確かめ直さないのは、上限を変える前に保存した値を拒否しないため。

## 影響

- 画面を作るたびに、`src/app/pages` に `components` と `application` をつなぐ画面が増える。
- 1つの `features/*` の Repository が、ほかの `features/*` が管理する文書も書くことがある（例：`groups` の Repository が `users` を書く）。どの文書をどの Repository が書くかは、コードを読まないと分からない。
- `src/app` から `features/*`・`shared/` への参照は検査しない（Firebase の SDK を除く）。業務ルールの判定が `src/app` に入らないよう、レビューで確かめる。
- Rules は名前の文字数を確かめないので（ADR 0017）、画面を通さずに保存された値は、確かめた後の型が付いていても要件を満たさないことがある。型は、アプリが確かめたことだけを表す。
- 単体の試験で ID を作るときは、型を付けるだけの関数を使う（`tests/unit/domain/ids.ts`）。

## 見直し条件

- `src/app/pages` の画面に、ユースケースの呼び出し以外の処理が増えたとき。
- 1つの操作を変えるたびに、`application`・`infrastructure`・`src/app` の多くを直すようになったとき。
- ADR 0008 の見直しで、境界づけられたコンテキストを決めるとき。
