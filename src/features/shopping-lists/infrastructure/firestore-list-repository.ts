import {
  collection,
  doc,
  type DocumentSnapshot,
  type Firestore,
  increment,
  onSnapshot,
  runTransaction,
  serverTimestamp,
} from "firebase/firestore";
import type { ListEntry, ListRepository } from "../application/list-repository";
import type { ListId } from "../domain/list";
import type { StoreId } from "@/features/stores/domain/store";
import { err, ok } from "@/shared/utils/result";

function toEntry(snapshot: DocumentSnapshot): ListEntry | undefined {
  const name = snapshot.get("name") as string;
  const storeId = snapshot.get("storeId") as StoreId;
  const id = snapshot.id as ListId;
  switch (snapshot.get("status") as string) {
    case "active":
      return { id, name, storeId, status: "active" };
    case "closed":
      return {
        id,
        name,
        storeId,
        status: "closed",
        storeNameAtClose: snapshot.get("storeNameAtClose") as string,
      };
    default:
      return undefined;
  }
}

// 作成直後はサーバーの時刻が決まっていないので、端末の見積もりで並べる。
function createdAtMillis(snapshot: DocumentSnapshot): number {
  const value = snapshot.get("createdAt", { serverTimestamps: "estimate" }) as
    { toMillis(): number } | null | undefined;
  return value?.toMillis() ?? 0;
}

export function firestoreListRepository(db: Firestore): ListRepository {
  const lists = (groupId: string) => collection(db, "groups", groupId, "lists");
  const store = (groupId: string, storeId: string) =>
    doc(db, "groups", groupId, "stores", storeId);

  return {
    observeAll(groupId, observer) {
      return onSnapshot(
        lists(groupId),
        (snapshot) => {
          observer.next(
            [...snapshot.docs]
              .sort((a, b) => createdAtMillis(b) - createdAtMillis(a))
              .flatMap((d) => toEntry(d) ?? []),
          );
        },
        (error) => {
          observer.error(error);
        },
      );
    },

    observePurchases(groupId, listId, observer) {
      return onSnapshot(
        collection(lists(groupId), listId, "items"),
        (snapshot) => {
          observer.next(
            snapshot.docs.map((d) => ({
              purchased: d.get("purchased") as boolean,
            })),
          );
        },
        (error) => {
          observer.error(error);
        },
      );
    },

    // トランザクションはオフラインでは失敗するので、作成は送信待ちにならずオンラインでだけ成立する。
    create(groupId, { name, storeId }) {
      const listRef = doc(lists(groupId));
      const storeRef = store(groupId, storeId);
      return runTransaction(db, async (tx) => {
        if (!(await tx.get(storeRef)).exists())
          return err({ code: "store-not-found" } as const);
        tx.set(listRef, {
          name,
          storeId,
          status: "active",
          storeNameAtClose: null,
          closedAt: null,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          revision: 0,
        });
        tx.update(storeRef, { revision: increment(1) });
        return ok(listRef.id as ListId);
      });
    },

    changeStore(groupId, listId, storeId) {
      const listRef = doc(lists(groupId), listId);
      const storeRef = store(groupId, storeId);
      return runTransaction(db, async (tx) => {
        const list = await tx.get(listRef);
        if (list.get("status") !== "active")
          return err({ code: "list-not-active" } as const);
        if (!(await tx.get(storeRef)).exists())
          return err({ code: "store-not-found" } as const);
        if (list.get("storeId") === storeId) return ok(undefined);
        tx.update(listRef, {
          storeId,
          revision: increment(1),
          updatedAt: serverTimestamp(),
        });
        tx.update(storeRef, { revision: increment(1) });
        return ok(undefined);
      });
    },
  };
}
