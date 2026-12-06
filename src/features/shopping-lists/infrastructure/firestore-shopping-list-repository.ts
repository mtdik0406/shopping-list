import {
  collection,
  doc,
  type DocumentSnapshot,
  type Firestore,
  increment,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  Timestamp,
  writeBatch,
} from "firebase/firestore";
import type { ShoppingListRepository } from "../application/shopping-list-repository";
import type { ItemId } from "../domain/item";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { UserUid } from "@/features/groups/domain/user-uid";
import type { StoreId } from "@/features/stores/domain/store";
import type { ActiveList, ClosedList, ListId } from "../domain/list";
import { toObserveError } from "@/shared/firebase/observe-error";
import { err, ok } from "@/shared/utils/result";

/** 削除中など、利用中でも終了済みでもないリストは undefined。 */
function toList(
  snapshot: DocumentSnapshot,
): ActiveList | ClosedList | undefined {
  const status = snapshot.get("status") as unknown;
  const name = snapshot.get("name") as string;
  const storeId = snapshot.get("storeId") as StoreId;
  switch (status) {
    case "active":
      return { name, storeId, status };
    case "closed":
      return {
        name,
        storeId,
        status,
        storeNameAtClose: snapshot.get("storeNameAtClose") as string,
      };
    default:
      return undefined;
  }
}

// 作成直後はサーバーの時刻が決まっていないので、端末の見積もりで並べる。
function createdAtMillis(snapshot: DocumentSnapshot): number {
  const value = snapshot.get("createdAt", { serverTimestamps: "estimate" }) as
    Timestamp | null | undefined;
  return value?.toMillis() ?? 0;
}

export function firestoreShoppingListRepository(
  db: Firestore,
): ShoppingListRepository {
  const lists = (groupId: GroupId) =>
    collection(db, "groups", groupId, "lists");
  const listRef = (groupId: GroupId, listId: ListId) =>
    doc(lists(groupId), listId);
  const storeRef = (groupId: GroupId, storeId: StoreId) =>
    doc(db, "groups", groupId, "stores", storeId);

  return {
    observeAll(groupId, observer) {
      let answered = false;
      return onSnapshot(
        lists(groupId),
        { includeMetadataChanges: true },
        (snapshot) => {
          // キャッシュが空なだけで「リストがない」と見せないよう、空のときはサーバーが一度応えるまで待つ。
          if (!snapshot.metadata.fromCache) answered = true;
          if (snapshot.empty && !answered) return;
          observer.next(
            [...snapshot.docs]
              .sort((a, b) => createdAtMillis(b) - createdAtMillis(a))
              .flatMap((d) => {
                const list = toList(d);
                return list ? [{ ...list, id: d.id as ListId }] : [];
              }),
          );
        },
        (error) => {
          observer.error(toObserveError(error));
        },
      );
    },

    observeList(groupId, listId, observer) {
      return onSnapshot(
        listRef(groupId, listId),
        (snapshot) => {
          // 端末のキャッシュにないだけのときは、サーバーの結果を待つ。
          if (!snapshot.exists() && snapshot.metadata.fromCache) return;
          const list = toList(snapshot);
          if (!list) {
            observer.next({ type: "missing" });
            return;
          }
          if (list.status === "active") {
            observer.next({ type: "found", list, closedAt: null });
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
          observer.next({ type: "found", list, closedAt: closedAt.toDate() });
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
        // キャッシュと同じ結果をサーバーが返したときも、応えたことを知るため。
        { includeMetadataChanges: true },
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

    // トランザクションはオフラインでは失敗するので、作成は送信待ちにならずオンラインでだけ成立する。
    create(groupId, { name, storeId }) {
      const list = doc(lists(groupId));
      const store = storeRef(groupId, storeId);
      return runTransaction(db, async (tx) => {
        if (!(await tx.get(store)).exists())
          return err({ code: "store-not-found" } as const);
        tx.set(list, {
          name,
          storeId,
          status: "active",
          storeNameAtClose: null,
          closedAt: null,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          revision: 0,
        });
        tx.update(store, { revision: increment(1) });
        return ok(list.id as ListId);
      });
    },

    changeStore(groupId, listId, storeId) {
      const list = listRef(groupId, listId);
      const store = storeRef(groupId, storeId);
      return runTransaction(db, async (tx) => {
        const current = await tx.get(list);
        if (current.get("status") !== "active")
          return err({ code: "list-not-active" } as const);
        if (!(await tx.get(store)).exists())
          return err({ code: "store-not-found" } as const);
        if (current.get("storeId") === storeId) return ok(undefined);
        tx.update(list, {
          storeId,
          revision: increment(1),
          updatedAt: serverTimestamp(),
        });
        tx.update(store, { revision: increment(1) });
        return ok(undefined);
      });
    },
  };
}
