import {
  collection,
  doc,
  type DocumentReference,
  type DocumentSnapshot,
  type Firestore,
  getDocFromServer,
  getDocsFromServer,
  increment,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
  type Transaction,
  waitForPendingWrites,
  where,
  writeBatch,
} from "firebase/firestore";
import type {
  ListEntry,
  ShoppingListRepository,
} from "../application/shopping-list-repository";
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

const codeOf = (error: unknown): unknown => (error as { code?: unknown }).code;

/**
 * Emulator は、トランザクションで読んだ文書が相手の書き込みで変わった後のコミットに、版の不一致ではなく
 * Rules の拒否を返すことがある。拒否されたら読み直して数回まで試し直す（ADR 0011「影響」）。
 */
async function transact<T>(
  db: Firestore,
  body: (tx: Transaction) => Promise<T>,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await runTransaction(db, body);
    } catch (error) {
      if (codeOf(error) !== "permission-denied" || attempt >= 5) throw error;
      await new Promise((resolve) => setTimeout(resolve, 50 * attempt));
    }
  }
}

/** トランザクションはオフラインでは unavailable で失敗し、送信待ちにならない（ADR 0016）。 */
async function online<T>(
  run: () => Promise<T>,
): Promise<T | ReturnType<typeof offline>> {
  try {
    return await run();
  } catch (error) {
    if (codeOf(error) === "unavailable") return offline();
    throw error;
  }
}

const offline = () => err({ code: "offline" } as const);

// PoC-01 で確かめた分け方（validation.md）。1回の書き込みの Rules の呼び出しが商品の数によらない。
const DELETE_CHUNK = 10;

// オフラインの終了のトランザクションが失敗するまでの時間（validation.md P01-07 の 7〜11 秒）と同じくらいにする。
const PENDING_WRITES_TIMEOUT_MS = 10_000;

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

// 終了の直後はサーバーの時刻が決まっていないので、端末の見積もりを使う。
function closedAtOf(snapshot: DocumentSnapshot): Date | null {
  const value = snapshot.get("closedAt", {
    serverTimestamps: "estimate",
  }) as unknown;
  return value instanceof Timestamp ? value.toDate() : null;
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

function newList(name: string, storeId: StoreId) {
  return {
    name,
    storeId,
    status: "active",
    storeNameAtClose: null,
    closedAt: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    revision: 0,
  };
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
              .flatMap((d): ListEntry[] => {
                const list = toList(d);
                const id = d.id as ListId;
                if (list?.status === "active")
                  return [{ ...list, id, closedAt: null }];
                const closedAt = closedAtOf(d);
                // 終了の時刻がない異常データは、履歴に並べられないので出さない。
                return list && closedAt ? [{ ...list, id, closedAt }] : [];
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
          const closedAt = closedAtOf(snapshot);
          if (closedAt === null) {
            observer.error({
              code: "other",
              cause: new Error(`終了の時刻がない: ${snapshot.ref.path}`),
            });
            return;
          }
          observer.next({ type: "found", list, closedAt });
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
      return batch.commit().then(
        () => ok(undefined),
        (error: unknown) => {
          const code = codeOf(error);
          if (code === "permission-denied" || code === "not-found")
            return err({ code: "rejected" } as const);
          throw error;
        },
      );
    },

    async readServerState(groupId, listId) {
      try {
        const snapshot = await getDocFromServer(listRef(groupId, listId));
        const list = toList(snapshot);
        return list?.status ?? "gone";
      } catch (error) {
        if (codeOf(error) === "permission-denied") return "no-access";
        throw error;
      }
    },

    // トランザクションはオフラインでは失敗するので、作成は送信待ちにならずオンラインでだけ成立する。
    create(groupId, { name, storeId }) {
      const list = doc(lists(groupId));
      const store = storeRef(groupId, storeId);
      return runTransaction(db, async (tx) => {
        if (!(await tx.get(store)).exists())
          return err({ code: "store-not-found" } as const);
        tx.set(list, newList(name, storeId));
        tx.update(store, { revision: increment(1) });
        return ok(list.id as ListId);
      });
    },

    // 商品の作成は、新しいリストと同じ書き込みのときだけ、リストの版を進めずに Rules が許す。
    newListId(groupId) {
      return doc(lists(groupId)).id as ListId;
    },

    async createWithItems(
      groupId,
      sourceListId,
      { id, name, storeId },
      items,
      opId,
    ) {
      const source = listRef(groupId, sourceListId);
      const list = listRef(groupId, id);
      const store = storeRef(groupId, storeId);
      const itemIds = await Promise.all(
        items.map((item) => itemIdOf(item.name)),
      );
      return transact(db, async (tx) => {
        // 応答が届かなかった前の試みが確定していた。
        if ((await tx.get(list)).exists()) return ok(id);
        const status = (await tx.get(source)).get("status") as unknown;
        if (status !== "active" && status !== "closed")
          return err({ code: "source-missing" } as const);
        if (!(await tx.get(store)).exists())
          return err({ code: "store-not-found" } as const);
        tx.set(list, newList(name, storeId));
        tx.update(store, { revision: increment(1) });
        items.forEach((item, i) => {
          tx.set(doc(list, "items", itemIds[i] as string), {
            name: item.name,
            nameKey: toNameKey(item.name),
            quantity: item.quantity,
            assigneeUid: item.assigneeUid,
            purchased: false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
            lastOpId: opId,
          });
        });
        return ok(id);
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

    async close(groupId, listId) {
      const list = listRef(groupId, listId);
      // この端末の送信待ちの購入チェックより先に終了が確定すると、そのチェックが拒否されるので、先に送り終える。
      // オフラインでは終わらないので、時間を区切ってオンラインが要るものとする。
      const flushed = await Promise.race([
        waitForPendingWrites(db).then(() => true),
        new Promise<false>((resolve) =>
          setTimeout(() => {
            resolve(false);
          }, PENDING_WRITES_TIMEOUT_MS),
        ),
      ]);
      if (!flushed) return offline();
      return online(() =>
        transact(db, async (tx) => {
          const current = await tx.get(list);
          if (current.get("status") !== "active")
            return err({ code: "list-not-active" } as const);
          const store = await tx.get(
            storeRef(groupId, current.get("storeId") as StoreId),
          );
          // Rules は購入先の今の名前と等しいことを確かめるので、購入先がないリストは終えられない。
          if (!store.exists()) return err({ code: "store-not-found" } as const);
          tx.update(list, {
            status: "closed",
            storeNameAtClose: store.get("name") as string,
            closedAt: serverTimestamp(),
            revision: increment(1),
            updatedAt: serverTimestamp(),
          });
          return ok(undefined);
        }),
      );
    },

    // 削除中にする書き込みはトランザクションにする。まとめた書き込みだとオフラインで送信待ちになり、
    // 確認した後しばらくしてから削除が始まる。
    async delete(groupId, listId) {
      const list = listRef(groupId, listId);
      const started = await online(() =>
        transact(db, async (tx) => {
          const current = await tx.get(list);
          if (current.exists() && current.get("status") !== "deleting")
            tx.update(list, {
              status: "deleting",
              revision: increment(1),
              updatedAt: serverTimestamp(),
            });
          return ok(undefined);
        }),
      );
      if (!started.ok) return started;
      // 消し終えるまでは待たない。まとめた書き込みはオフラインだと送信待ちのまま終わらない。
      // 止まっても削除中のまま残り、一覧を開いた端末が続ける（ADR 0011）。
      finishDeletingTolerantly(list).catch(() => undefined);
      return ok(undefined);
    },

    async finishPendingDeletions(groupId) {
      const pending = await getDocsFromServer(
        query(lists(groupId), where("status", "==", "deleting")),
      );
      // 1件が失敗しても、ほかのリストは続ける。
      const results = await Promise.allSettled(
        pending.docs.map((list) => finishDeletingTolerantly(list.ref)),
      );
      const failed = results.find((r) => r.status === "rejected");
      if (failed) throw failed.reason;
    },
  };

  // 相手の端末が同時に削除の続きを行い、先に消し終えると、こちらの書き込みは拒否される。
  // リストがもうなければ、消し終えたものとする。
  async function finishDeletingTolerantly(list: DocumentReference) {
    try {
      await finishDeleting(list);
    } catch (error) {
      if (
        codeOf(error) !== "permission-denied" ||
        (await getDocFromServer(list)).exists()
      )
        throw error;
    }
  }

  async function finishDeleting(list: DocumentReference) {
    for (const sub of ["items", "ops"]) {
      const snapshot = await getDocsFromServer(collection(list, sub));
      for (let i = 0; i < snapshot.docs.length; i += DELETE_CHUNK) {
        const batch = writeBatch(db);
        for (const d of snapshot.docs.slice(i, i + DELETE_CHUNK))
          batch.delete(d.ref);
        await batch.commit();
      }
    }
    const batch = writeBatch(db);
    batch.delete(list);
    await batch.commit();
  }
}
