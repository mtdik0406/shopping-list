import type { UserUid } from "@/features/groups/domain/user-uid";

/** 買い物画面で表示中の担当。 */
export type AssigneeView =
  { readonly type: "all" } | { readonly type: "member"; readonly uid: UserUid };

export type AssigneeLabel =
  | { readonly type: "self" }
  | { readonly type: "partner"; readonly nickname: string }
  | { readonly type: "former" };

export interface Member {
  readonly uid: UserUid;
  readonly nickname: string;
}

/** 商品を追加するときの担当の初期値（FR-022）。 */
export function defaultAssignee(
  view: AssigneeView,
  viewerUid: UserUid,
): UserUid {
  return view.type === "all" ? viewerUid : view.uid;
}

/** 担当の表し方（ui.md 第4章）。 */
export function labelAssignee(
  assigneeUid: UserUid,
  viewerUid: UserUid,
  members: readonly Member[],
): AssigneeLabel {
  const member = members.find((m) => m.uid === assigneeUid);
  if (!member) return { type: "former" };
  return member.uid === viewerUid
    ? { type: "self" }
    : { type: "partner", nickname: member.nickname };
}
