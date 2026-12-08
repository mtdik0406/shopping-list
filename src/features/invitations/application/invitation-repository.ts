import type {
  Invitation,
  InvitationForInvitee,
  InvitationId,
  InviteeEmail,
} from "../domain/invitation";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { Nickname } from "@/features/groups/domain/nickname";
import type { UserUid } from "@/features/groups/domain/user-uid";
import type { Observer, Unsubscribe } from "@/shared/utils/observer";
import type { Result } from "@/shared/utils/result";

export type CreateInvitationError =
  { readonly code: "invitation-exists" } | { readonly code: "group-full" };

export type CreatedInvitation = Pick<Invitation, "id" | "createdAt">;

type RevokeInvitationError = { readonly code: "not-active" };

export type JoinError =
  /** ほかのグループに所属している（FR-002・005）。 */
  | { readonly code: "already-in-group" }
  /** 宛先と一致しない、期限切れ・使用済み・取り消した招待、または2人のグループ（FR-004〜006）。 */
  | { readonly code: "unavailable" };

/** 招待の作成・取消・参加（ADR 0010）。 */
export interface InvitationRepository {
  /** 管理者が読む。文書がなければ null。 */
  observe(
    groupId: GroupId,
    invitationId: InvitationId,
    observer: Observer<Invitation | null>,
  ): Unsubscribe;
  /**
   * グループの activeInvitationId と招待を1つのトランザクションで書く。期限が切れた前の招待の宛先も消す（FR-006）。
   * サーバーの時刻で前の招待がまだ有効なら invitation-exists。作成時刻はサーバーの時刻。
   */
  create(
    groupId: GroupId,
    inviteeEmail: InviteeEmail,
  ): Promise<Result<CreatedInvitation, CreateInvitationError>>;
  /** 指定した招待だけを取り消し、宛先を消す（FR-004・006）。 */
  revoke(
    groupId: GroupId,
    invitationId: InvitationId,
  ): Promise<Result<void, RevokeInvitationError>>;
  /** 期限が切れた招待の宛先を消す。サーバーの時刻で期限内なら Rules が拒否し、still-valid を返す（FR-006）。 */
  eraseExpiredInvitee(
    groupId: GroupId,
    invitationId: InvitationId,
  ): Promise<Result<void, { readonly code: "still-valid" }>>;
  /** 宛先の本人として招待を読む。読めなければ unreadable（FR-005）。 */
  readForInvitee(
    groupId: GroupId,
    invitationId: InvitationId,
  ): Promise<InvitationForInvitee>;
  /**
   * 宛先の本人が、グループへの追加・メンバー・所属の印・招待の使用済みを1つのトランザクションで書く（ADR 0010）。
   * 招待のグループに既に所属していれば already-member。
   */
  join(
    uid: UserUid,
    groupId: GroupId,
    invitationId: InvitationId,
    nickname: Nickname,
  ): Promise<Result<"joined" | "already-member", JoinError>>;
}
