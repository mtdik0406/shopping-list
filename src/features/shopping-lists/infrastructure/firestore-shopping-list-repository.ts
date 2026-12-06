import {
  collection,
  doc,
  type Firestore,
  increment,
  onSnapshot,
  serverTimestamp,
  Timestamp,
  writeBatch,
} from "firebase/firestore";
import type { ShoppingListRepository } from "../application/shopping-list-repository";
import type { ItemId } from "../domain/item";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { UserUid } from "@/features/groups/domain/user-uid";
import type { StoreId } from "@/features/stores/domain/store";
import type { ListId } from "../domain/list";
import { toObserveError } from "@/shared/firebase/observe-error";

export function firestoreShoppingListRepository(
  db: Firestore,
): ShoppingListRepository {
  const listRef = (groupId: GroupId, listId: ListId) =>
    doc(db, "groups", groupId, "lists", listId);

  return {
    observeList(groupId, listId, observer) {
      return onSnapshot(
        listRef(groupId, listId),
        (snapshot) => {
          // 端末のキャッシュにないだけのときは、サーバーの結果を待つ。
          if (!snapshot.exists() && snapshot.metadata.fromCache) return;
          const status = snapshot.get("status") as unknown;
          if (status !== "active" && status !== "closed") {
            observer.next({ type: "missing" });
            return;
          }
          const name = snapshot.get("name") as string;
          const storeId = snapshot.get("storeId") as StoreId;
          if (status === "active") {
            observer.next({
              type: "found",
              list: { name, storeId, status },
              closedAt: null,
            });
            return;
          }
          const closedAt = snapshot.get("closedAt", {
            serverTimestamps: "estimate",
          }) as unknown;
          if (!(closedAt instanceof Timestamp)) {
            observer.error({
              code: "other",
              cause: new Error(`終了の時刻がない: ${snapshot.ref.path}`),
            });
            return;
          }
          observer.next({
            type: "found",
            list: {
              name,
              storeId,
              status,
              storeNameAtClose: snapshot.get("storeNameAtClose") as string,
            },
            closedAt: closedAt.toDate(),
          });
        },
        (error) => {
          observer.error(toObserveError(error));
        },
      );
    },

    observeItems(groupId, listId, observer) {
      let answered = false;
      return onSnapshot(
        collection(listRef(groupId, listId), "items"),
        (snapshot) => {
          // キャッシュだけの結果では、商品が欠けていることがあるので、サーバーが一度応えるまで待つ。
          if (snapshot.metadata.fromCache && !answered) return;
          answered = true;
          observer.next(
            snapshot.docs.map((item) => ({
              id: item.id as ItemId,
              name: item.get("name") as string,
              quantity: item.get("quantity") as number,
              assigneeUid: item.get("assigneeUid") as UserUid,
              purchased: item.get("purchased") as boolean,
            })),
          );
        },
        (error) => {
          observer.error(toObserveError(error));
        },
      );
    },

    setPurchased(groupId, listId, itemId, purchased, opId) {
      const list = listRef(groupId, listId);
      const batch = writeBatch(db);
      batch.update(doc(list, "items", itemId), {
        purchased,
        updatedAt: serverTimestamp(),
        lastOpId: opId,
      });
      batch.update(list, {
        revision: increment(1),
        updatedAt: serverTimestamp(),
      });
      return batch.commit();
    },
  };
}
