import {
  doc,
  type Firestore,
  runTransaction,
  serverTimestamp,
} from "firebase/firestore";
import type { UserRegistry } from "../application/auth-gateway";

export function firestoreUserRegistry(db: Firestore): UserRegistry {
  return {
    register: (uid) =>
      runTransaction(db, async (tx) => {
        const ref = doc(db, "users", uid);
        if ((await tx.get(ref)).exists()) return;
        tx.set(ref, { currentGroupId: null, createdAt: serverTimestamp() });
      }),
  };
}
