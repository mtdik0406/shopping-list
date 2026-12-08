import type { AuthGateway, UserRegistry } from "./auth-gateway";
import type { UserUid } from "@/features/groups/domain/user-uid";

/**
 * アカウントの削除（FR-009）。ログインし直した後に呼ぶ。利用者の文書、Authentication のアカウントの順に消す
 * （ADR 0021）。所属の印が残っていれば、利用者の文書の削除を Rules が拒否し、何も消さない。
 */
export async function deleteAccount(
  auth: AuthGateway,
  users: UserRegistry,
  uid: UserUid,
): Promise<void> {
  await users.remove(uid);
  await auth.deleteCurrentUser();
}
