import {
  collection,
  type DocumentSnapshot,
  type Firestore,
  onSnapshot,
} from "firebase/firestore";
import type { StoreReader } from "../application/store-reader";
import type { StoreId, StoreName, StoreOption } from "../domain/store";
import { toObserveError } from "@/shared/firebase/observe-error";

function toStore(snapshot: DocumentSnapshot): StoreOption {
  return {
    id: snapshot.id as StoreId,
    name: snapshot.get("name") as StoreName,
    iconKey: snapshot.get("iconKey") as string | null,
  };
}

export function firestoreStoreReader(db: Firestore): StoreReader {
  return {
    observeAll(groupId, observer) {
      let answered = false;
      return onSnapshot(
        collection(db, "groups", groupId, "stores"),
        { includeMetadataChanges: true },
        (snapshot) => {
          // キャッシュが空なだけで「購入先がない」と見せないよう、空のときはサーバーが一度応えるまで待つ。
          if (!snapshot.metadata.fromCache) answered = true;
          if (snapshot.empty && !answered) return;
          observer.next(
            snapshot.docs
              .map(toStore)
              .sort((a, b) => a.name.localeCompare(b.name, "ja")),
          );
        },
        (error) => {
          observer.error(toObserveError(error));
        },
      );
    },
  };
}
