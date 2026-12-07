import type {
  CreatedInvitation,
  CreateInvitationError,
  InvitationRepository,
} from "./invitation-repository";
import {
  type InviteeEmailError,
  parseInviteeEmail,
} from "../domain/invitation";
import type { GroupId } from "@/features/groups/domain/group-id";
import {
  type GroupRoster,
  isGroupAdmin,
  isGroupFull,
} from "@/features/groups/domain/group-roster";
import type { UserUid } from "@/features/groups/domain/user-uid";
import { err, type Result } from "@/shared/utils/result";

/** 管理者が宛先を指定して招待を作成する。グループが2人の間は作成できない（FR-004・010）。 */
export async function createInvitation(
  invitations: InvitationRepository,
  groupId: GroupId,
  roster: GroupRoster,
  viewer: { readonly uid: UserUid; readonly email: string | null },
  input: string,
): Promise<
  Result<
    CreatedInvitation,
    InviteeEmailError | CreateInvitationError | { readonly code: "not-admin" }
  >
> {
  if (!isGroupAdmin(roster, viewer.uid)) return err({ code: "not-admin" });
  if (isGroupFull(roster)) return err({ code: "group-full" });
  const email = parseInviteeEmail(input, viewer.email);
  if (!email.ok) return email;
  return invitations.create(groupId, email.value);
}
