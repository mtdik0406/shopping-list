import { collection, type Firestore, onSnapshot } from "firebase/firestore";
import type { StoreCatalog } from "../application/store-catalog";
import type { StoreId, StoreName, StoreOption } from "../domain/store";

export function firestoreStoreCatalog(db: Firestore): StoreCatalog {
  return {
    observeAll(groupId, observer) {
      return onSnapshot(
        collection(db, "groups", groupId, "stores"),
        (snapshot) => {
          const stores = snapshot.docs.map((d): StoreOption => ({
            id: d.id as StoreId,
            name: d.get("name") as StoreName,
            iconKey: d.get("iconKey") as string | null,
          }));
          observer.next(
            stores.sort((a, b) => a.name.localeCompare(b.name, "ja")),
          );
        },
        (error) => {
          observer.error(error);
        },
      );
    },
  };
}
