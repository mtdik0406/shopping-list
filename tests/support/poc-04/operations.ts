// PoC-04 のクライアント側の操作。本番の Repository は画面を作るときに作り、ここでは Rules と組み合わせた成否を確かめる。
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocsFromServer,
  writeBatch,
  type Firestore,
  type Timestamp,
} from "firebase/firestore";
import { INVITATION_TTL } from "../constants";
import { paths, userPath } from "../firestore/paths";
import { finishDeletingList, transact } from "../poc-01/operations";
import { clearMembership } from "../poc-02/operations";

/**
 * グループの削除の始まり（FR-008）。状態を deleting にし、管理者のほかのメンバーを外して、招待の宛先を消す。
 * トランザクションなので、オフラインでは成立しない。参加と重なれば、参加が先なら読み直してその参加者も外す。
 */
export async function startGroupDeletion(db: Firestore, groupId: string) {
  const p = paths(groupId);
  const groupRef = doc(db, p.group);
  await transact(db, async (tx) => {
    const group = await tx.get(groupRef);
    if (group.get("status") === "deleting") return;
    const adminUid = group.get("adminUid") as string;
    const invitationId = group.get("activeInvitationId") as string | null;
    if (invitationId !== null) {
      const invitationRef = doc(db, p.invitation(invitationId));
      const invitation = await tx.get(invitationRef);
      if (invitation.get("inviteeEmail") !== undefined) {
        const expired =
          (invitation.get("createdAt") as Timestamp).toMillis() +
            INVITATION_TTL <=
          Date.now();
        tx.update(invitationRef, {
          inviteeEmail: deleteField(),
          ...(expired ? {} : { status: "revoked" }),
        });
      }
    }
    for (const uid of group.get("memberUids") as string[]) {
      if (uid !== adminUid) tx.delete(doc(db, p.member(uid)));
    }
    tx.update(groupRef, { status: "deleting", memberUids: [adminUid] });
  });
}

/**
 * 削除中のグループの配下を消し、最後にグループの文書と管理者の所属の印を消す。
 * 配下が空になったことは Rules で確かめられないので、空になるまで読み直す。
 * リストは商品・操作 ID を先に消す（親を先に消すと、親のないサブコレクションが探せなくなる）。
 */
export async function finishGroupDeletion(
  db: Firestore,
  uid: string,
  groupId: string,
  { chunk = 10 } = {},
) {
  const p = paths(groupId);
  const collections = [
    p.members,
    p.invitations,
    p.stores,
    p.storeNames,
    p.staples,
  ];
  for (;;) {
    const lists = await getDocsFromServer(collection(db, p.lists));
    for (const list of lists.docs)
      await finishDeletingList(db, groupId, list.id, { chunk });
    let found = lists.size;
    for (const path of collections) {
      const snapshot = await getDocsFromServer(collection(db, path));
      found += snapshot.size;
      for (let i = 0; i < snapshot.docs.length; i += chunk) {
        const batch = writeBatch(db);
        for (const d of snapshot.docs.slice(i, i + chunk)) batch.delete(d.ref);
        await batch.commit();
      }
    }
    if (found === 0) break;
  }
  await deleteDoc(doc(db, p.group));
  await clearMembership(db, uid);
}

export async function deleteGroup(db: Firestore, uid: string, groupId: string) {
  await startGroupDeletion(db, groupId);
  await finishGroupDeletion(db, uid, groupId);
}

/**
 * 起動したときの続き（ui.md 3.3）。所属の印が指すグループが削除中なら、管理者は続きを消す。
 * グループを読めなければ（削除を終えた・外された）、所属の印を消す。
 */
export async function resumeGroupDeletion(db: Firestore, uid: string) {
  const groupId = (await getDoc(doc(db, userPath(uid)))).get(
    "currentGroupId",
  ) as string | null;
  if (groupId === null) return;
  const group = await getDoc(doc(db, paths(groupId).group)).catch(() => null);
  if (group === null) {
    await clearMembership(db, uid);
    return;
  }
  if (group.get("status") === "deleting")
    await finishGroupDeletion(db, uid, groupId);
}

/** アカウントの削除のうち Firestore の部分（FR-009）。呼び名は脱退・グループの削除で消えている。 */
export async function deleteUserData(db: Firestore, uid: string) {
  await deleteDoc(doc(db, userPath(uid)));
}
