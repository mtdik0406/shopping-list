import { type NameError, parseName } from "@/shared/domain/name-policy";
import type { Result } from "@/shared/utils/result";

const MAX_NICKNAME_LENGTH = 20;

/** FR-002・FR-005（長さは requirements.md 第5章） */
export function parseNickname(input: string): Result<string, NameError> {
  return parseName(input, MAX_NICKNAME_LENGTH);
}
