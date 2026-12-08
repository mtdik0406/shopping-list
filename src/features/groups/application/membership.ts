import type { GroupRepository, Membership } from "./group-repository";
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

/** 端末の Firestore の永続キャッシュ。消すには Firestore を使い始める前でなければならないので、次の起動で消す。 */
export interface DeviceCache {
  /** グループの内容をキャッシュに残しうる状態になったことを、消すまで覚える。 */
  markHoldingGroupData(): void;
  holdsGroupData(): boolean;
  /**
   * 次の起動で消すよう覚える。lostChecks は反映されないチェックの数で、次の起動の S-35 で伝える。
   * 覚えられなければ false。呼んだ後は読み込み直す。
   */
  requestClear(lostChecks: number): boolean;
  /** 起動して Firestore を使う前に呼ぶ。頼まれていて消せなければ、頼みは残して次の起動で消し直す。 */
  clearIfRequested(): Promise<CacheClearing>;
}

/** 起動時の消去。lostChecks は、頼んだときに数えた反映されないチェックの数。 */
export type CacheClearing =
  | { readonly type: "not-requested" }
  | { readonly type: "cleared" | "failed"; readonly lostChecks: number };

/**
 * 読み直した所属がなく、この端末にグループの内容が残っているときの扱い（FR-007、ui.md S-35）。
 * 除外・グループの削除の相手（lost）、自分の脱退・別の端末でのグループの削除の後（none）など。
 * hadGroup は、メモリ上の所属が member・deleting だったこと、または端末にグループの内容を残した記録があること。
 * この起動で消せなかったなら、読み込み直しても同じなので、消せないまま進める（次の起動で消し直す）。
 */
export function groupDataOnDevice(
  next: Membership,
  hadGroup: boolean,
  clearFailed: boolean,
): "keep" | "clear" | "cannot-clear" {
  if (!hadGroup || holdsGroupData(next)) return "keep";
  return clearFailed ? "cannot-clear" : "clear";
}

/** メモリ上の所属が、グループの内容を端末に残しうる状態か。 */
export function holdsGroupData(membership: Membership): boolean {
  return membership.type === "member" || membership.type === "deleting";
}
