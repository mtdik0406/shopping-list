import type { GroupId } from "../domain/group-id";
import type { Nickname } from "../domain/nickname";
import type { UserUid } from "../domain/user-uid";
import type { Result } from "@/shared/utils/result";

/**
 * 利用者の所属。lost は、所属の印（users.currentGroupId）が残っているのにグループを読めない状態
 * （除外された後・グループの削除が始まった後の相手。ADR 0010・0021）。
 * deleting は、管理者が始めたグループの削除が終わっていない状態（ADR 0021）。
 */
export type Membership =
  | { readonly type: "none" }
  | { readonly type: "member"; readonly groupId: GroupId }
  | { readonly type: "deleting"; readonly groupId: GroupId }
  | { readonly type: "lost" };

/** グループの削除で消える共有データの件数（ui.md S-33）。lists は履歴を含む。 */
export interface GroupContents {
  readonly lists: number;
  readonly staples: number;
  readonly stores: number;
}

/** not-allowed は、許可リスト（allowedCreators）に載っていない利用者が作ろうとしたとき。 */
export type CreateGroupError = {
  readonly code: "already-in-group" | "not-allowed";
};

export interface GroupRepository {
  /** オフラインでも起動できるよう、通じなければ端末のキャッシュから読む。 */
  findMembership(uid: UserUid): Promise<Membership>;
  /** サーバーから読む。キャッシュの古い所属で判定しないよう、通じなければ失敗する。 */
  confirmMembership(uid: UserUid): Promise<Membership>;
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
  countContents(groupId: GroupId): Promise<GroupContents>;
  /**
   * グループの削除の始まり（FR-008）。状態を deleting にして管理者のほかを外し、全員のメンバー文書と
   * 最後に作った招待を1つのトランザクションで消す。始まっていれば何もしない（ADR 0021）。
   */
  startDeletion(groupId: GroupId): Promise<void>;
  /**
   * 削除中のグループの配下を消し、サーバーから読み直して空になったら、グループの文書を削除済みの印にして
   * 管理者の所属の印を消す（ADR 0021）。途中で止まっても、もう一度呼べば続きを消す。
   */
  finishDeletion(groupId: GroupId, adminUid: UserUid): Promise<void>;
}
