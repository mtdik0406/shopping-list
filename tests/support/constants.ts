import { INVITATION_LIFETIME_MS } from "@/features/invitations/domain/invitation";

// validation.md「実施方法」：CI では10回。記録したときの回数は validation.md の結果に書く。
export const REPEAT = Number(process.env.POC_REPEAT ?? "10");

const HOUR = 60 * 60 * 1000;

/** 招待の有効期間（FR-004）。 */
export const INVITATION_TTL = INVITATION_LIFETIME_MS;

/** 期限が切れた招待の作成からの経過時間。通信の遅れで期限の内側に入らないよう、期限より十分に長くする。 */
export const EXPIRED_AGE = INVITATION_TTL + HOUR;

/** sha256 の16進と同じ64文字だが、16進ではないので、どの名前のハッシュとも一致しない文書 ID。 */
export const NON_HASH_ID = "Z".repeat(64);
