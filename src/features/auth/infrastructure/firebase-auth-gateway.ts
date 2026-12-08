import {
  type Auth,
  deleteUser,
  getRedirectResult,
  GoogleAuthProvider,
  reauthenticateWithRedirect,
  signInWithRedirect,
  signOut,
} from "firebase/auth";
import {
  clearIndexedDbPersistence,
  type Firestore,
  terminate,
} from "firebase/firestore";
import type {
  AuthGateway,
  AuthState,
  Reauthentication,
} from "../application/auth-gateway";
import type { UserUid } from "@/features/groups/domain/user-uid";

function signedInUser(auth: Auth) {
  const user = auth.currentUser;
  if (!user) throw new Error("ログインしていない");
  return user;
}

export function firebaseAuthGateway(auth: Auth, db: Firestore): AuthGateway {
  let reauthentication: Reauthentication = "none";
  return {
    async currentState(): Promise<AuthState> {
      // ログインしたまま失敗が返るのは、ログインし直しで別のアカウントを選んだとき（auth/user-mismatch）など。
      const redirect = await getRedirectResult(auth).then(
        (result): Reauthentication =>
          result?.operationType === "reauthenticate" ? "succeeded" : "none",
        (): Reauthentication => "failed",
      );
      await auth.authStateReady();
      const user = auth.currentUser;
      if (user) reauthentication = redirect;
      const signInFailed = redirect === "failed";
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
    reauthenticate: () =>
      reauthenticateWithRedirect(signedInUser(auth), new GoogleAuthProvider()),
    takeReauthentication() {
      const taken = reauthentication;
      reauthentication = "none";
      return taken;
    },
    deleteCurrentUser: () => deleteUser(signedInUser(auth)),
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
