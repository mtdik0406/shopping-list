import {
  collection,
  type CollectionReference,
  doc,
  type DocumentReference,
  type DocumentSnapshot,
  type Firestore,
  getCountFromServer,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  query,
  type Query,
  type QueryDocumentSnapshot,
  runTransaction,
  serverTimestamp,
  type Transaction,
  updateDoc,
  waitForPendingWrites,
  where,
  writeBatch,
} from "firebase/firestore";
import type {
  GroupRepository,
  Membership,
} from "../application/group-repository";
import type { GroupId } from "../domain/group-id";
import type { UserUid } from "../domain/user-uid";
import {
  acceptsChanges,
  type ActiveList,
  type ClosedList,
} from "@/features/shopping-lists/domain/list";
import { isPermissionDenied } from "@/shared/firebase/error-code";
import { transact } from "@/shared/firebase/transaction";
import { err, ok } from "@/shared/utils/result";

// 操作 ID は書き込んだ本人の UID で始める（ADR 0014。firestore.rules の ownOpId）。
function opIdOf(uid: UserUid): string {
  return `${uid}:${crypto.randomUUID()}`;
}

interface Assignments {
  readonly list: DocumentReference;
  readonly items: readonly QueryDocumentSnapshot[];
}

/** 利用中のリストの、対象者が担当の商品。FR-007 の件数と、脱退・除外で付け替える範囲を同じ条件にする。 */
async function findAssignments(
  db: Firestore,
  groupId: GroupId,
  uid: UserUid,
): Promise<Assignments[]> {
  const lists = await getDocs(
    query(
      collection(db, "groups", groupId, "lists"),
      where("status", "==", "active"),
    ),
  );
  return Promise.all(
    lists.docs.map(async (list) => ({
      list: list.ref,
      items: (
        await getDocs(
          query(collection(list.ref, "items"), where("assigneeUid", "==", uid)),
        )
      ).docs,
    })),
  );
}

interface Reassignment {
  readonly list: DocumentReference;
  readonly revision: number;
  readonly items: readonly DocumentReference[];
}

// トランザクションはクエリを読めないので、クエリで集めた商品を1件ずつ読み直す（ADR 0010）。
async function collectReassignments(
  tx: Transaction,
  found: readonly Assignments[],
  uid: UserUid,
): Promise<Reassignment[]> {
  const changes: Reassignment[] = [];
  for (const { list, items: assigned } of found) {
    // 同時に終了したリストの商品の担当を書き換えないよう、リストも読み直す。
    const current = await tx.get(list);
    // 削除中などの状態もこの型で読むが、acceptsChanges は active だけを true にするので結果は変わらない。
    const state = current.data() as ActiveList | ClosedList | undefined;
    if (state === undefined || !acceptsChanges(state)) continue;
    const items: DocumentReference[] = [];
    for (const item of assigned) {
      // クエリの後に担当が変わった商品は付け替えない。
      const latest = await tx.get(item.ref);
      if (latest.get("assigneeUid") === uid) items.push(item.ref);
    }
    if (items.length > 0)
      changes.push({
        list,
        revision: current.get("revision") as number,
        items,
      });
  }
  return changes;
}

// 削除の1回の書き込みの文書の数。Rules が文書ごとにグループを読むので、呼び出しの上限に収まると
// 確かめた件数にする（validation.md PoC-04）。
const DELETE_BATCH_SIZE = 10;

// グループの配下のサブコレクション（ADR 0021）。サブコレクションを加えたら、ここにも加える。
// 漏れると、削除済みの印にした後は誰も消せない。リストの下は LIST_SUBCOLLECTIONS。
const GROUP_SUBCOLLECTIONS = [
  "members",
  "invitations",
  "stores",
  "storeNames",
  "staples",
] as const;
const LIST_SUBCOLLECTIONS = ["items", "ops"] as const;

/** サーバーから読み直したコレクションの文書を消し、消した数を返す。 */
async function deleteAll(
  db: Firestore,
  ref: CollectionReference,
): Promise<number> {
  const snapshot = await getDocsFromServer(ref);
  for (let i = 0; i < snapshot.docs.length; i += DELETE_BATCH_SIZE) {
    const batch = writeBatch(db);
    for (const d of snapshot.docs.slice(i, i + DELETE_BATCH_SIZE))
      batch.delete(d.ref);
    await batch.commit();
  }
  return snapshot.size;
}

/**
 * 削除中のグループの配下を1回たどって消し、見つけた文書の数を返す。リストは商品・操作 ID を先に消す
 * （親を先に消すと、親のない商品・操作 ID を探せなくなる。ADR 0021）。
 */
async function sweepGroup(db: Firestore, groupRef: DocumentReference) {
  const lists = await getDocsFromServer(collection(groupRef, "lists"));
  let found = lists.size;
  for (const list of lists.docs) {
    for (const name of LIST_SUBCOLLECTIONS)
      found += await deleteAll(db, collection(list.ref, name));
    const batch = writeBatch(db);
    batch.delete(list.ref);
    await batch.commit();
  }
  for (const name of GROUP_SUBCOLLECTIONS)
    found += await deleteAll(db, collection(groupRef, name));
  return found;
}

export function firestoreGroupRepository(db: Firestore): GroupRepository {
  async function readMembership(
    uid: UserUid,
    read: (ref: DocumentReference) => Promise<DocumentSnapshot>,
  ): Promise<Membership> {
    const user = await read(doc(db, "users", uid));
    const groupId = user.get("currentGroupId") as string | null | undefined;
    if (groupId == null) return { type: "none" };
    // Rules はメンバーと、削除中のグループの管理者にだけグループを読ませる（ADR 0021）。
    let group;
    try {
      group = await read(doc(db, "groups", groupId));
    } catch (error) {
      if (isPermissionDenied(error)) return { type: "lost" };
      throw error;
    }
    return {
      type: group.get("status") === "deleting" ? "deleting" : "member",
      groupId: groupId as GroupId,
    };
  }

  return {
    findMembership(uid) {
      return readMembership(uid, getDoc);
    },

    confirmMembership(uid) {
      return readMembership(uid, getDocFromServer);
    },

    async clearMembership(uid) {
      await updateDoc(doc(db, "users", uid), { currentGroupId: null });
    },

    async create(uid, nickname) {
      const userRef = doc(db, "users", uid);
      const groupRef = doc(collection(db, "groups"));
      try {
        return await runTransaction(db, async (tx) => {
          const user = await tx.get(userRef);
          if (!user.exists()) throw new Error("利用者を登録する前に作成した");
          if (user.get("currentGroupId") !== null)
            return err({ code: "already-in-group" } as const);
          tx.set(groupRef, {
            adminUid: uid,
            memberUids: [uid],
            activeInvitationId: null,
            status: "active",
            createdAt: serverTimestamp(),
          });
          tx.set(doc(groupRef, "members", uid), {
            uid,
            role: "admin",
            nickname,
            joinedAt: serverTimestamp(),
            invitationId: null,
          });
          tx.update(userRef, { currentGroupId: groupRef.id });
          return ok(groupRef.id as GroupId);
        });
      } catch (error) {
        if (!isPermissionDenied(error)) throw error;
        // 所属済みは読んだ印で先に返し、印が変われば SDK が読み直すので、拒否は許可リストにいないとき。
        return err({ code: "not-allowed" } as const);
      }
    },

    async countActiveAssignments(groupId, uid) {
      const found = await findAssignments(db, groupId, uid);
      return found.reduce((sum, { items }) => sum + items.length, 0);
    },

    removeMember(groupId, actorUid, targetUid) {
      const groupRef = doc(db, "groups", groupId);
      return runTransaction(db, async (tx) => {
        const group = await tx.get(groupRef);
        const memberUids = group.get("memberUids") as UserUid[];
        // 別の端末で先に脱退・除外が成立していれば、書くことはない。
        if (!memberUids.includes(targetUid)) return;
        const adminUid = group.get("adminUid") as UserUid;
        const changes = await collectReassignments(
          tx,
          await findAssignments(db, groupId, targetUid),
          targetUid,
        );
        for (const { list, revision, items } of changes) {
          for (const ref of items)
            tx.update(ref, {
              assigneeUid: adminUid,
              updatedAt: serverTimestamp(),
              lastOpId: opIdOf(actorUid),
            });
          // 商品の書き込みはリストの版を進める（ADR 0011）。
          tx.update(list, {
            revision: revision + 1,
            updatedAt: serverTimestamp(),
          });
        }
        tx.delete(doc(groupRef, "members", targetUid));
        tx.update(groupRef, {
          memberUids: memberUids.filter((uid) => uid !== targetUid),
        });
        if (actorUid === targetUid)
          tx.update(doc(db, "users", targetUid), { currentGroupId: null });
      });
    },

    async countContents(groupId) {
      const groupRef = doc(db, "groups", groupId);
      const count = async (q: Query) =>
        (await getCountFromServer(q)).data().count;
      const [lists, staples, stores] = await Promise.all([
        // 削除中のリストは消える途中なので数えない（ADR 0011）。
        count(
          query(
            collection(groupRef, "lists"),
            where("status", "in", ["active", "closed"]),
          ),
        ),
        count(collection(groupRef, "staples")),
        count(collection(groupRef, "stores")),
      ]);
      return { lists, staples, stores };
    },

    async startDeletion(groupId) {
      const groupRef = doc(db, "groups", groupId);
      // 読まずに書く参加と重なると拒否されるので、読み直してその参加者も外す（validation.md PoC-04）。
      await transact(db, async (tx) => {
        const group = await tx.get(groupRef);
        if (group.get("status") !== "active") return;
        const adminUid = group.get("adminUid") as UserUid;
        const invitationId = group.get("activeInvitationId") as string | null;
        if (invitationId !== null)
          tx.delete(doc(groupRef, "invitations", invitationId));
        for (const uid of group.get("memberUids") as UserUid[])
          tx.delete(doc(groupRef, "members", uid));
        tx.update(groupRef, { status: "deleting", memberUids: [adminUid] });
      });
    },

    async finishDeletion(groupId, adminUid) {
      const groupRef = doc(db, "groups", groupId);
      // Rules は配下が空かを確かめられないので、1回たどって何も見つからなくなるまで読み直す（ADR 0021）。
      let found: number;
      do {
        // サーバーから読んでも、送信待ちの書き込み（ほかのタブのものを含む）は結果に反映される。
        // 送信待ちの削除が隠した文書を見落とし、その削除より先に削除済みの印が確定すると消せなくなるので、
        // 送信待ちが確定するのを待ってから読む。
        await waitForPendingWrites(db);
        found = await sweepGroup(db, groupRef);
      } while (found > 0);
      // 送信待ちにすると、端末のキャッシュでは所属の印が消え、確定する前に消し終えたように見える。
      // トランザクションはオフラインでは失敗するので、確定したときだけ消し終えたことになる。
      await runTransaction(db, (tx) => {
        tx.set(groupRef, { status: "deleted", memberUids: [] });
        tx.update(doc(db, "users", adminUid), { currentGroupId: null });
        return Promise.resolve();
      });
    },
  };
}
