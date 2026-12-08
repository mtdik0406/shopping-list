import type { GroupId } from "../domain/group-id";
import type { GroupRoster } from "../domain/group-roster";
import type { Nickname } from "../domain/nickname";
import type { UserUid } from "../domain/user-uid";
import type { Observer, Unsubscribe } from "@/shared/utils/observer";

export interface Member {
  readonly uid: UserUid;
  readonly nickname: Nickname;
}

/** グループの文書。activeInvitationId は最後に作成した招待（ADR 0010）。 */
export interface GroupOverview {
  readonly roster: GroupRoster;
  readonly activeInvitationId: string | null;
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
  observeGroup(
    groupId: GroupId,
    observer: Observer<GroupOverview>,
  ): Unsubscribe;
  /** 自分の呼び名を変える（FR-002・005）。 */
  updateNickname(
    groupId: GroupId,
    uid: UserUid,
    nickname: Nickname,
  ): Promise<void>;
}
