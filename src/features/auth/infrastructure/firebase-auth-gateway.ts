import {
  type Auth,
  getRedirectResult,
  GoogleAuthProvider,
  signInWithRedirect,
  signOut,
} from "firebase/auth";
import {
  clearIndexedDbPersistence,
  type Firestore,
  terminate,
} from "firebase/firestore";
import type { AuthGateway, AuthState } from "../application/auth-gateway";
import type { UserUid } from "@/features/groups/domain/user-uid";

export function firebaseAuthGateway(auth: Auth, db: Firestore): AuthGateway {
  return {
    async currentState(): Promise<AuthState> {
      const signInFailed = await getRedirectResult(auth).then(
        () => false,
        () => true,
      );
      await auth.authStateReady();
      const user = auth.currentUser;
      return user
        ? {
            type: "signed-in",
            user: {
              uid: user.uid as UserUid,
              displayName: user.displayName,
              email: user.email,
            },
          }
        : { type: "signed-out", signInFailed };
    },
    signInWithGoogle: () => signInWithRedirect(auth, new GoogleAuthProvider()),
    async signOut() {
      // 先に止めて、ログアウトで購読が権限を失ったことを画面に知らせないようにする。
      // 送信待ちの書き込みも消える。terminate の後は Firestore を使えないので、呼び出し側が読み込み直す。
      await terminate(db);
      try {
        // terminate の後にだけ呼べる（公式の資料：clearIndexedDbPersistence）。
        await clearIndexedDbPersistence(db);
      } finally {
        await signOut(auth);
      }
    },
  };
}
