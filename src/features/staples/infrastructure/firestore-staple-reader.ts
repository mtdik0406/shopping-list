import {
  collection,
  type DocumentSnapshot,
  type Firestore,
  onSnapshot,
  query,
  where,
} from "firebase/firestore";
import type { StapleEntry, StapleReader } from "../application/staple-reader";
import type { StapleId } from "../domain/staple";
import type { UsualQuantity } from "../domain/usual-quantity";
import type { StoreId } from "@/features/stores/domain/store";
import type { ProductName } from "@/shared/domain/product-name";
import { toObserveError } from "@/shared/firebase/observe-error";

function toStaple(snapshot: DocumentSnapshot): StapleEntry {
  return {
    id: snapshot.id as StapleId,
    storeId: snapshot.get("storeId") as StoreId,
    name: snapshot.get("name") as ProductName,
    usualQty: snapshot.get("usualQty") as UsualQuantity,
  };
}

export function firestoreStapleReader(db: Firestore): StapleReader {
  return {
    observeByStore(groupId, storeId, observer) {
      return onSnapshot(
        query(
          collection(db, "groups", groupId, "staples"),
          where("storeId", "==", storeId),
        ),
        (snapshot) => {
          observer.next(
            snapshot.docs
              .map(toStaple)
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
