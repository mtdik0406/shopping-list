import type { GroupRepository, Membership } from "./group-repository";
import type { UserUid } from "../domain/user-uid";

export type ResolvedMembership = Exclude<Membership, { type: "lost" }>;

/**
 * 起動時の所属。除外された後に残った所属の印は、本人がここで消す（ADR 0010）。
 * 印が残ると、グループの作成と参加を Rules が拒否する。
 */
export async function resolveMembership(
  groups: GroupRepository,
  uid: UserUid,
): Promise<ResolvedMembership> {
  const membership = await groups.findMembership(uid);
  if (membership.type !== "lost") return membership;
  await groups.clearMembership(uid);
  return { type: "none" };
}
