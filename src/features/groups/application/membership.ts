import type { GroupRepository, Membership } from "./group-repository";
import type { LaunchClearing } from "../domain/device-group-data";
import type { UserUid } from "../domain/user-uid";

/**
 * 除外された後や、グループがなくなった後に残った所属の印を、本人が消す（ADR 0010、architecture.md 第7章）。
 * 印が残ると、グループの作成と参加を Rules が拒否する。
 */
export async function clearLostMembership(
  groups: GroupRepository,
  uid: UserUid,
): Promise<{ readonly type: "none" }> {
  await groups.clearMembership(uid);
  return { type: "none" };
}

/**
 * 端末の Firestore の永続キャッシュと、S-35 で伝えるチェックの数。
 * キャッシュは Firestore を使い始める前でなければ消せないので、頼みを残して読み込み直し、次の起動で消す。
 */
export interface DeviceCache {
  /** グループの内容をキャッシュに残しうる状態になったことを、消すまで覚える。 */
  markHoldingGroupData(): void;
  holdsGroupData(): boolean;
  /** 次の起動で消すよう覚える。覚えられなければ false で、読み込み直しても消えない。 */
  requestClear(): boolean;
  /** 起動して Firestore を使う前に呼ぶ。消せなければ、頼みは残して次の起動で消し直す。 */
  clearIfRequested(): Promise<LaunchClearing>;
  /** 所属がなくなって反映されなかったチェックの数を足す。キャッシュを消しても残す（ui.md S-35）。 */
  addLostChecks(count: number): void;
  lostChecks(): number;
  /** S-35 を離れるときに消す。 */
  forgetLostChecks(): void;
}

/** メモリ上の所属が、グループの内容を端末に残しうる状態か。 */
export function holdsGroupData(membership: Membership): boolean {
  return membership.type === "member" || membership.type === "deleting";
}
