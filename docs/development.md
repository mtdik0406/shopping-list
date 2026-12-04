# 開発の進め方 — 家族共有型・買い物リストPWA

- 版: v0.9.8

## リポジトリ推奨構成

```text
src/
  app/{router,providers}/
  features/{auth,groups,invitations,stores,staples,shopping-lists}/
    [feature]/{components,application,domain,infrastructure}/
  shared/{components,domain,firebase,utils,styles}/   # styles/tokens.css はデザイントークンの正本
  main.ts
tests/{unit,integration,security-rules,e2e}/
docs/   # 文書の一覧は docs/README.md
firestore.rules
firestore.indexes.json
firebase.json
```

小規模MVPを優先し、featureに不要なフォルダを予め大量作成しない。Applicationでユースケースを調停し、Repositoryインターフェース越しにFirestoreへアクセス。Piniaはローカル画面状態を保持するがサーバー正本の二重管理を避ける。UIの見た目・振る舞い・文言は `docs/ui.md` と `tokens.css` に従い、プロトタイプのHTMLは移植せずVueで作り直す。

業務ルールの置き場所と依存の向きは、次のとおりとする（共有の基準・参照の向き・構成の理由はADR 0008）。

- 業務ルールは、`shared/domain/`に置くもの（下記）を除き、そのルールの持ち主の`features/*/domain/`に置く。値や処理が同じでも、意味が違うルールは共有しない（例：リストの数量といつもの数量）。意味が同じルールは、`src/`の中では1か所にだけ書く（ADR 0004）。Security Rulesでは、これとは別に同じ条件を検証する。
- ルールの持ち主は、そのルールが対象にする概念を管理する`features/*`とする。値を入力するだけ、コピーするだけ、または確定するまで一時的に持つだけの`features/*`は持ち主にしない（例：申請の呼び名は、承認されるとメンバーの呼び名になる値を確定まで持つだけなので、呼び名の持ち主は`groups`）。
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

`features/*/domain`からほかの`features/*/domain`への参照は、次の表の向きに限る。必要になるまで参照を増やさない。相手を指すだけなら、Entity全体ではなくIDを使う。IDの型は、それが指す概念を管理する`features/*/domain`に置き、表の向きで参照できないときは`string`を使う。例外として、利用者のUIDの型は`groups/domain`に置き、申請者や以前のメンバーなど、メンバーではない利用者にも使う。`auth/domain`では`string`を使う（理由はADR 0008）。`shared/domain`にはIDの型を置かない。向きを追加・変更するPRには、関係を示す要件のIDを書く。循環は認めない。

| 参照元の`domain` | 参照先の`domain` | 関係                                                                                                                                                                          |
| ---------------- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `staples`        | `stores`         | 定番商品は購入先1つに属する（FR-013）                                                                                                                                         |
| `shopping-lists` | `stores`         | リストは購入先1つを持つ（FR-016）                                                                                                                                             |
| `shopping-lists` | `groups`         | 商品の担当者は所属メンバー（FR-022）                                                                                                                                          |
| `invitations`    | `groups`         | 申請が承認されるとメンバーになる（FR-005、FR-006）。グループが2人の間はリンクを発行できない（FR-004）。申請時の呼び名にもメンバーの呼び名と同じルールを使う（FR-002、FR-005） |

表にない向きの連携は、`application`で調整する（例：`staples`と`shopping-lists`の間のやり取りはFR-015・FR-036、脱退・除外のときの担当の再割り当てはFR-007、グループの削除はFR-008、購入先の削除はFR-012）。

## 承認ゲート

- 安全性・整合性に関わる機能は、対応するPoCがPASSするか、代替方式を人が承認するまで完成扱いにしない。Emulatorの結果だけでRISKを閉じない。
- AIエージェントが行う操作と変更は、利用者の関わり方で次の3つに分ける。列挙にないものは括弧内の基準で判断し、どの区分か迷うときは番号の小さい区分として扱う。
  1. 着手する前に利用者の承認を受ける（主に、git の外に影響するもの、取り消せないもの、要件と承認の仕組みに関わるもの）。ブランチでの編集とPRの作成も着手に含め、mergeの承認で代えない。選択肢と推奨をIssueか会話で示して判断を求める。
     - Blaze移行、Cloud Billingのリンク、Cloud Functionsの導入、要件・受け入れ条件・UI設計の変更・緩和・延期、Security Rulesの権限拡大、個人データ保持の拡大、30日以内消去目標の扱いの変更、PoCがFAILしたときの代替設計
     - GitHubのリポジトリ設定の変更（承認済みのブランチ保護を除く）、Firebaseプロジェクトの作成・設定、Hostingへのデプロイ（毎回）、本番環境の操作、元に戻せない削除
     - PRのmerge
     - AIエージェントの規則と設定（`AGENTS.md`、`.claude/`、`.mcp.json`、MCPサーバー・プラグインの追加）の変更、この節と「Pull Request運用」の変更、CI・検査の設定を弱める変更
  2. 作業は止めずに進め、PR本文の「判断事項」に書いて、mergeのときに利用者の判断を受ける（後から変えるコストが大きいもの）。該当がないPRにも「判断事項：なし」と書く。
     - Firestoreに保存するデータの形（フィールド名・型・ドキュメントの階層）
     - Security Rulesで許可する範囲の確定と変更（拡大は1）
     - ADRの追加と変更（「リポジトリ推奨構成」で「最初のユースケースを作るときに決める」とした点は、ADRの草案をPRに含める）
     - 実行時の依存（`package.json` の `dependencies`）の追加
     - 要件・受け入れ条件・UI設計の読み方が分かれる点と、選んだ読み方（選んだ読み方が、ほかの読み方より要件を緩める・狭めるときは1）
  3. それ以外（開発用の依存の追加、リファクタリング、テストの追加など）は自律的に進め、PRで報告する。
- PoC（Issue #5〜#7）より後の作業（画面実装など。計画は Issue #11）は、PoC結果の報告後に改めて利用者の承認を受けてから着手する。
- 開発用Firebaseプロジェクト（Spark）は利用者が作成する。

## Pull Request運用

- main直コミット禁止、feature branch→PR→CI→レビュー→Squash merge。mergeは「承認ゲート」の1に当たる。
- 次のPRは、作成者とは別のエージェントにレビューさせる。
  - 文書を書き換えるPRは、会話の文脈を持たない別のClaudeエージェントにレビューさせる。元の文書と差分を渡し、作成者の方針・結論は渡さない。
  - Security RulesとPoCのPRは、Codexにレビューさせる。差分と、問題・制約を渡し、作成者の方針・結論は渡さない。
  - 指摘は作成者が確かめ、直したものと、直さないもの（理由）をPR本文かコメントに記録する。
- 作業はGitHub IssueとマイルストーンでPRの単位に管理し、PRは`Closes #n`でIssueと結ぶ。検討中の事項はラベル「検討中」のIssueで扱い、決まったらADRか該当する文書に書く。
- commit: `feat: 商品の数量合算を追加`、`fix: 終了後の購入チェックを拒否` のようにtype+日本語。
- 重要な設計変更はADRに「背景/選択肢/決定/根拠/影響/見直し条件」を記録。
- AIエージェントには `docs/README.md` を示し、「文書」の表に挙げた文書を正本として読ませる（プロトタイプは参照用で、正本ではない）。利用者の承認が要るものは「承認ゲート」に従わせる。

## CI 必須の確認

検査のコマンドは `package.json` の `scripts`、実行条件は `.github/workflows/`、Dependabotの設定は `.github/dependabot.yml` が正本。必須の項目は次のとおり。

1. 再現性のある依存インストール（設定は `pnpm-workspace.yaml`、理由はADR 0003）
2. 静的な検査（lint・整形・型・スタイル）
3. Vitest（ドメイン、アプリケーション）
4. Firebase Emulator Suite + Rulesの許可/拒否テスト
5. Vite build、PWA manifest検査
6. 秘密情報の検出、Dependabotによる依存関係の更新、脆弱性の検査（理由はADR 0003）、GitHub Actionsの権限最小化
7. Playwrightの代表的利用フロー（Emulator上、画面幅320・375・414px）。実機試験は別ゲート。

## テスト戦略

- 単体：商品名trim/正規化、文字数境界、数量1/9と合算超過、いつもの数量（定番。いつもの数量として有効な値がリストの数量としても有効なこと）、編集による重複拒否、担当者と初期値（表示中の人）、呼び名、リスト名の初期値（購入予定日）、履歴スナップショット。
- 統合：招待発行24時間、複数申請と同時承認、1ユーザー1グループ、Rules拒否（呼び名の参照範囲を含む）、購入先参照削除拒否、同時商品追加、定番の同時登録、終了競合、利用中リスト削除と遅延チェック、未同期拒否。
- E2E：ログイン、グループ作成（呼び名）、共有、入力欄と定番候補からの追加・合算・取り消し、担当者別（自分／相手／すべて）、購入チェック、買い物を終える（4つの入口）、履歴、引継ぎ、リスト削除、空/失敗状態。
- 実機：iPhone Safari/PWAとAndroid Chrome/PWAで認証・永続化・再接続・アカウント切替・権限失効。キーボード表示時の入力欄、日本語変換確定のEnter、文字サイズ最大（ui.md 第10章）。
- 行カバレッジ数値のみを品質判定にしない。振る舞い・境界・権限を検証する。

## デプロイ・運用

- 開発用と本番用Firebaseプロジェクト分離。公開前の最小権限、Rules/Indexレビュー、承認済みHosting設定、ドメイン確認。
- サービスアカウントキー・Refresh Token・招待URLはログ/レポジトリへ保存しない。
- 公開リポジトリのため、PR本文・コミット・ADR・試験記録に利用者の実名・続柄・メールアドレス・秘密情報を書かない（「家族」「利用者B」等で表す）。
- Spark利用量の定期確認。Cloud BillingリンクやBlaze変更は手動の明示承認を必須にする。
- 削除、アカウント無効化、オフラインキャッシュは未検証を示す。失敗時に成功表示をしない。

## 文書の書き方と改訂

- `docs/` の文書には、現在の決定と現在の姿だけを書く。工程（STEP）・承認状態・改訂記録・変更の経緯は書かない。経緯はgitの履歴・PR・ADRに残す。
- mainへのmergeをもって、その文書の内容を承認したものとする。整理前（工程と承認状態を本文に書いていた時点）の基準は`adr/0001-docs-current-state-only.md`に記録する。
- 未検証の事項は、検証して結果を記録するまで未検証と明示し続ける（`validation.md`）。
- 1つの事実は1つの場所にだけ書く。コードや設定ファイルに正本がある事実（ライブラリ名・版・設定値・トークン値・コマンド）は書き写さずにファイルを参照し、IDの総数や範囲は定義する文書の外に書かない（ADR 0007）。どの事実をどこに書くかは`README.md`に示す。
- 版番号は各文書の冒頭の版の行にだけ書く。他の文書はファイル名・章・ID（FR・NFR・AC・RISK・PoC、P01-xx・P02-xxなどの検証項目、S-xx、T-INV-xx、ADRなど）で参照し、版番号を付けない。参照は常にmainの最新版を指す。ただしADRは記録なので、当時の版番号を書いてよい。
- 意味を変えない字句の修正（参照の書き方・表記の統一など）では版を上げない。
- 文書の改訂は文書だけのPRで行う（レビューは「Pull Request運用」）。

## Claude Codeへの最初の指示テンプレート

> `docs/README.md` に挙げた文書を読み、未検証事項（RISK、PoC）と承認ゲートを要約する。PoC対象の最小検証計画を実行単位に分解し、承認済みMVP要件を変更せず、Security Rules/トランザクション/削除/オフラインの成立条件を優先して確認する。BlazeやCloud Functionsの導入は独断で行わない。計画の承認前に実装を始めない。
