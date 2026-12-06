import { type NameError, parseName } from "@/shared/domain/name-policy";
import type { Brand } from "@/shared/utils/brand";
import { ok, type Result } from "@/shared/utils/result";

export type Nickname = Brand<string, "Nickname">;

const MAX_NICKNAME_LENGTH = 20;

/** FR-002・FR-005（長さは requirements.md 第5章） */
export function parseNickname(input: string): Result<Nickname, NameError> {
  const name = parseName(input, MAX_NICKNAME_LENGTH);
  return name.ok ? ok(name.value as Nickname) : name;
}
