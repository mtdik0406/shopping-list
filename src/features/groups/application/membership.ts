import type { GroupRepository, Membership } from "./group-repository";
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

/**
 * 読み直した所属がなく、この端末にグループの内容が残っていれば消す（ui.md S-35）。
 * 別の端末でグループの削除を終えた後に、この端末が開く・再接続したときなど。
 * hadGroup は、メモリ上の所属が member・deleting だったこと、または起動時に端末の記録が残っていたこと。
 */
export function shouldForgetGroupData(
  next: Membership,
  hadGroup: boolean,
): boolean {
  return next.type === "none" && hadGroup;
}

/** メモリ上の所属が、グループの内容を端末に残しうる状態か。 */
export function holdsGroupData(membership: Membership): boolean {
  return membership.type === "member" || membership.type === "deleting";
}
