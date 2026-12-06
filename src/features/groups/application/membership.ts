import type { GroupRepository } from "./group-repository";
import type { UserUid } from "../domain/user-uid";

/**
 * 除外された後や、グループがなくなった後に残った所属の印を、本人が消す（ADR 0010、architecture.md 第7章）。
 * 印が残ると、グループの作成と参加を Rules が拒否する。
 */
export async function clearLostMembership(
  groups: GroupRepository,
  uid: UserUid,
): Promise<{ readonly type: "none" }> {
  await groups.clearMembership(uid);
  return { type: "none" };
}
