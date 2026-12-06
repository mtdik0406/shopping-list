import {
  collection,
  doc,
  type DocumentReference,
  type DocumentSnapshot,
  type Firestore,
  increment,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  Timestamp,
  type Transaction,
  writeBatch,
} from "firebase/firestore";
import type { ShoppingListRepository } from "../application/shopping-list-repository";
import {
  checkItemRename,
  type ItemId,
  isSameItem,
  type ListItem,
  mergeInto,
} from "../domain/item";
import { isLastOperation, sameOperator } from "../domain/op-id";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { UserUid } from "@/features/groups/domain/user-uid";
import type { StoreId } from "@/features/stores/domain/store";
import type { ActiveList, ClosedList, ListId } from "../domain/list";
import { toObserveError } from "@/shared/firebase/observe-error";
import { toNameKey } from "@/shared/domain/product-name";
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

function toItem(snapshot: DocumentSnapshot): ListItem {
  // 自分の作成がまだ確定していない間は、サーバーの時刻を端末で見積もる。
  const createdAt = snapshot.get("createdAt", {
    serverTimestamps: "estimate",
  }) as Timestamp | undefined;
  return {
    id: snapshot.id as ItemId,
    name: snapshot.get("name") as string,
    quantity: snapshot.get("quantity") as number,
    assigneeUid: snapshot.get("assigneeUid") as UserUid,
    purchased: snapshot.get("purchased") as boolean,
    createdAt: createdAt instanceof Timestamp ? createdAt.toDate() : null,
    lastOpId: snapshot.get("lastOpId") as string,
  };
}

/** 商品の文書 ID は nameKey の SHA-256 の大文字の16進（ADR 0012）。Rules も同じ値を確かめる。 */
async function itemIdOf(name: string): Promise<ItemId> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(toNameKey(name)),
  );
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  )
    .join("")
    .toUpperCase() as ItemId;
}

/**
 * トランザクションで読んだ文書が、コミットの前に相手の書き込みで変わる・消えると、版の不一致ではなく
 * Rules の拒否が返ることがある（validation.md PoC-01 の Emulator の挙動）。読み直して数回まで試し直す。
 */
async function transact<T>(
  db: Firestore,
  body: (tx: Transaction) => Promise<T>,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await runTransaction(db, body);
    } catch (error) {
      if (
        (error as { code?: unknown }).code !== "permission-denied" ||
        attempt >= 5
      )
        throw error;
      await new Promise((resolve) => setTimeout(resolve, 50 * attempt));
    }
  }
}

// 版は読んだ値に1を足さず increment で進める。読んだ後に版が進んだときに、再試行できる失敗にするため。
function bump(tx: Transaction, list: DocumentReference) {
  tx.update(list, { revision: increment(1), updatedAt: serverTimestamp() });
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
          observer.next(snapshot.docs.map(toItem));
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

    async addOrMerge(groupId, listId, item, opId) {
      const list = listRef(groupId, listId);
      const itemId = await itemIdOf(item.name);
      const itemDoc = doc(list, "items", itemId);
      const opDoc = doc(list, "ops", opId);
      return transact(db, async (tx) => {
        if ((await tx.get(list)).get("status") !== "active")
          return err({ code: "list-not-active" } as const);
        if ((await tx.get(opDoc)).exists())
          return ok({ type: "already-applied" } as const);
        const current = await tx.get(itemDoc);
        if (current.exists()) {
          const existing = toItem(current);
          const merged = mergeInto(existing, item.quantity);
          if (!merged.ok) return merged;
          tx.update(itemDoc, {
            ...merged.value,
            updatedAt: serverTimestamp(),
            lastOpId: opId,
          });
          tx.set(opDoc, { itemId, createdAt: serverTimestamp() });
          bump(tx, list);
          return ok({
            type: "merged",
            itemId,
            name: existing.name,
            quantity: merged.value.quantity,
            assigneeUid: existing.assigneeUid,
            previous: {
              quantity: existing.quantity,
              purchased: existing.purchased,
            },
          } as const);
        }
        tx.set(itemDoc, {
          name: item.name,
          nameKey: toNameKey(item.name),
          quantity: item.quantity,
          assigneeUid: item.assigneeUid,
          purchased: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          lastOpId: opId,
        });
        tx.set(opDoc, { itemId, createdAt: serverTimestamp() });
        bump(tx, list);
        return ok({ type: "added", itemId, name: item.name } as const);
      });
    },

    undoAddition(groupId, listId, { itemId, addOpId, previous }, opId) {
      const list = listRef(groupId, listId);
      const itemDoc = doc(list, "items", itemId);
      return transact(db, async (tx) => {
        if ((await tx.get(list)).get("status") !== "active")
          return err({ code: "list-not-active" } as const);
        const current = await tx.get(itemDoc);
        if (!current.exists()) return err({ code: "item-not-found" } as const);
        const lastOpId = current.get("lastOpId") as string;
        if (!isLastOperation(lastOpId, addOpId))
          return err({
            code: sameOperator(lastOpId, addOpId)
              ? "changed-by-self"
              : "changed-by-other",
          } as const);
        if (previous === null) {
          tx.delete(itemDoc);
        } else {
          tx.update(itemDoc, {
            quantity: previous.quantity,
            purchased: previous.purchased,
            updatedAt: serverTimestamp(),
            lastOpId: opId,
          });
        }
        bump(tx, list);
        return ok(undefined);
      });
    },

    async editItem(groupId, listId, expected, edit, opId) {
      const itemId = expected.id;
      const list = listRef(groupId, listId);
      const from = doc(list, "items", itemId);
      const nextId =
        edit.name === undefined ? itemId : await itemIdOf(edit.name);
      const to = doc(list, "items", nextId);
      const values = {
        ...edit,
        updatedAt: serverTimestamp(),
        lastOpId: opId,
      };
      return transact(db, async (tx) => {
        if ((await tx.get(list)).get("status") !== "active")
          return err({ code: "list-not-active" } as const);
        const current = await tx.get(from);
        if (!current.exists()) return err({ code: "item-not-found" } as const);
        if (!isSameItem(toItem(current), expected))
          return err({ code: "item-replaced" } as const);
        if (edit.name === undefined || nextId === itemId) {
          tx.update(from, values);
        } else {
          const target = await tx.get(to);
          const renamed = checkItemRename(
            target.exists() ? [toItem(target)] : [],
            itemId,
            edit.name,
          );
          if (!renamed.ok)
            return err({
              code: "item-duplicate",
              name: target.get("name") as string,
            } as const);
          // 移した商品はこのリストに初めて載った時刻を引き継ぎ、Rules は操作 ID の記録から元の商品を確かめる。
          // 時刻を持たない以前の商品は、移した時刻にする。
          const createdAt = current.get("createdAt") as Timestamp | undefined;
          tx.delete(from);
          tx.set(to, {
            quantity: current.get("quantity") as number,
            assigneeUid: current.get("assigneeUid") as string,
            purchased: current.get("purchased") as boolean,
            ...values,
            nameKey: toNameKey(edit.name),
            createdAt: createdAt ?? serverTimestamp(),
          });
          tx.set(doc(list, "ops", opId), {
            itemId: nextId,
            createdAt: serverTimestamp(),
            movedFrom: itemId,
          });
        }
        bump(tx, list);
        return ok(nextId);
      });
    },

    deleteItem(groupId, listId, expected) {
      const list = listRef(groupId, listId);
      const itemDoc = doc(list, "items", expected.id);
      return transact(db, async (tx) => {
        if ((await tx.get(list)).get("status") !== "active")
          return err({ code: "list-not-active" } as const);
        const current = await tx.get(itemDoc);
        if (!current.exists()) return ok(undefined);
        if (!isSameItem(toItem(current), expected))
          return err({ code: "item-replaced" } as const);
        tx.delete(itemDoc);
        bump(tx, list);
        return ok(undefined);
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
