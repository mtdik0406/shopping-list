# 開発の進め方 — 家族共有型・買い物リストPWA

- 版: v0.9.13

## リポジトリ推奨構成

```text
src/
  app/{router,providers}/
  features/{auth,groups,invitations,stores,staples,shopping-lists}/
    [feature]/{components,application,domain,infrastructure}/
  shared/{components,domain,firebase,utils,styles}/   # styles/tokens.css はデザイントークンの正本
  main.ts
tests/{unit,integration,security-rules,e2e,support}/   # support は試験どうしで共有するコード
docs/   # 文書の一覧は docs/README.md
firestore.rules
firestore.indexes.json
firebase.json
```

- 小規模MVPを優先し、featureに不要なフォルダを先回りして大量に作らない。
- ユースケースは`application`で調整し、FirestoreへはRepositoryインターフェースを通してアクセスする。
- Piniaにはローカルの画面状態を持ち、サーバーが正本のデータを二重に管理しない。
- UIの見た目・振る舞い・文言は `docs/ui.md` と `tokens.css` に従う。プロトタイプのHTMLは移植せず、Vueで作り直す。

業務ルールの置き場所と依存の向きは、次のとおりとする（共有の基準・参照の向き・構成の理由はADR 0008）。

- 業務ルールは、`shared/domain/`に置くもの（下記）を除き、そのルールの持ち主の`features/*/domain/`に置く。値や処理が同じでも、意味が違うルールは共有しない（例：リストの数量といつもの数量）。意味が同じルールは、`src/`の中では1か所にだけ書く（ADR 0004）。Security Rulesでは、これとは別に同じ条件を検証する。
- ルールの持ち主は、そのルールが対象にする概念を管理する`features/*`とする。値を入力するだけ、コピーするだけ、または確定するまで一時的に持つだけの`features/*`は持ち主にしない（例：参加の画面の呼び名は、参加するとメンバーの呼び名になる値を入力するだけなので、呼び名の持ち主は`groups`）。
- `shared/domain/`には、意味が同じ業務ルールで、複数の`features/*`の間で一致していないと要件を満たせないもののうち、持ち主を1つに決められないもの、または持ち主に置くと依存が循環するものだけを置く（例：商品名の長さと同一視、FR-013・FR-015・FR-019・FR-036。名前の前後の空白の除去・空白だけの禁止・文字数の数え方、requirements.md 第5章）。追加するPRには、一致が必要な要件のIDを書く。IDがない要件は、文書名と章で示す。
- `shared/utils/`には、業務上の意味を持たない汎用の処理だけを置く（例：書記素を数える処理）。
- `features/*/domain`から参照してよいアプリ内のコードは、同じ`features/*`の`domain`、下の表にある参照先の`domain`、`shared/domain`、`shared/utils`だけとする。
- `shared/domain`から参照してよいアプリ内のコードは`shared/domain`と`shared/utils`だけ、`shared/utils`からは`shared/utils`だけとする。`shared/`から`features/`は参照しない。
- `features/*`の`components`・`application`・`infrastructure`は、`shared/domain`と`shared/utils`を直接参照してよい。
- `application`は、同じ`features/*`の`domain`に加えて、調整に必要なほかの`features/*`の`domain`も参照してよい。判定は`application`に書かず、そのルールを置いた`domain`に書く。
- 次の点は、最初のユースケースを作るときに決める。
  - `components`からの`features/*`の参照
  - `application`どうしの参照
  - Repositoryインターフェースの置き場所
  - `infrastructure`からの`features/*`の参照（同じ`features/*`を含む）
  - `application`から`infrastructure`への参照
  - `components`・`application`・`infrastructure`からの`shared/firebase`・`shared/components`の参照
  - 複数の`features/*`にまたがるユースケースの置き場所
- `features/*/domain`と`shared/domain`の業務ルールは、純粋関数で書く（ADR 0004）。
- `features/*/domain`・`shared/domain`・`shared/utils`は、Vue・Pinia・Firebase・検証ライブラリに、直接にも間接にも依存しない（検証ライブラリについてはADR 0004）。
- この節の参照と依存の制限は、型だけの参照（`import type`）にも適用する。

`features/*/domain`からほかの`features/*/domain`への参照は、次の表の向きに限る。必要になるまで参照を増やさない。相手を指すだけなら、Entity全体ではなくIDを使う。IDの型は、それが指す概念を管理する`features/*/domain`に置き、表の向きで参照できないときは`string`を使う。例外として、利用者のUIDの型は`groups/domain`に置き、招待された人や以前のメンバーなど、メンバーではない利用者にも使う。`auth/domain`では`string`を使う（理由はADR 0008）。`shared/domain`にはIDの型を置かない。向きを追加・変更するPRには、関係を示す要件のIDを書く。循環は認めない。

| 参照元の`domain` | 参照先の`domain` | 関係                                                                                                                                                                              |
| ---------------- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `staples`        | `stores`         | 定番商品は購入先1つに属する（FR-013）                                                                                                                                             |
| `shopping-lists` | `stores`         | リストは購入先1つを持つ（FR-016）                                                                                                                                                 |
| `shopping-lists` | `groups`         | 商品の担当者は所属メンバー（FR-022）                                                                                                                                              |
| `invitations`    | `groups`         | 招待された人が参加するとメンバーになる（FR-005、FR-006）。グループが2人の間は招待を作成できない（FR-004）。参加時の呼び名にもメンバーの呼び名と同じルールを使う（FR-002、FR-005） |

表にない向きの連携は、`application`で調整する（例：`staples`と`shopping-lists`の間のやり取りはFR-015・FR-036、脱退・除外のときの担当の再割り当てはFR-007、グループの削除はFR-008、購入先の削除はFR-012）。

## 承認ゲート

- 安全性・整合性に関わる機能は、対応するPoCがPASSするか、代替方式を人が承認するまで完成扱いにしない。Emulatorの結果だけでRISKを閉じない。
- 開発用Firebaseプロジェクト（Spark）は利用者が作成する。
- AIエージェントの操作と変更を、次の3区分に分ける。複数の区分に当たるもの、または判断がつかないものは、番号の小さい区分として扱う。

### 区分1：着手する前に承認を受ける

ブランチでの編集とPRの作成も、着手に含む。案はIssueか会話で示す。承認は、その件への利用者の明示の返答に限る。

- 工程：PoC（Issue #5〜#7）より後の作業（画面実装など。計画は Issue #11）。PoCの結果を報告してから承認を受ける
- 課金：Blaze移行、Cloud Billingのリンク、Cloud Functionsの導入
- Firebase・本番：Firebaseプロジェクトの作成・設定、Hostingへのデプロイ（毎回）、本番環境の操作
- 削除：元に戻せない削除
- 要件：要件・受け入れ条件・UI設計の変更・緩和・延期、30日以内消去目標の扱いの変更、PoCがFAILしたときの代替設計
- 権限・データ：Security Rulesで、`architecture.md`「7. 認証・認可・セキュリティ」に書かれていない許可を加えること、同じ章の検証条件を外す・緩めること、個人データ保持の拡大
- 承認の仕組み：
  - PRのmerge（Dependabotによる開発用依存のパッチ版だけの更新を除く。そのPRは、必須の検査がすべて通るとGitHubが自動でmergeする。対象の条件は `.github/dependabot.yml` と `.github/workflows/dependabot-auto-merge.yml`）
  - GitHubのリポジトリ設定の変更（承認済みのブランチ保護を除く）
  - `AGENTS.md`・`.claude/`・`.mcp.json`の変更
  - MCPサーバー・プラグインの追加
  - この節と「Pull Request運用」の変更
  - CI・lint・型検査・テスト・hookを弱める変更（テストの削除・skipを含む）

### 区分2：作業を進め、mergeのときに判断を受ける

PR本文の「判断事項」に書く。該当がなければ「判断事項：なし」と書く。

- Firestoreに保存するデータの形（フィールド名・型・ドキュメントの階層）
- Security Rulesで許可する範囲（区分1に当たるものを除く）
- ADRの追加・変更（「最初のユースケースを作るときに決める」点は、ADRの草案をPRに含める）
- 実行時の依存（`dependencies`）の追加
- 要件・受け入れ条件・UI設計の読み方が分かれる点。選んだ読み方が要件を緩める・狭めるなら区分1

### 区分3：自律的に進める

区分1と区分2に当たらないもの。PRで報告する。

## Pull Request運用

- mainへ直接コミットしない。feature branch → PR → CI → レビュー → Squash merge の順に進める。mergeは「承認ゲート」の区分1に当たる（例外は同じ節に書く）。
- 自動でmergeするDependabotのPRには、Dependabot以外はpushしない。mainに追従させるときは `@dependabot rebase` とコメントする。ほかのコミットが入ると、自動のmergeは解除される。
- 次のPRは、作成者とは別のエージェントにレビューさせる。
  - 文書（`docs/`・`AGENTS.md`）を書き換えるPRは、会話の文脈を持たない別のClaudeエージェントにレビューさせる。元の文書と差分を渡し、作成者の方針・結論は渡さない。
  - Security RulesとPoCのPRは、Codexにレビューさせる。差分と、問題・制約を渡し、作成者の方針・結論は渡さない。
  - 指摘は作成者が確かめ、直したものと、直さないもの（理由）をPR本文かコメントに記録する。
- 作業はPRの単位でGitHub Issueに分け、マイルストーンで束ねる。PRには`Closes #n`を書く。検討中の事項はラベル「検討中」のIssueで扱い、決まったらADRか該当する文書に書く。
- コミットメッセージは、`feat: 商品の数量合算を追加`、`fix: 終了後の購入チェックを拒否` のように、typeと日本語の要約で書く。
- 重要な設計変更は、ADRに「背景/選択肢/決定/根拠/影響/見直し条件」を記録する。
- AIエージェントには `docs/README.md` を示し、「文書」の表に挙げた文書を正本として読ませる（プロトタイプは参照用で、正本ではない）。利用者の承認が要るものは「承認ゲート」に従わせる。

## CI 必須の確認

検査のコマンドは `package.json` の `scripts`、実行条件は `.github/workflows/`、Dependabotの設定は `.github/dependabot.yml` が正本。必須の項目は次のとおり。

1. 再現性のある依存インストール（設定は `pnpm-workspace.yaml`、理由はADR 0003）
2. 静的な検査（lint・整形・型・スタイル）
3. Vitest（ドメイン、アプリケーション）
4. Firebase Emulator Suite + Rulesの許可/拒否テスト
5. Vite build、PWA manifest検査
6. 秘密情報の検出、Dependabotによる依存関係の更新、脆弱性の検査（理由はADR 0003）、GitHub Actionsの権限最小化
7. Playwrightの代表的利用フロー（Emulator上、AC-N04の画面幅と文字サイズ）。実機試験は別ゲート。

## テスト戦略

- 単体：商品名trim/正規化、文字数境界、数量の下限・上限（`requirements.md`第5章）と合算超過、いつもの数量（定番。いつもの数量として有効な値がリストの数量としても有効なこと）、編集による重複拒否、担当者と初期値（表示中の人）、呼び名、リスト名の初期値（購入予定日）、履歴スナップショット。
- 統合：招待の24時間、宛先の照合、参加と取消の競合、1ユーザー1グループ、Rules拒否（呼び名の参照範囲を含む）、購入先参照削除拒否、同時商品追加、定番の同時登録、終了競合、利用中リスト削除と遅延チェック、未同期拒否。
- E2E：ログイン、グループ作成（呼び名）、共有、入力欄と定番候補からの追加・合算・取り消し、担当者別（自分／相手／すべて）、購入チェック、買い物を終える（4つの入口）、履歴、引継ぎ、リスト削除、空/失敗状態。
- 実機：iPhone Safari/PWAとAndroid Chrome/PWAで認証・永続化・再接続・アカウント切替・権限失効。キーボード表示時の入力欄、日本語変換確定のEnter、文字サイズ最大（ui.md 第10章）。
- 品質を行カバレッジの数値だけで判定せず、振る舞い・境界・権限を検証する。
- Rulesを手元で直すときは、`pnpm run test:rules:watch` を実行する。Rulesの試験の結果を左右するファイルを変えたときは、手元でも `pnpm run test:rules` を通す（Stop hookが実行する。対象は `.claude/hooks/check-on-stop.sh`）。末尾にファイル名を付けると対象を絞れる。同時の試験の回数は `POC_REPEAT` で減らせる（CIは10回のまま）。`test:rules`・`test:rules:watch`・`test:e2e` は、Emulatorを空いているポートで起動する（`scripts/with-emulator.mjs`）ので、worktreeを並行して使っても互いのEmulatorに接続しない。

## デプロイ・運用

- Firebaseプロジェクトは開発用と本番用に分ける。公開の前に、最小権限の設定、RulesとIndexのレビュー、Hosting設定の承認、ドメインの確認を済ませる。
- サービスアカウントキー・Refresh Token・招待URLは、ログにもリポジトリにも保存しない。
- 公開リポジトリのため、PR本文・コミット・ADR・試験記録に利用者の実名・続柄・メールアドレス・秘密情報を書かない（「家族」「利用者B」などで表す）。
- Sparkの利用量を定期的に確認する。
- 削除・アカウントの無効化・オフラインキャッシュは、未検証であることを示す。失敗したときに成功と表示しない。

## 文書の書き方と改訂

- `docs/` の文書には、現在の決定と現在の姿だけを書く。工程（STEP）・承認状態・改訂記録・変更の経緯は書かない（ADRの状態と注を除く。`adr/README.md`）。経緯はgitの履歴・PR・ADRに残す。
- mainへのmergeをもって、その文書の内容を承認したものとする。整理前（工程と承認状態を本文に書いていた時点）の基準は`adr/0001-docs-current-state-only.md`に記録する。
- 未検証の事項は、検証して結果を記録するまで未検証と明示し続ける（`validation.md`）。
- 1つの事実は1つの場所にだけ書く。コードや設定ファイルに正本がある事実（ライブラリ名・版・設定値・トークン値・コマンド）は書き写さずにファイルを参照し、IDの総数や範囲は定義する文書の外に書かない（ADR 0007）。どの事実をどこに書くかは`README.md`に示す。
- 版番号は各文書の冒頭の版の行にだけ書く。他の文書はファイル名・章・ID（FR・NFR・AC・RISK・PoC、P01-xx・P02-xxなどの検証項目、S-xx、T-INV-xx、ADRなど）で参照し、版番号を付けない。参照は常にmainの最新版を指す。ただしADRは記録なので、当時の版番号を書いてよい。
- 意味を変えない字句の修正（参照の書き方・表記の統一など）では版を上げない。
- 文書の改訂は文書だけのPRで行う（レビューは「Pull Request運用」）。
