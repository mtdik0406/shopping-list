import type {
  AuthGateway,
  Reauthentication,
  UserRegistry,
} from "./auth-gateway";
import type { UserUid } from "@/features/groups/domain/user-uid";

/**
 * アカウントの削除（FR-009）。ログインし直した後に呼ぶ。利用者の文書、Authentication のアカウントの順に消す
 * （ADR 0021）。所属の印が残っていれば、利用者の文書の削除を Rules が拒否し、何も消さない。
 * Authentication のアカウントを消せなければ、利用者を登録し直して、起動したときと同じ状態に戻してから投げる。
 * 登録し直せずに利用者の文書がないまま残っても、もう一度呼べば続きを消せる。
 */
export async function deleteAccount(
  auth: AuthGateway,
  users: UserRegistry,
  uid: UserUid,
): Promise<void> {
  // 前の試みが利用者の文書を消した後に止まっていれば、残った Authentication のアカウントを消す。
  if (await users.isRegistered(uid)) await users.remove(uid);
  try {
    await auth.deleteCurrentUser();
  } catch (error) {
    await users.register(uid);
    throw error;
  }
}

/** ログインし直して戻ったときにすること。確認ダイアログを経てログインし直しているので、続けて削除する。 */
export function stepAfterReauthentication(
  result: Reauthentication,
): "delete" | "notify-failed" | "none" {
  switch (result) {
    case "succeeded":
      return "delete";
    case "failed":
      return "notify-failed";
    case "none":
      return "none";
  }
}
