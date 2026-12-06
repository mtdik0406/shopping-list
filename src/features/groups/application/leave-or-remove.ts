import type { GroupRepository } from "./group-repository";
import type { GroupId } from "../domain/group-id";
import {
  canLeaveGroup,
  type GroupRoster,
  removableMember,
} from "../domain/group-roster";
import type { UserUid } from "../domain/user-uid";
import { err, ok, type Result } from "@/shared/utils/result";

export type LeaveOrRemoveError = { readonly code: "not-allowed" };

/** 一般メンバーの脱退（FR-007）。 */
export async function leaveGroup(
  groups: GroupRepository,
  groupId: GroupId,
  roster: GroupRoster,
  viewerUid: UserUid,
): Promise<Result<void, LeaveOrRemoveError>> {
  if (!canLeaveGroup(roster, viewerUid)) return err({ code: "not-allowed" });
  await groups.removeMember(groupId, viewerUid, viewerUid);
  return ok(undefined);
}

/** 管理者による一般メンバーの除外（FR-007・010）。 */
export async function removeMember(
  groups: GroupRepository,
  groupId: GroupId,
  roster: GroupRoster,
  viewerUid: UserUid,
  targetUid: UserUid,
): Promise<Result<void, LeaveOrRemoveError>> {
  if (removableMember(roster, viewerUid) !== targetUid)
    return err({ code: "not-allowed" });
  await groups.removeMember(groupId, viewerUid, targetUid);
  return ok(undefined);
}
