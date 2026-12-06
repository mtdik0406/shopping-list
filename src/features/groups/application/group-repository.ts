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
}
