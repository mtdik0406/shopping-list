import { FirebaseError } from "firebase/app";
import {
  collection,
  doc,
  type DocumentReference,
  type Firestore,
  getDoc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
  where,
} from "firebase/firestore";
import type { GroupRepository } from "../application/group-repository";
import type { GroupId } from "../domain/group-id";
import type { UserUid } from "../domain/user-uid";
import { err, ok } from "@/shared/utils/result";

// 操作 ID は書き込んだ本人の UID で始める（ADR 0014。firestore.rules の ownOpId）。
function opIdOf(uid: UserUid): string {
  return `${uid}:${crypto.randomUUID()}`;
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
        if (
          error instanceof FirebaseError &&
          error.code === "permission-denied"
        )
          return { type: "lost" };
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
        if (
          !(error instanceof FirebaseError) ||
          error.code !== "permission-denied"
        )
          throw error;
        // 所属済みは読んだ印で先に返し、印が変われば SDK が読み直すので、拒否は許可リストにいないとき。
        return err({ code: "not-allowed" } as const);
      }
    },

    async countActiveAssignments(groupId, uid) {
      const lists = await getDocs(
        query(
          collection(db, "groups", groupId, "lists"),
          where("status", "==", "active"),
        ),
      );
      const counts = await Promise.all(
        lists.docs.map(
          async (list) =>
            (
              await getDocs(
                query(
                  collection(list.ref, "items"),
                  where("assigneeUid", "==", uid),
                ),
              )
            ).size,
        ),
      );
      return counts.reduce((sum, n) => sum + n, 0);
    },

    removeMember(groupId, actorUid, targetUid) {
      const groupRef = doc(db, "groups", groupId);
      return runTransaction(db, async (tx) => {
        const group = await tx.get(groupRef);
        const memberUids = group.get("memberUids") as UserUid[];
        // 別の端末で先に脱退・除外が成立していれば、書くことはない。
        if (!memberUids.includes(targetUid)) return;
        const adminUid = group.get("adminUid") as UserUid;
        // トランザクションはクエリを読めないので、商品はクエリで集めてから1件ずつ読み直す（ADR 0010）。
        const lists = await getDocs(
          query(collection(groupRef, "lists"), where("status", "==", "active")),
        );
        const changes: {
          list: DocumentReference;
          revision: number;
          items: DocumentReference[];
        }[] = [];
        for (const list of lists.docs) {
          // 同時に終了したリストの商品の担当を書き換えないよう、リストも読み直す。
          const current = await tx.get(list.ref);
          if (current.get("status") !== "active") continue;
          const assigned = await getDocs(
            query(
              collection(list.ref, "items"),
              where("assigneeUid", "==", targetUid),
            ),
          );
          const items: DocumentReference[] = [];
          for (const item of assigned.docs) {
            // クエリの後に担当が変わった商品は付け替えない。
            const latest = await tx.get(item.ref);
            if (latest.get("assigneeUid") === targetUid) items.push(item.ref);
          }
          if (items.length > 0)
            changes.push({
              list: list.ref,
              revision: current.get("revision") as number,
              items,
            });
        }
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
