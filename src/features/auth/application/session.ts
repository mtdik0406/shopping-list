import type { AuthGateway, AuthState, UserRegistry } from "./auth-gateway";

/** 起動時に、ログイン済みの利用者を確かめ、初回なら登録する（FR-001）。 */
export async function resumeSession(
  auth: AuthGateway,
  users: UserRegistry,
): Promise<AuthState> {
  const state = await auth.currentState();
  if (state.type === "signed-in") await users.register(state.user.uid);
  return state;
}
