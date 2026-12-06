import type { UserUid } from "@/features/groups/domain/user-uid";
import type { Brand } from "@/shared/utils/brand";

export type OpId = Brand<string, "OpId">;

/** 操作 ID は書き込んだ本人の UID で始める。Rules も確かめる（ADR 0014）。 */
export function newOpId(uid: UserUid, unique: string): OpId {
  return `${uid}:${unique}` as OpId;
}

/** 操作 ID の UID の部分。同じ人の操作かを見分ける。 */
export function sameOperator(a: string, b: OpId): boolean {
  return a.split(":")[0] === b.split(":")[0];
}

/** 取り消せるのは、商品の最後の操作がその追加・合算のときだけ（ADR 0014）。 */
export function isLastOperation(
  lastOpId: string | undefined,
  opId: OpId,
): boolean {
  return lastOpId === opId;
}
