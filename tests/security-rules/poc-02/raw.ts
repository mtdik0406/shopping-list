// 画面を通さない直接の書き込み。招待を読まずに書くので、拒否が読み取りではなく書き込みの Rules によることを確かめられる。
import {
  arrayUnion,
  collection,
  deleteField,
  doc,
  serverTimestamp,
  writeBatch,
  type Firestore,
} from "firebase/firestore";

export interface RawJoinOptions {
  /** 書かない文書。参加の4つの書き込みが互いに縛られていることを確かめる。 */
  skip?: "group" | "member" | "user" | "invitation";
  /** 招待の宛先を残す。 */
  keepEmail?: boolean;
  /** 使用済みにした時刻。既定はサーバーの時刻。 */
  consumedAt?: unknown;
  /** メンバー文書に足す項目。 */
  memberExtra?: Record<string, unknown>;
  /** グループに加える UID。既定は書き込む本人。 */
  joiningUid?: string;
  /** 参加の後の memberUids を、追加ではなくこの値で上書きする。 */
  memberUids?: string[];
}

export function rawJoin(
  db: Firestore,
  uid: string,
  groupId: string,
  invitationId: string,
  options: RawJoinOptions = {},
): Promise<void> {
  const batch = writeBatch(db);
  if (options.skip !== "group") {
    batch.update(doc(db, `groups/${groupId}`), {
      memberUids: options.memberUids ?? arrayUnion(options.joiningUid ?? uid),
      activeInvitationId: null,
    });
  }
  if (options.skip !== "member") {
    batch.set(doc(db, `groups/${groupId}/members/${uid}`), {
      uid,
      role: "member",
      nickname: uid,
      joinedAt: serverTimestamp(),
      invitationId,
      ...options.memberExtra,
    });
  }
  if (options.skip !== "user") {
    batch.update(doc(db, `users/${uid}`), { currentGroupId: groupId });
  }
  if (options.skip !== "invitation") {
    batch.update(doc(db, `groups/${groupId}/invitations/${invitationId}`), {
      status: "consumed",
      consumedAt: options.consumedAt ?? serverTimestamp(),
      ...(options.keepEmail ? {} : { inviteeEmail: deleteField() }),
    });
  }
  return batch.commit();
}

/** 招待の作成を、前の招待の宛先を消さずに直接書く。ID を省くと自動生成の ID にする。 */
export async function rawCreateInvitation(
  db: Firestore,
  groupId: string,
  data: Record<string, unknown>,
  invitationId = doc(collection(db, `groups/${groupId}/invitations`)).id,
): Promise<string> {
  const batch = writeBatch(db);
  batch.set(doc(db, `groups/${groupId}/invitations/${invitationId}`), data);
  batch.update(doc(db, `groups/${groupId}`), {
    activeInvitationId: invitationId,
  });
  await batch.commit();
  return invitationId;
}
