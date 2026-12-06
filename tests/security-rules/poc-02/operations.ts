// PoC-02 のクライアント側の操作。本番の Repository は最初のユースケースで作り、ここでは Rules と組み合わせた成否を確かめる。
import {
  arrayUnion,
  collection,
  deleteField,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type DocumentReference,
  type Firestore,
  type Transaction,
} from "firebase/firestore";

let retries = 0;

/** 前回の呼び出しからのトランザクションの再試行の回数。同時の操作が実際に重なった証拠として記録する。 */
export function takeRetries(): number {
  const count = retries;
  retries = 0;
  return count;
}

function counted<T>(
  body: (tx: Transaction) => Promise<T>,
): (tx: Transaction) => Promise<T> {
  let attempt = 0;
  return (tx) => {
    if (attempt++ > 0) retries++;
    return body(tx);
  };
}

export async function registerUser(db: Firestore, uid: string) {
  await setDoc(doc(db, `users/${uid}`), {
    currentGroupId: null,
    createdAt: serverTimestamp(),
  });
}

export async function createGroup(
  db: Firestore,
  uid: string,
  nickname: string,
  { clientChecks = true } = {},
): Promise<string> {
  const groupRef = doc(collection(db, "groups"));
  await runTransaction(
    db,
    counted(async (tx) => {
      const user = await tx.get(doc(db, `users/${uid}`));
      if (clientChecks && user.get("currentGroupId") !== null)
        throw new Error("already-in-group");
      tx.set(groupRef, {
        adminUid: uid,
        memberUids: [uid],
        activeInvitationId: null,
        status: "active",
        createdAt: serverTimestamp(),
      });
      tx.set(doc(db, `groups/${groupRef.id}/members/${uid}`), {
        uid,
        role: "admin",
        nickname,
        joinedAt: serverTimestamp(),
        invitationId: null,
      });
      tx.update(doc(db, `users/${uid}`), { currentGroupId: groupRef.id });
    }),
  );
  return groupRef.id;
}

/** 宛先の入力をそろえる（architecture.md 第4章）。 */
function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * 招待の作成。招待文書の ID を URL のトークンにする。
 * 前の招待に宛先が残っていれば、同じ書き込みで消す（期限切れの場合だけ Rules が認める）。
 */
export async function createInvitation(
  db: Firestore,
  groupId: string,
  inviteeEmail: string,
): Promise<string> {
  const groupRef = doc(db, `groups/${groupId}`);
  const invitationRef = doc(collection(db, `groups/${groupId}/invitations`));
  await runTransaction(
    db,
    counted(async (tx) => {
      const group = await tx.get(groupRef);
      const current = group.get("activeInvitationId") as string | null;
      if (current !== null) {
        const currentRef = doc(db, `groups/${groupId}/invitations/${current}`);
        const previous = await tx.get(currentRef);
        if (previous.get("inviteeEmail") !== undefined) {
          tx.update(currentRef, { inviteeEmail: deleteField() });
        }
      }
      tx.set(invitationRef, {
        inviteeEmail: normalizeEmail(inviteeEmail),
        createdAt: serverTimestamp(),
        status: "active",
      });
      tx.update(groupRef, { activeInvitationId: invitationRef.id });
    }),
  );
  return invitationRef.id;
}

/** 取消。表示していた招待だけを取り消し、宛先を消す（FR-004・FR-006）。 */
export async function revokeInvitation(
  db: Firestore,
  groupId: string,
  invitationId: string,
  { clientChecks = true } = {},
) {
  const invitationRef = doc(
    db,
    `groups/${groupId}/invitations/${invitationId}`,
  );
  await runTransaction(
    db,
    counted(async (tx) => {
      const invitation = await tx.get(invitationRef);
      if (clientChecks && invitation.get("status") !== "active")
        throw new Error("not-active");
      tx.update(invitationRef, {
        status: "revoked",
        inviteeEmail: deleteField(),
      });
    }),
  );
}

/** 期限が切れた招待の宛先を消す（管理者がメンバーの画面を開いたとき。FR-006）。 */
export async function eraseExpiredInvitee(
  db: Firestore,
  groupId: string,
  invitationId: string,
) {
  await updateDoc(doc(db, `groups/${groupId}/invitations/${invitationId}`), {
    inviteeEmail: deleteField(),
  });
}

export type JoinResult = "joined" | "already-member";

/**
 * 招待による参加（FR-005・FR-006）。宛先の本人が1つのトランザクションで、
 * グループへの追加・メンバー文書・所属・招待の使用済みと宛先の削除を書く。
 * 本人はグループの文書を読めないので、競合は招待と本人の users の文書の版で検出する。
 */
export async function joinByInvitation(
  db: Firestore,
  uid: string,
  groupId: string,
  invitationId: string,
  nickname: string,
  { clientChecks = true } = {},
): Promise<JoinResult> {
  const invitationRef = doc(
    db,
    `groups/${groupId}/invitations/${invitationId}`,
  );
  const userRef = doc(db, `users/${uid}`);
  if (clientChecks) await clearStaleMembership(db, uid);
  return runTransaction(
    db,
    counted(async (tx) => {
      const user = await tx.get(userRef);
      if (clientChecks && user.get("currentGroupId") === groupId)
        return "already-member";
      if (clientChecks && user.get("currentGroupId") !== null)
        throw new Error("already-in-group");
      await tx.get(invitationRef);
      tx.update(doc(db, `groups/${groupId}`), {
        memberUids: arrayUnion(uid),
        activeInvitationId: null,
      });
      tx.set(doc(db, `groups/${groupId}/members/${uid}`), {
        uid,
        role: "member",
        nickname,
        joinedAt: serverTimestamp(),
        invitationId,
      });
      tx.update(userRef, { currentGroupId: groupId });
      tx.update(invitationRef, {
        status: "consumed",
        consumedAt: serverTimestamp(),
        inviteeEmail: deleteField(),
      });
      return "joined";
    }),
  );
}

/** 脱退（本人）・除外（管理者）。利用中のリストの担当を管理者へ付け替え、終了済みのリストは変えない（FR-007）。 */
export async function removeMember(
  db: Firestore,
  actorUid: string,
  groupId: string,
  uid: string,
) {
  const groupRef = doc(db, `groups/${groupId}`);
  await runTransaction(
    db,
    counted(async (tx) => {
      const group = await tx.get(groupRef);
      const adminUid = group.get("adminUid") as string;
      const lists = await getDocs(
        query(
          collection(db, `groups/${groupId}/lists`),
          where("status", "==", "active"),
        ),
      );
      const items: DocumentReference[] = [];
      const touched: { ref: DocumentReference; revision: number }[] = [];
      for (const list of lists.docs) {
        // リストが同時に終了したときに、終了済みの商品の担当を書き換えないよう、リストも読み直す。
        const current = await tx.get(list.ref);
        if (current.get("status") !== "active") continue;
        const assigned = await getDocs(
          query(
            collection(db, `${list.ref.path}/items`),
            where("assigneeUid", "==", uid),
          ),
        );
        if (assigned.empty) continue;
        items.push(...assigned.docs.map((d) => d.ref));
        touched.push({
          ref: list.ref,
          revision: current.get("revision") as number,
        });
      }
      for (const ref of items) await tx.get(ref);
      for (const ref of items) {
        tx.update(ref, {
          assigneeUid: adminUid,
          updatedAt: serverTimestamp(),
          lastOpId: `${actorUid}:${crypto.randomUUID()}`,
        });
      }
      // 商品の書き込みはリストの版を進める（ADR 0011）。
      for (const { ref, revision } of touched) {
        tx.update(ref, {
          revision: revision + 1,
          updatedAt: serverTimestamp(),
        });
      }
      tx.delete(doc(db, `groups/${groupId}/members/${uid}`));
      tx.update(groupRef, { memberUids: [adminUid] });
      if (actorUid === uid)
        tx.update(doc(db, `users/${uid}`), { currentGroupId: null });
    }),
  );
}

/**
 * 除外された後に残った所属の印を消す。グループを読めれば所属しているので、そのままにする。
 * 除外の直後に同じグループへ招待し直されたときに、参加済みと誤って判定しないため。
 */
async function clearStaleMembership(db: Firestore, uid: string) {
  const current = (await getDoc(doc(db, `users/${uid}`))).get(
    "currentGroupId",
  ) as string | null;
  if (current === null) return;
  const readable = await getDoc(doc(db, `groups/${current}`)).then(
    () => true,
    () => false,
  );
  if (!readable) await clearMembership(db, uid);
}

/** 除外された利用者が、次に開いたときに所属を消す。 */
export async function clearMembership(db: Firestore, uid: string) {
  await updateDoc(doc(db, `users/${uid}`), { currentGroupId: null });
}
