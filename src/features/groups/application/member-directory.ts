import type { GroupId } from "../domain/group-id";
import type { UserUid } from "../domain/user-uid";
import type { Observer, Unsubscribe } from "@/shared/utils/observer";

export interface Member {
  readonly uid: UserUid;
  readonly nickname: string;
}

/** 所属中のメンバーと呼び名。脱退・除外した人は含まない（ui.md 第4章「以前のメンバー」）。 */
export interface MemberDirectory {
  observeMembers(
    groupId: GroupId,
    observer: Observer<readonly Member[]>,
  ): Unsubscribe;
  /**
   * 所属の正本（groups.memberUids）。除外は必ずこれを書き換えるので、
   * 開いている画面で除外を検知するのに使う（ADR 0010）。
   */
  observeMemberUids(
    groupId: GroupId,
    observer: Observer<readonly UserUid[]>,
  ): Unsubscribe;
}
