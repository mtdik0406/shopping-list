import type { GroupId } from "../domain/group-id";
import type { Nickname } from "../domain/nickname";
import type { UserUid } from "../domain/user-uid";
import type { Result } from "@/shared/utils/result";

/**
 * 利用者の所属。lost は、所属の印（users.currentGroupId）が残っているのにグループを読めない状態
 * （除外された後。ADR 0010）。
 */
export type Membership =
  | { readonly type: "none" }
  | { readonly type: "member"; readonly groupId: GroupId }
  | { readonly type: "lost" };

/** not-allowed は、許可リスト（allowedCreators）に載っていない利用者が作ろうとしたとき。 */
export type CreateGroupError = {
  readonly code: "already-in-group" | "not-allowed";
};

export interface GroupRepository {
  findMembership(uid: UserUid): Promise<Membership>;
  clearMembership(uid: UserUid): Promise<void>;
  /** グループ・管理者のメンバー・所属の印を1つのトランザクションで書く（ADR 0010）。 */
  create(
    uid: UserUid,
    nickname: Nickname,
  ): Promise<Result<GroupId, CreateGroupError>>;
  /** 利用中のリストで、その人が担当する商品の数。除外の確認に示す（ui.md S-31）。 */
  countActiveAssignments(groupId: GroupId, uid: UserUid): Promise<number>;
  /**
   * 脱退（本人）・除外（管理者）。利用中のリストの担当を管理者へ付け替え、終了済みのリストは変えない。
   * 本人の脱退では、同じトランザクションで所属の印も消す（FR-007、ADR 0010）。
   */
  removeMember(
    groupId: GroupId,
    actorUid: UserUid,
    targetUid: UserUid,
  ): Promise<void>;
}
