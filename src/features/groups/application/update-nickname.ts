import type { MemberDirectory } from "./member-directory";
import type { GroupId } from "../domain/group-id";
import { parseNickname } from "../domain/nickname";
import type { UserUid } from "../domain/user-uid";
import type { NameError } from "@/shared/domain/name-policy";
import { ok, type Result } from "@/shared/utils/result";

/** 呼び名の変更（FR-002・005）。 */
export async function updateNickname(
  members: MemberDirectory,
  groupId: GroupId,
  uid: UserUid,
  input: string,
): Promise<Result<void, NameError>> {
  const nickname = parseNickname(input);
  if (!nickname.ok) return nickname;
  await members.updateNickname(groupId, uid, nickname.value);
  return ok(undefined);
}
