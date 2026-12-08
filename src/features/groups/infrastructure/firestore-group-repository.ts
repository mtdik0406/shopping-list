import {
  collection,
  doc,
  type DocumentReference,
  type Firestore,
  getDoc,
  getDocs,
  query,
  type QueryDocumentSnapshot,
  runTransaction,
  serverTimestamp,
  type Transaction,
  updateDoc,
  where,
} from "firebase/firestore";
import type { GroupRepository } from "../application/group-repository";
import type { GroupId } from "../domain/group-id";
import type { UserUid } from "../domain/user-uid";
import { isPermissionDenied } from "@/shared/firebase/error-code";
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
    if (current.get("status") !== "active") continue;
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

export function firestoreGroupRepository(db: Firestore): GroupRepository {
  return {
    async findMembership(uid) {
      const user = await getDoc(doc(db, "users", uid));
      const groupId = user.get("currentGroupId") as string | null | undefined;
      if (groupId == null) return { type: "none" };
      // Rules はメンバーにだけグループを読ませるので、読めることが所属していることになる。
      try {
        await getDoc(doc(db, "groups", groupId));
      } catch (error) {
        if (isPermissionDenied(error)) return { type: "lost" };
        throw error;
      }
      return { type: "member", groupId: groupId as GroupId };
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
  };
}
