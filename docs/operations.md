# 運用の手順 — 家族共有型・買い物リストPWA

- 版: v0.1.0

## 環境

- Firebaseプロジェクトは開発用と本番用に分ける。開発用へは、mainへのmergeのときにCIが自動でデプロイする（`.github/workflows/deploy-dev.yml`）。開発用のWeb設定の値はGitHubのsecretsに置き、手元では`pnpm run dev:emulator`を使う。
- 本番用への操作とデプロイは、`development.md`「承認ゲート」区分1に従う。

## 公開の前の確認

本番用プロジェクトで、利用者が公開の前に行う。

- 最小権限の設定、RulesとIndexのレビュー、Hosting設定の承認、ドメインの確認。
- Authenticationの承認済みドメインに配信するドメインがあり、Googleのログインが有効であること。GoogleのOAuthクライアントのリダイレクトURIに、そのドメインの`/__/auth/handler`があること。
- 配信の`Cache-Control`が`firebase.json`のとおりであること。
- Hostingに残す前のリリースの数を決める（設定の方法は「Hostingのリリースの数」）。
- `validation.md`で本番が`NOT_RUN`の項目を確かめる。

## グループを作成できる利用者

- 登録：Authenticationのユーザー一覧でUIDを確かめ、Firestoreに`allowedCreators`コレクションを作り、文書IDをそのUIDにした文書を追加する（項目は読まない。`architecture.md`第4章）。
- 削除：アカウントを削除しても`allowedCreators/{uid}`は残るので、Firestoreのコンソールで消す。
- `pnpm run dev:emulator`では、ログインの画面で選べる登録済みのアカウントを1つ用意する（`scripts/dev-emulator.mjs`）。

## 利用量の確認

Sparkの利用量を、週1回、Firebaseコンソールの使用量の画面で確認する。Firestoreの読み取りが35,000/日（無料枠の70%）を超えた日があれば、対策を決める（`validation.md` PoC-05）。

## Hostingのリリースの数

Hostingに残す前のリリースの数は、開発用では最小の1にする（前の版に戻すときは、gitで戻してデプロイし直す）。設定は、FirebaseコンソールのHostingのリリース履歴の表のメニューから「Release storage settings」を開いて変える（https://firebase.google.com/docs/hosting/manage-hosting-resources ）。

## アイコン

アイコンを作り直すときは、元の画像`assets/app-icon.png`から`public/`の各サイズを作り直し、`pnpm run check:pwa`で実寸を確かめる。
