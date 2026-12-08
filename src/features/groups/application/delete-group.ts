import type { GroupRepository } from "./group-repository";
import type { GroupId } from "../domain/group-id";
import { canDeleteGroup, type GroupRoster } from "../domain/group-roster";
import type { UserUid } from "../domain/user-uid";
import { err, ok, type Result } from "@/shared/utils/result";

export type DeleteGroupError = { readonly code: "not-allowed" };

/** グループの削除の始まり（FR-008）。管理者だけが始められる。 */
export async function startGroupDeletion(
  groups: GroupRepository,
  groupId: GroupId,
  roster: GroupRoster,
  viewerUid: UserUid,
): Promise<Result<void, DeleteGroupError>> {
  if (!canDeleteGroup(roster, viewerUid)) return err({ code: "not-allowed" });
  await groups.startDeletion(groupId);
  return ok(undefined);
}

/** 始めた削除の続き。止まった後に管理者が開き直したときも呼ぶ（ADR 0021、ui.md 3.3）。 */
export function finishGroupDeletion(
  groups: GroupRepository,
  groupId: GroupId,
  adminUid: UserUid,
): Promise<void> {
  return groups.finishDeletion(groupId, adminUid);
}
