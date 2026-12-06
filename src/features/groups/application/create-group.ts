import type { CreateGroupError, GroupRepository } from "./group-repository";
import type { GroupId } from "../domain/group-id";
import { parseNickname } from "../domain/nickname";
import type { UserUid } from "../domain/user-uid";
import type { NameError } from "@/shared/domain/name-policy";
import type { Result } from "@/shared/utils/result";

/** グループを作成し、作成者が管理者になる（FR-002）。 */
export async function createGroup(
  groups: GroupRepository,
  uid: UserUid,
  nicknameInput: string,
): Promise<Result<GroupId, NameError | CreateGroupError>> {
  const nickname = parseNickname(nicknameInput);
  if (!nickname.ok) return nickname;
  return groups.create(uid, nickname.value);
}
