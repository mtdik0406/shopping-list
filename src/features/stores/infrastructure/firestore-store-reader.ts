import { doc, type Firestore, onSnapshot } from "firebase/firestore";
import type { StoreReader } from "../application/store-reader";
import { toObserveError } from "@/shared/firebase/observe-error";

export function firestoreStoreReader(db: Firestore): StoreReader {
  return {
    observeStore(groupId, storeId, observer) {
      return onSnapshot(
        doc(db, "groups", groupId, "stores", storeId),
        (snapshot) => {
          observer.next(
            snapshot.exists()
              ? {
                  name: snapshot.get("name") as string,
                  iconKey: snapshot.get("iconKey") as string | null,
                }
              : null,
          );
        },
        (error) => {
          observer.error(toObserveError(error));
        },
      );
    },
  };
}
