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
}

export interface UserRegistry {
  /** アプリの利用者として登録する。登録済みなら何もしない（FR-001）。 */
  register(uid: UserUid): Promise<void>;
}
