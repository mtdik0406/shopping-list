import type { GroupId } from "@/features/groups/domain/group-id";
import {
  type GroupRoster,
  isGroupFull,
} from "@/features/groups/domain/group-roster";
import type { Brand } from "@/shared/utils/brand";
import { err, ok, type Result } from "@/shared/utils/result";

/** 招待の文書 ID。URL のトークンを兼ねる（ADR 0010）。 */
export type InvitationId = Brand<string, "InvitationId">;

/** 前後の空白を除いて小文字にそろえた宛先（architecture.md 第4章）。 */
export type InviteeEmail = Brand<string, "InviteeEmail">;

export type InviteeEmailError =
  | { readonly code: "email-empty" }
  | { readonly code: "email-invalid" }
  | { readonly code: "email-too-long"; readonly max: number }
  | { readonly code: "email-own" };

const MAX_EMAIL_LENGTH = 254;
// Rules と同じ形（firestore.rules の招待の作成）。
const EMAIL_SHAPE = /^[^@\s]+@[^@\s]+$/u;

function normalizeEmail(input: string): string {
  return input.trim().toLowerCase();
}

/** FR-004：宛先は空でない、メールアドレスの形の254文字以内で、管理者自身のアドレスではない。 */
export function parseInviteeEmail(
  input: string,
  ownEmail: string | null,
): Result<InviteeEmail, InviteeEmailError> {
  const email = normalizeEmail(input);
  if (email === "") return err({ code: "email-empty" });
  // ASCII 以外の文字の数え方は Rules と一致するか確かめていない（ADR 0010）。
  if (email.length > MAX_EMAIL_LENGTH)
    return err({ code: "email-too-long", max: MAX_EMAIL_LENGTH });
  if (!EMAIL_SHAPE.test(email)) return err({ code: "email-invalid" });
  if (ownEmail !== null && email === normalizeEmail(ownEmail))
    return err({ code: "email-own" });
  return ok(email as InviteeEmail);
}

export const INVITATION_LIFETIME_MS = 24 * 60 * 60 * 1000;

/** 作成から24時間。ちょうど24時間で期限切れ（FR-004）。成否はサーバーの時刻で決まり、端末の時刻は表示に使う。 */
export function invitationExpiresAt(createdAt: Date): Date {
  return new Date(createdAt.getTime() + INVITATION_LIFETIME_MS);
}

export function isInvitationUnexpired(createdAt: Date, now: Date): boolean {
  return now.getTime() < invitationExpiresAt(createdAt).getTime();
}

export type InvitationStatus = "active" | "revoked" | "consumed";

/** 管理者が読む招待。宛先は、参加・取消・期限切れの後に消える（FR-006）。 */
export interface Invitation {
  readonly id: InvitationId;
  readonly status: InvitationStatus;
  readonly inviteeEmail: InviteeEmail | null;
  readonly createdAt: Date;
}

/** 宛先があり、active で、期限内の招待。グループに1つだけ持てる（FR-004・FR-006）。 */
export function isInvitationPending(
  invitation: Pick<Invitation, "status" | "inviteeEmail" | "createdAt">,
  now: Date,
): boolean {
  return (
    invitation.status === "active" &&
    invitation.inviteeEmail !== null &&
    isInvitationUnexpired(invitation.createdAt, now)
  );
}

/**
 * S-31 の招待の欄。期限が切れた招待は表示せず、宛先が残っていれば消す（FR-006、ui.md S-31）。
 * グループが2人の間は作成できない（FR-004）。
 */
export type InvitationPanel =
  | { readonly type: "hidden" }
  | { readonly type: "can-invite"; readonly eraseExpired: InvitationId | null }
  | {
      readonly type: "active";
      readonly id: InvitationId;
      readonly inviteeEmail: InviteeEmail;
      readonly expiresAt: Date;
    };

export function invitationPanel(
  roster: GroupRoster,
  invitation: Invitation | null,
  now: Date,
  /** 宛先の消去をサーバーが拒否した（サーバーの時刻では期限内）。端末の時刻が進んでいても有効として示す。 */
  stillValid = false,
): InvitationPanel {
  if (isGroupFull(roster)) return { type: "hidden" };
  if (invitation?.status !== "active" || invitation.inviteeEmail === null)
    return { type: "can-invite", eraseExpired: null };
  const treatAsExpired = !stillValid && !isInvitationPending(invitation, now);
  if (treatAsExpired)
    return { type: "can-invite", eraseExpired: invitation.id };
  return {
    type: "active",
    id: invitation.id,
    inviteeEmail: invitation.inviteeEmail,
    expiresAt: invitationExpiresAt(invitation.createdAt),
  };
}

/**
 * 招待のリンクを開いた利用者の所属。lost は、除外された後に所属の印が残った状態（ADR 0010）。
 * deleting は、管理者が削除を始めたグループの印が、削除を終えるまで残っている状態（ADR 0021）。
 */
export type InviteeMembership =
  | { readonly type: "none" }
  | { readonly type: "lost" }
  | { readonly type: "member" | "deleting"; readonly groupId: GroupId };

/**
 * 招待のリンクを開いたときに、まずすること（FR-005、ui.md 3.3・S-04）。
 * lost は、印が残ると参加を Rules が拒否するので、印を消してから招待を読む。
 */
export function joinStart(
  membership: InviteeMembership,
  groupId: GroupId,
): "open-group" | "other-group" | "clear-lost" | "read-invitation" {
  switch (membership.type) {
    case "member":
    case "deleting":
      return membership.groupId === groupId ? "open-group" : "other-group";
    case "lost":
      return "clear-lost";
    case "none":
      return "read-invitation";
  }
}

/**
 * 宛先の本人が読んだ招待。宛先と一致しない利用者と、宛先を消した後（参加・取消の後）は読めない（architecture.md 第7章）。
 */
export type InvitationForInvitee =
  | {
      readonly type: "readable";
      readonly status: InvitationStatus;
      readonly createdAt: Date;
    }
  | { readonly type: "unreadable" };

export type JoinScreen =
  | { readonly type: "joinable"; readonly expiresAt: Date }
  | {
      readonly type: "unavailable";
      readonly reason: "expired" | "other-group" | "unreadable";
    };

/** S-03・S-04。宛先とグループの内容は示さない（FR-005）。 */
export function joinScreen(
  invitation: InvitationForInvitee,
  now: Date,
): JoinScreen {
  if (invitation.type === "unreadable" || invitation.status !== "active")
    return { type: "unavailable", reason: "unreadable" };
  const expired = !isInvitationUnexpired(invitation.createdAt, now);
  if (expired) return { type: "unavailable", reason: "expired" };
  return {
    type: "joinable",
    expiresAt: invitationExpiresAt(invitation.createdAt),
  };
}
