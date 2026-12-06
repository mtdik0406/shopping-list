import type { UserUid } from "./user-uid";

/** 所属の正本は groups.memberUids（ADR 0010）。 */
export function isGroupMember(
  memberUids: readonly UserUid[],
  uid: UserUid,
): boolean {
  return memberUids.includes(uid);
}
