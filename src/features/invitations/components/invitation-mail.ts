import { formatExpiry } from "./expiry";

/** 招待メールを開く mailto の URL。件名・本文に期限とリンクを入れる（FR-004）。 */
export function invitationMailto(
  email: string,
  invitationUrl: string,
  expiresAt: Date,
): string {
  const subject = "買い物リストへの招待";
  const body = `次のリンクから参加してください（${formatExpiry(expiresAt)}まで）\n${invitationUrl}`;
  return `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
