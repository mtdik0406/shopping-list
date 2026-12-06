import {
  type Auth,
  getRedirectResult,
  GoogleAuthProvider,
  signInWithRedirect,
} from "firebase/auth";
import type { AuthGateway, AuthState } from "../application/auth-gateway";
import type { UserUid } from "@/features/groups/domain/user-uid";

export function firebaseAuthGateway(auth: Auth): AuthGateway {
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
            user: { uid: user.uid as UserUid, displayName: user.displayName },
          }
        : { type: "signed-out", signInFailed };
    },
    signInWithGoogle: () => signInWithRedirect(auth, new GoogleAuthProvider()),
  };
}
