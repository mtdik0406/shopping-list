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
}
