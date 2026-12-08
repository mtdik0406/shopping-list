import type { UserUid } from "@/features/groups/domain/user-uid";

interface SignedInUser {
  readonly uid: UserUid;
  /** Google アカウントの表示名。呼び名の初期値に使う（FR-002）。 */
  readonly displayName: string | null;
  /** Google アカウントのメールアドレス。自分を招待の宛先にしないために使う（FR-004）。 */
  readonly email: string | null;
}

/** signInFailed は、Google のログインから戻ったが、ログインできなかったこと。 */
export type AuthState =
  | { readonly type: "signed-in"; readonly user: SignedInUser }
  | { readonly type: "signed-out"; readonly signInFailed: boolean };

/** アカウントの削除の前の本人の確認（Google の画面から戻った結果）。none は確認から戻っていない。 */
export type Reauthentication = "none" | "succeeded" | "failed";

export interface AuthGateway {
  /** 起動時のログインの状態。Google から戻った直後なら、その結果を待ってから返す。 */
  currentState(): Promise<AuthState>;
  /** Google のログインの画面へ移る。戻ると、アプリは最初から起動し直す。 */
  signInWithGoogle(): Promise<void>;
  /**
   * 端末に保存した共有データを消してログアウトする（ui.md S-36）。
   * 失敗しても Firestore は止まっているので、成否にかかわらずアプリを読み込み直す。
   */
  signOut(): Promise<void>;
  /** アカウントの削除の前に、Google の画面でログインし直す（FR-009）。戻ると、アプリは最初から起動し直す。 */
  reauthenticate(): Promise<void>;
  /** 起動したときの currentState が受け取った本人の確認の結果。1回だけ返し、次からは none。 */
  takeReauthentication(): Reauthentication;
  /** Authentication のアカウントを削除する（FR-009）。ログインし直した直後でないと拒否される。 */
  deleteCurrentUser(): Promise<void>;
}

export interface UserRegistry {
  /** アプリの利用者として登録する。登録済みなら何もしない（FR-001）。 */
  register(uid: UserUid): Promise<void>;
  /** サーバーに利用者の文書があるか。オフラインでは失敗する。 */
  isRegistered(uid: UserUid): Promise<boolean>;
  /** 利用者の文書を消す。所属の印がない本人だけが消せ、ない文書の削除は拒否される（FR-009、ADR 0021）。 */
  remove(uid: UserUid): Promise<void>;
}
