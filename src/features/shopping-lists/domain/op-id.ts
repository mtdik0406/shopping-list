import type { UserUid } from "@/features/groups/domain/user-uid";
import type { Brand } from "@/shared/utils/brand";

export type OpId = Brand<string, "OpId">;

/** 操作 ID は書き込んだ本人の UID で始める。Rules も確かめる（ADR 0014）。 */
export function newOpId(uid: UserUid, unique: string): OpId {
  return `${uid}:${unique}` as OpId;
}
