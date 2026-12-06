import { FirebaseError } from "firebase/app";
import {
  collection,
  doc,
  type Firestore,
  getDoc,
  runTransaction,
  serverTimestamp,
  updateDoc,
} from "firebase/firestore";
import type { GroupRepository } from "../application/group-repository";
import type { GroupId } from "../domain/group-id";
import { err, ok } from "@/shared/utils/result";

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
        // 拒否の理由は返らないので、所属済みかを印を読み直して見分ける。
        const user = await getDoc(userRef);
        return err({
          code:
            user.get("currentGroupId") === null
              ? "not-allowed"
              : "already-in-group",
        } as const);
      }
    },
  };
}
