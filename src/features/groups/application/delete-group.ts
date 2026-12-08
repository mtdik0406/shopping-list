import type { GroupRepository, Membership } from "./group-repository";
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

/** S-33 を開いたときの段階。削除中なら、確認せずに続きを消す（ADR 0021、ui.md 3.3）。 */
export function groupDeletionStage(
  membership: Membership,
): "confirm" | "continue" {
  return membership.type === "deleting" ? "continue" : "confirm";
}

/**
 * 削除が失敗した後に、読み直した所属から進み具合を決める。所属の印がなければ、別の端末が先に消し終えている。
 * member なら始まりが確定していない。
 */
export function deletionProgressAfterFailure(
  membership: Membership,
): "finished" | "not-started" | "unfinished" {
  switch (membership.type) {
    case "none":
      return "finished";
    case "member":
      return "not-started";
    case "deleting":
    case "lost":
      return "unfinished";
  }
}
