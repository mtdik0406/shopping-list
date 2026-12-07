import type { InvitationRepository, JoinError } from "./invitation-repository";
import type { InvitationId } from "../domain/invitation";
import type { GroupId } from "@/features/groups/domain/group-id";
import { parseNickname } from "@/features/groups/domain/nickname";
import type { UserUid } from "@/features/groups/domain/user-uid";
import type { NameError } from "@/shared/domain/name-policy";
import type { Result } from "@/shared/utils/result";

/** 招待による参加。参加時に呼び名を設定する（FR-005・006）。 */
export async function joinByInvitation(
  invitations: InvitationRepository,
  uid: UserUid,
  groupId: GroupId,
  invitationId: InvitationId,
  nicknameInput: string,
): Promise<Result<"joined" | "already-member", NameError | JoinError>> {
  const nickname = parseNickname(nicknameInput);
  if (!nickname.ok) return nickname;
  return invitations.join(uid, groupId, invitationId, nickname.value);
}
