import { isGroupMember } from "./member-uids";
import type { UserUid } from "./user-uid";

/** グループの人数の上限（FR-003）。 */
export const MAX_GROUP_MEMBERS = 2;

/** 所属の正本（groups.memberUids、管理者が先頭）と管理者（ADR 0010）。 */
export interface GroupRoster {
  readonly adminUid: UserUid;
  readonly memberUids: readonly UserUid[];
}

export function isGroupAdmin(roster: GroupRoster, uid: UserUid): boolean {
  return roster.adminUid === uid && isGroupMember(roster.memberUids, uid);
}

export function isGroupFull(roster: GroupRoster): boolean {
  return roster.memberUids.length >= MAX_GROUP_MEMBERS;
}

/** 管理者が外せる相手。管理者自身は外せない（FR-007・008・010）。 */
export function removableMember(
  roster: GroupRoster,
  viewerUid: UserUid,
): UserUid | undefined {
  if (!isGroupAdmin(roster, viewerUid)) return undefined;
  return roster.memberUids.find((uid) => uid !== roster.adminUid);
}

/** 一般メンバーだけが脱退できる。管理者は脱退できない（FR-007・008）。 */
export function canLeaveGroup(
  roster: GroupRoster,
  viewerUid: UserUid,
): boolean {
  return (
    isGroupMember(roster.memberUids, viewerUid) && roster.adminUid !== viewerUid
  );
}

/** 管理者だけがグループを削除できる（FR-008）。 */
export function canDeleteGroup(
  roster: GroupRoster,
  viewerUid: UserUid,
): boolean {
  return isGroupAdmin(roster, viewerUid);
}

/**
 * アカウントを削除する前に要ること（FR-009）。管理者はグループの削除、一般メンバーは脱退が先になる。
 * roster が undefined なら所属がない。
 */
export type AccountDeletionPrerequisite =
  "delete-group" | "leave-group" | "none";

export function accountDeletionPrerequisite(
  roster: GroupRoster | undefined,
  viewerUid: UserUid,
): AccountDeletionPrerequisite {
  if (roster === undefined) return "none";
  if (isGroupAdmin(roster, viewerUid)) return "delete-group";
  return canLeaveGroup(roster, viewerUid) ? "leave-group" : "none";
}
