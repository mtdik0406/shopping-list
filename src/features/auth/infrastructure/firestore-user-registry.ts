import {
  deleteDoc,
  doc,
  type Firestore,
  getDoc,
  getDocFromServer,
  runTransaction,
  serverTimestamp,
} from "firebase/firestore";
import type { UserRegistry } from "../application/auth-gateway";

export function firestoreUserRegistry(db: Firestore): UserRegistry {
  return {
    async register(uid) {
      const ref = doc(db, "users", uid);
      // トランザクションはオフラインでは失敗するので、登録済みなら読むだけにする。
      // オフラインでは端末のキャッシュを読むので、保存済みのデータで起動できる（FR-030）。
      if ((await getDoc(ref)).exists()) return;
      await runTransaction(db, async (tx) => {
        if ((await tx.get(ref)).exists()) return;
        tx.set(ref, { currentGroupId: null, createdAt: serverTimestamp() });
      });
    },
    async isRegistered(uid) {
      return (await getDocFromServer(doc(db, "users", uid))).exists();
    },

    async remove(uid) {
      await deleteDoc(doc(db, "users", uid));
    },
  };
}
