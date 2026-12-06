# アーキテクチャ — 家族共有型・買い物リストPWA

- 版: v0.9.14
- 状態: **PoCの実施状況は`validation.md`。実装可能性を保証しない**
- 上位の文書: `product.md`、`requirements.md`、`acceptance.md`
- 要件との関係: 要件と食い違うときは要件を優先する。要件を変えるときは`development.md`「承認ゲート」に従う。

## 1. 目的と設計原則

MVP（Googleログイン、2人グループ、宛先を指定した招待、購入先、定番商品、買い物リスト、購入チェック、履歴・引継ぎ、オフライン同期）をClaude Codeで実装するための技術上の指針である。Vue 3/TypeScript/Firebaseを維持し、早期完成、運用費原則0円、保守性、セキュリティを優先する。UIの詳細設計（`ui.md`）とアプリの実装は対象外。

**本書の位置づけ**: 本書は候補の構成と検証の方針を定める。`requirements.md`第7章のRISKの重要な不確定点は、まだ解決していない。安全性・整合性に関わる本番の実装と一般公開は、検証の結果なしに承認済みとみなさない。Sparkで成立しないときは、Blazeへの移行や業務要件の変更を独断で行わず、改めて承認を受ける。

## 2. 技術スタック

| 種別             | 採用案                                                      | 備考                                                  |
| ---------------- | ----------------------------------------------------------- | ----------------------------------------------------- |
| UI               | Vue 3 Composition API、TypeScript strict                    | SPA / 静的配信                                        |
| ビルド           | Vite                                                        | ロックファイルで互換版を固定                          |
| 状態管理         | Pinia                                                       | 画面状態・セッション状態。Firestoreの正本を複製しない |
| ルーティング     | Vue Router                                                  | 認証ガードはUX用であり認可境界ではない                |
| PWA              | vite-plugin-pwa                                             | Service Workerはアプリ殻/静的アセット主体             |
| 認証             | Firebase Authentication / Google provider                   | モバイルはRedirect候補。ドメイン構成をPoC検証         |
| DB・リアルタイム | Cloud Firestore Standard                                    | サーバーデータの正本                                  |
| キャッシュ       | Firestore Web永続キャッシュ＋必要最小限の同期操作メタデータ | アカウント切替/権限剥奪時の消去はPoC                  |
| デプロイ         | Firebase Hosting                                            | Sparkの範囲から開始                                   |
| テスト           | Vitest, Vue Test Utils, Playwright, Firebase Emulator Suite | 実機試験併用                                          |
| CI               | GitHub Actions                                              | 必須の確認は`development.md`「CI 必須の確認」         |
| APIサーバー      | 原則なし                                                    | 特権処理が要件を満たさなければ再設計・再承認          |

外部依存の版は`package.json`と`pnpm-lock.yaml`で固定する。開発/検証と本番のFirebaseプロジェクトを分離する。

## 3. システム境界

```text
iPhone Safari/PWA, Android Chrome/PWA
        Vue UI -> Use cases -> Domain -> Repository interface
                                         -> Firebase Web SDK
                  Auth <- Firebase Authentication (Google)
                  Reads / writes / listeners <-> Firestore
                                       ^ Security Rules
                  static app <- Firebase Hosting
            optional local persistent cache / outbox metadata
```

UI層からFirestoreを直接変更しない。ドメイン層の依存の決まりは`development.md`「リポジトリ推奨構成」に書く。Repositoryはクエリ、トランザクション、リアルタイム監視、結果のエラー分類を担う。Rulesはクライアント検証とは独立してサーバーで制約を守る。Firebase Admin SDKの認証情報をPWAへ組み込まない。

## 4. データモデル（設計候補、PoCにより改訂あり）

```text
users/{uid}
groups/{groupId}
  members/{uid}
  invitations/{invitationId}
  stores/{storeId}
  staples/{stapleId}
  lists/{listId}
    items/{itemId}
```

`users`: currentGroupId(nullまたは1件)、createdAt。アカウント削除の状態の持ち方はPoC-04で決める。呼び名（FR-002/005）は相手に表示するため `members/{uid}.nickname` に持ち、`users` には複製しない案を第一候補とする（アカウント削除時の消去対象）。グループの管理者UIDとメンバーの集合はgroup側に記録する。所属の正本は`groups.memberUids`で、`users.currentGroupId`は1利用者1グループを守るための印とする。グループの作成と参加では両方を1つのトランザクションで変更し、Rulesで前後関係を検証する。除外では`users`を変えず、本人が次に開いたときに印を消す（ADR 0010）。**Rulesのアクセス呼び出し回数は本番で計測する**。

`groups`: adminUid、memberUids（所属の正本。管理者が先頭）、activeInvitationId（最後に作成した招待。参加でnullにする）、status(active/deleting)、createdAt（PoC-02の結果、ADR 0010）。`members`: uid、role(admin/member)、joinedAt、nickname（長さは`requirements.md`第5章）、invitationId（参加に使った招待。管理者はnull）。membersにはメールアドレスの項目を持たない（FR-006）。最大2人と1ユーザー1グループは、必ずサーバー側で検証する。役割は、クライアントの入力だけでは変更できない。

`invitations`: inviteeEmail（管理者が入力した宛先。前後の空白を除いて小文字にそろえ、Rulesも作成時にその形であることを確かめる）、createdAt（`request.time`と等しいことをRulesで確かめる）、status(active/revoked/consumed)、参加成立時刻。招待の文書IDを不可推測な値にしてトークンとし、URLにgroupIdと一緒に含める。管理者は招待の文書を読めるので、有効な間はURLを再表示できる。期限は保存せず、`createdAt`から24時間とサーバーの時刻を比べて判定する（FR-004）。参加できるのは、Googleでログインし、`request.auth.token.email` が確認済みで、小文字にそろえた値が inviteeEmail と一致する利用者だけとする（FR-005）。参加は招待された本人が1つのトランザクションで行い、メンバーの追加・招待の使用済み・宛先の削除を同時に書く。宛先を削除する時点はFR-006に従う。有効な招待は、`activeInvitationId`と、前の招待に宛先が残っていれば作成を拒否するRulesで1件以下に保つ（ADR 0010）。宛先と一致しない利用者が参加できず、招待の宛先も読めないことは、Emulatorで確かめた（`validation.md` PoC-02）。Googleメールの取得方法とプロフィール変更時の扱いも検証。

`stores`: name（前後の空白を除いて保存する）、iconKey（12種の識別子：cart/pill/bread/fish/veg/home/tool/shirt/cafe/gift/store/book、未設定はnull＝store表示。FR-011）、revision（参照を作るたびに1つ進める）。名前はtrim後1〜50文字。同一グループで重複不可とし、名前のSHA-256を文書IDにした索引 `storeNames/{key}`（storeId）で一意にする。リスト・定番商品が参照する購入先の削除は拒否する。Rulesはクエリで参照の不在を確かめられないので、削除はトランザクションで購入先を読んでから参照をクエリで探し、参照を作る書き込みは購入先の`revision`を進める。参照の不在はクライアントが確かめるので、画面を通さない書き込みでは参照中の購入先も削除できる（ADR 0013）。

`staples`: storeId、name、nameKey、usualQty（1..9、既定1。FR-013）。文書IDは `storeId + '/' + nameKey` のSHA-256とし、同じ購入先で正規化後の名前が同じ定番を2件にしない（ADR 0012）。名称変更・購入先変更でIDが変わるときは、新しいIDの文書へ移す。担当者は持たない。購入先ごとに定番を選んでリストへ追加できる（追加時の数量の初期値＝usualQty）。定番を変更・削除しても、リストに追加済みの商品は変わらない。リストの商品からの定番登録（FR-036）はusualQty=1で作成する。

`lists`: name、storeId、status(active/closed/deleting)、storeNameAtClose、closedAt、createdAt、updatedAt、revision。複数のリストがactiveになれる。商品の書き込みは、同じ書き込みでリストの`revision`を1つ進める。終了・削除もリストの文書を書くので、終了・削除と商品の書き込みの順序が決まり、終了・削除の後の商品の書き込みはRulesで拒否する（ADR 0011）。終了はオンラインでだけできる。終了時に参照する購入先の名前を固定し、終了後の変更をすべての経路で拒否する。履歴は手動で削除するまで保持し、再開できない。利用中リストも手動削除できる（FR-037）。削除は、statusをdeletingにしてから商品を消し、最後にリストを消す。削除後に届いた書き込みはRulesで拒否し、クライアントは未反映として通知する（RISK-09）。画面を通さずに商品を残したままリストを消し、同じIDで作り直した場合は、残った商品へ書き込める（ADR 0011）。購入予定日はリスト名の初期値を作るためだけに使い、保存しない。

`items`: name、nameKey、quantity(1..9)、assigneeUid、purchased(bool)、updatedAt、lastOpId（最後の操作ID。書き込んだ本人のUIDで始める）。文書IDはnameKeyのSHA-256とし、同じリストで正規化後の名前が同じ商品を2件にしない（ADR 0012）。Rulesはnameの正規化を行えないので、nameKeyがnameから正しく作られたかは確かめない。編集時の重複は拒否する。追加時の同名商品は数量を合算し、担当を維持し、購入済みを解除する。合算で9を超える追加は拒否する。追加・合算の再送は、操作IDの文書 `lists/{listId}/ops/{opId}`（itemId、createdAt）で二重に適用しない。取り消しは、商品の最後の操作IDが自分の追加・合算のときだけ行う（ADR 0014）。履歴の商品は、担当者が脱退した後も変更しない。

`SyncOperation`: 操作ID・対象商品・値・状態（送信待ち・確定・拒否・未反映・不明）・理由。端末に記録し、送信はFirestore SDKの送信待ちだけが行う。**操作キューを2系統で並行して送信しない**。結果の決め方と、拒否を通知するまで保持する方法はADR 0016（提案）。記録の置き場所と、認証状態の変化の処理は最初のユースケースで決める。

### 入力規則

- 商品/定番の名称: trim後1〜100文字。購入先/リスト名: trim後1〜50文字。数量: 整数1〜9。
- 名前（呼び名・購入先名・リスト名・定番商品名・リスト商品名）に共通の規則:
  - 前後の空白: JavaScriptの`trim`が除く文字を除く。途中の空白は残す。
  - 空: 前後の空白を除いた後、空、またはUnicodeの`White_Space`・`Default_Ignorable_Code_Point`の文字（ゼロ幅空白など）だけなら、空として拒否する。見える文字と一緒に含まれる場合は受け付け、取り除かない。
  - 文字数: 前後の空白を除いた後の名前を、書記素（`Intl.Segmenter`、ロケールは`ja`）で数える。正規化した後の長さでは数えない。
- 重複用 `nameKey`: NFKC正規化 → 小文字化（`toLowerCase`）→ 前後の空白の除去の順で作る。前後の空白の除去を先にすると、NFKCで先頭に空白が現れる文字（`¨`など）で、正規化を繰り返したときに結果が変わる。ひらがなとカタカナ、`ß`と`SS`などは同一視しない。同一視する例・しない例は`tests/unit/domain/`のテストに書く。
- 購入先名の重複は、前後の空白を除いた名前で比べる（FR-011）。商品名の同一視の規則を、購入先へ自動では適用しない。
- 権限・値域・更新禁止の条件は、すべてサーバーで検証する。競合時は、確定するまでクライアントに成功を表示せず、楽観的な更新は未確定と表示する。

## 5. ユースケース境界

- SignIn / SignOut / DeleteAccount
- CreateGroup / CreateInvitation / RevokeInvitation / JoinByInvitation / LeaveOrRemoveMember / DeleteGroup
- ManageStore（iconKeyを含む） / ManageStaple（usualQtyを含む） / AddListItemFromStaple / SaveListItemAsStaple（FR-036）
- UpdateNickname
- CreateList / ChangeListStore / AddOrMergeItem / RenameItem / ChangeAssignee / TogglePurchased / CloseList / DeleteList（利用中・終了済み、FR-026/037） / CarryOverSelectedUnpurchasedItems / UndoLastAdd（直前の追加・合算の取り消し。範囲は`ui.md` S-12、同時操作との整合はADR 0014）
- ObserveSharedList / QueueOfflineToggle / RetrySync / ResolveRejectedSync

次の処理がSecurity RulesとWebのトランザクションだけで成立するかは、PoCで確かめる（結果は`validation.md`）：購入先の削除の拒否、利用中リストの削除と遅延した書き込みの拒否、参加と取消の競合、脱退時の担当者の再割当、終了直後のすべての書き込みの拒否、削除処理を最後まで完了できること。多数の文書の再割当や大量の削除を、1つのトランザクションで無制限に処理できるとは仮定しない。

## 6. 同期の意味論

- サーバーで確定した状態が正本。Firestore `serverTimestamp` の大小の比較だけを「一意の確定順の証拠」としない。最終状態の一意性と、再送の冪等性を検証する。
- オフラインで必須なのは、**取得済みのリストの閲覧と購入チェックの切替**だけ。新規追加・削除・リストの終了にはオンラインが必要。
- 一時的な失敗は、保持して自動・手動で再試行する。手動の再試行（RetrySync）は、記録から送り直さず、まだ決まっていない記録の照合（ADR 0016）をすぐやり直す。確定的な拒否は成功として扱わず、未反映を通知するまで保持する。
- オンラインでの終了は、他の端末の未同期の状態が不明でも、警告して明示の確認を受ければ実行できる。確定後の更新は拒否する。終了の瞬間と競合する通常の編集・同期の原子的な境界は、PoC-01で検証する。
- Firestoreのトランザクションはオフラインでは失敗する。永続キャッシュの初回設定、リロード、ブラウザの複数タブ、ログアウト後に消去される条件を実機で検証する。
- 最新の状態の表示と、ローカルの操作の表示を区別する。NFR-002の「1秒」は、サーバーとの同期の完了ではなく、端末上の表示の反映の目標。

## 7. 認証・認可・セキュリティ

Googleログインは、モバイル向けにRedirectを第一候補とし、Hostingの認証ドメインとサードパーティストレージの制約を検証する。Authの永続化はLOCALが候補だが、別のアカウントで再ログインしたときのキャッシュの隔離と、再接続時の所属の検証を必須とする。

Security Rulesはdefault denyとする。group内のread/writeでは、membershipとgroupがactiveであることを検証する。管理者の操作はadminUidで判定する。招待された利用者に許すのは、宛先が自分の確認済みのメールアドレスと一致する招待の参照と、その招待による自分の参加（自分をメンバーに加え、自分の`members`・`users`を書き、招待を使用済みにして宛先を消す）だけとする。宛先との一致は、`sign_in_provider`が`google.com`、`email_verified`がtrue、`request.auth.token.email`を小文字にそろえた値がinviteeEmailと等しいことで判定する。宛先と一致しない利用者には、招待の文書を読ませない。宛先を消した後（参加・取消の後）は、管理者だけが読める。ユーザーの自己申告でrole・groupIdを変更できないことを、攻撃テストで確かめる。Rulesの `get` / `getAfter` の呼び出し回数の制限と、オフライン時のルールの再評価を検証する。

PWAのService Workerは静的アセットを主に扱い、認証済みのFirestoreのレスポンスをCache Storageへ明示的に保存しない。端末内の永続データの削除と、権限の失効時の無効化は、保証できるか未確定（RISK-07）。クライアントのFirebase configは秘密鍵ではないが、管理者の秘密鍵とサービスアカウントキーは決して配信しない。App Checkは、濫用のリスクと利用できる条件を比べて検討するが、認可の代わりにはしない。

## 8. 削除・ライフサイクル

- Firestoreの親ドキュメントを削除しても、サブコレクションは消えない。Webクライアントでコレクションの削除を保証できるとは言わない。
- 管理者のグループ削除：削除中のアクセスの遮断、配下の全データの消去、途中で中断した削除の再開と完了を検証する必要がある。Spark+Web-onlyでは、人がいなくても最後まで完了するかは未証明。失敗したときは、人間に改めて承認を求める。
- 一般メンバーの脱退・除外：利用中のリストの担当を残るメンバーへ再割当し、履歴は保存する。サーバーへのアクセスは直ちに拒否し、キャッシュは再接続時に無効化する。
- アプリアカウントの削除：所属を解消した後に通常のデータを削除し、認証によるアクセスを止める。Firebase Authentication側の再認証の要求と、バックアップ・ログの30日以内の消去の**目標**は、RISK-06で検証する。Googleアカウント自体は削除しない。

## 9. 非機能・運用・費用

- Sparkプランを優先する。Blazeへの自動移行とCloud Billingのリンクは行わない。Cloud Functionsの採用には別途承認を受ける。
- Firestoreのreads/writes/deletes、同時監視、Rules内の参照、Hostingの通信量を見積もる。無料枠は無制限ではなく、一般公開後の利用量に足りるとは限らない。Sparkの上限を超えたときにサービスが止まる条件を監視する。
- 性能: 暫定の測定データ（30商品・100商品）、iPhone・Android、各30操作、p95の表示反映<=1秒の目標でPoCを行う。この条件はNFRを正式に改訂するものではない。
- ロギング: 認証情報、メール、招待URL、買い物の商品の具体名を、必要なくログに残さない。エラーコード・相関ID・匿名化した状態を記録することを原則とする。
- データ保持: 履歴は手動で削除するまで保持する。バックアップとログの保持期限は、公式の仕様で確かめる必要がある。

## 10. 品質・リリースゲート

テストは、単体（Domainの例・境界値）、統合（Firestore Emulator・Rulesの許可/拒否）、E2E（主要フロー）、iPhone/Androidの実機（Redirect・PWA・オフライン・キャッシュ）に分ける。PoCのチェックリストは`validation.md`。

**実装着手条件**：安全性に影響する操作は、PoCに合格するか、代替方式が改めて承認されてから着手する。通常のUIや純粋なDomainの試作と、本番の安全性が要る機能の完成とを混同しない。

## 11. 追跡性・未解決事項

| 要件領域（`requirements.md`の節） | 設計箇所        | 技術ゲート                                                                  |
| --------------------------------- | --------------- | --------------------------------------------------------------------------- |
| 3.1 アカウント・グループ          | §4,5,7,8        | PoC-02,04                                                                   |
| 3.2 購入先・定番商品              | §4,5            | 一意性/参照整合性をPoC-01で検証（RISK-08、P01-09・11・12）                  |
| 3.3 買い物リストと商品            | §4,5,6          | PoC-01,04（RISK-09）                                                        |
| 3.4 共有・オフライン・競合・例外  | §6,7            | PoC-01,03                                                                   |
| 4 非機能要件（NFR）               | §7,9,10         | PoC-03,04,05                                                                |
| `acceptance.md`のAC・AC-N         | `validation.md` | 全項目を受け入れテストで確かめる。高リスクの代表的なシナリオはPoCで先に検証 |

- RISKの定義は`requirements.md`第7章、RISKとPoCの対応は`validation.md`のRISK台帳が正本。
- 主要なリスク、代替案、改めて承認を受ける条件は、`validation.md`とADRに記録する。
- 要件の範囲内で具体化した仕様の理由は`adr/0002-spec-details-within-requirements.md`。

## 12. 公式資料（確認日: 2026-11-23）

- Firestore Offline: https://firebase.google.com/docs/firestore/manage-data/enable-offline
- Transactions / getAfter: https://firebase.google.com/docs/firestore/manage-data/transactions
- Rules conditions: https://firebase.google.com/docs/firestore/security/rules-conditions
- Firestore Delete: https://firebase.google.com/docs/firestore/manage-data/delete-data
- Delete collections: https://firebase.google.com/docs/firestore/solutions/delete-collections
- Google login redirect: https://firebase.google.com/docs/auth/web/redirect-best-practices
- Firebase pricing: https://firebase.google.com/pricing
- Spark/Blaze: https://firebase.google.com/docs/projects/billing/firebase-pricing-plans
- Rules String（`lower()`・`trim()`、確認日: 2026-12-05）: https://firebase.google.com/docs/reference/rules/rules.String
- Rules and Auth（`token.email`・`email_verified`、確認日: 2026-12-05）: https://firebase.google.com/docs/rules/rules-and-auth
