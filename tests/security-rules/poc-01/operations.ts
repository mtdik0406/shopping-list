// PoC-01 のクライアント側の操作。本番の Repository は最初のユースケースで作り、ここでは Rules と組み合わせた成否を確かめる。
import {
  collection,
  doc,
  getDocsFromServer,
  increment,
  query,
  runTransaction,
  serverTimestamp,
  where,
  writeBatch,
  type DocumentReference,
  type Firestore,
  type Transaction,
} from "firebase/firestore";
import { parseName } from "@/shared/domain/name-policy";
import { parseProductName, toNameKey } from "@/shared/domain/product-name";

let retries = 0;
let deniedRetries = 0;
// 繰り返しを並行に行うときは、回ごとに別の端末を使い、端末ごとに数える。
const retriesOf = new WeakMap<Firestore, { retries: number; denied: number }>();

function recordRetry(db: Firestore, denied: boolean) {
  retries++;
  if (denied) deniedRetries++;
  const c = retriesOf.get(db) ?? { retries: 0, denied: 0 };
  c.retries++;
  if (denied) c.denied++;
  retriesOf.set(db, c);
}

/** 前回の呼び出しからのトランザクションの再試行の回数。同時の操作が実際に重なった証拠として記録する。 */
export function takeRetries(): number {
  const count = retries;
  retries = 0;
  return count;
}

/** 指定した端末の、前回の呼び出しからの再試行の回数と、そのうち Rules の拒否を受けて試し直した回数。 */
export function takeRetriesOf(dbs: Firestore[]): {
  retries: number;
  denied: number;
} {
  const total = { retries: 0, denied: 0 };
  for (const db of new Set(dbs)) {
    const c = retriesOf.get(db);
    if (!c) continue;
    total.retries += c.retries;
    total.denied += c.denied;
    retriesOf.delete(db);
  }
  return total;
}

/**
 * Emulator は、トランザクションで読んだ文書が消された・変わった後のコミットに、版の不一致ではなく
 * Rules の拒否を返すことがある（validation.md PoC-01）。拒否されたら読み直して数回まで試し直し、
 * 読み直した状態で操作が成り立たなければ、その理由を返す。
 */
async function transact<T>(
  db: Firestore,
  body: (tx: Transaction) => Promise<T>,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    let tries = 0;
    try {
      return await runTransaction(db, (tx) => {
        if (tries++ > 0) recordRetry(db, false);
        return body(tx);
      });
    } catch (error) {
      if (
        (error as { code?: unknown }).code !== "permission-denied" ||
        attempt >= 5
      )
        throw error;
      recordRetry(db, true);
      await new Promise((resolve) => setTimeout(resolve, 50 * attempt));
    }
  }
}

/** Rules の拒否を受けて試し直した回数。 */
export function takeDeniedRetries(): number {
  const count = deniedRetries;
  deniedRetries = 0;
  return count;
}

/** Rules の `hashing.sha256(...).toHexString()` と同じ大文字の16進。 */
export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  )
    .join("")
    .toUpperCase();
}

/** 操作 ID。`<uid>:` で始め、Rules は書き込んだ本人の ID であることを確かめる。同じ操作を送り直すときは同じ値を使う。 */
export function newOpId(uid: string): string {
  return `${uid}:${crypto.randomUUID()}`;
}

const paths = (groupId: string) => ({
  store: (id: string) => `groups/${groupId}/stores/${id}`,
  storeName: (key: string) => `groups/${groupId}/storeNames/${key}`,
  staple: (id: string) => `groups/${groupId}/staples/${id}`,
  list: (id: string) => `groups/${groupId}/lists/${id}`,
  item: (listId: string, id: string) =>
    `groups/${groupId}/lists/${listId}/items/${id}`,
  op: (listId: string, id: string) =>
    `groups/${groupId}/lists/${listId}/ops/${id}`,
});

function autoId(db: Firestore, path: string): string {
  return doc(collection(db, path)).id;
}

// トランザクションでも版は increment で進める。読んだ値に1を足した値を書くと、読んだ後に版が進んだときに
// Emulator は再試行できる版の不一致ではなく Rules の拒否を返す（validation.md PoC-01）。
function touch(tx: Transaction, ref: DocumentReference) {
  tx.update(ref, { revision: increment(1) });
}

// ---- 購入先（FR-011・012） ----

export type StoreResult =
  | { type: "ok"; storeId: string }
  | { type: "store-duplicate" }
  | { type: "invalid" };

export async function createStore(
  db: Firestore,
  groupId: string,
  input: string,
  iconKey: string | null = null,
): Promise<StoreResult> {
  const name = parseName(input, 50);
  if (!name.ok) return { type: "invalid" };
  const p = paths(groupId);
  const storeId = autoId(db, `groups/${groupId}/stores`);
  const nameRef = doc(db, p.storeName(await sha256Hex(name.value)));
  return transact(db, async (tx) => {
    if ((await tx.get(nameRef)).exists()) return { type: "store-duplicate" };
    tx.set(doc(db, p.store(storeId)), {
      name: name.value,
      iconKey,
      revision: 0,
    });
    tx.set(nameRef, { storeId });
    return { type: "ok", storeId };
  });
}

export async function renameStore(
  db: Firestore,
  groupId: string,
  storeId: string,
  input: string,
): Promise<StoreResult> {
  const name = parseName(input, 50);
  if (!name.ok) return { type: "invalid" };
  const p = paths(groupId);
  const storeRef = doc(db, p.store(storeId));
  const newNameRef = doc(db, p.storeName(await sha256Hex(name.value)));
  return transact(db, async (tx) => {
    const store = await tx.get(storeRef);
    const current = store.get("name") as string;
    if (current === name.value) return { type: "ok", storeId };
    if ((await tx.get(newNameRef)).exists()) return { type: "store-duplicate" };
    tx.update(storeRef, { name: name.value });
    tx.delete(doc(db, p.storeName(await sha256Hex(current))));
    tx.set(newNameRef, { storeId });
    return { type: "ok", storeId };
  });
}

export type DeleteStoreResult = { type: "deleted" } | { type: "store-in-use" };

/**
 * 参照がなければ削除する（FR-012）。購入先の版を読んでから参照を探す。
 * 探した後に参照が増えれば購入先の版が進むので、このトランザクションは失敗して読み直す。
 */
export async function deleteStore(
  db: Firestore,
  groupId: string,
  storeId: string,
  { beforeCommit }: { beforeCommit?: () => Promise<void> } = {},
): Promise<DeleteStoreResult> {
  const p = paths(groupId);
  const storeRef = doc(db, p.store(storeId));
  return transact(db, async (tx) => {
    const store = await tx.get(storeRef);
    const lists = await getDocsFromServer(
      query(
        collection(db, `groups/${groupId}/lists`),
        where("storeId", "==", storeId),
      ),
    );
    const staples = await getDocsFromServer(
      query(
        collection(db, `groups/${groupId}/staples`),
        where("storeId", "==", storeId),
      ),
    );
    if (!lists.empty || !staples.empty) return { type: "store-in-use" };
    await beforeCommit?.();
    tx.delete(storeRef);
    tx.delete(
      doc(db, p.storeName(await sha256Hex(store.get("name") as string))),
    );
    return { type: "deleted" };
  });
}

// ---- 定番（FR-013・036） ----

export interface StapleInput {
  storeId: string;
  name: string;
  usualQty: number;
}

export type StapleResult =
  | { type: "ok"; stapleId: string }
  | { type: "staple-duplicate" }
  | { type: "invalid" };

async function stapleIdOf(storeId: string, nameKey: string) {
  return sha256Hex(`${storeId}/${nameKey}`);
}

export async function createStaple(
  db: Firestore,
  groupId: string,
  input: StapleInput,
): Promise<StapleResult> {
  const name = parseProductName(input.name);
  if (!name.ok) return { type: "invalid" };
  const nameKey = toNameKey(name.value);
  const p = paths(groupId);
  const stapleId = await stapleIdOf(input.storeId, nameKey);
  const stapleRef = doc(db, p.staple(stapleId));
  const storeRef = doc(db, p.store(input.storeId));
  return transact(db, async (tx) => {
    if ((await tx.get(stapleRef)).exists()) return { type: "staple-duplicate" };
    tx.set(stapleRef, {
      storeId: input.storeId,
      name: name.value,
      nameKey,
      usualQty: input.usualQty,
    });
    touch(tx, storeRef);
    return { type: "ok", stapleId };
  });
}

/** 名称変更・購入先変更で正規化後の名前か購入先が変わるときは、新しい ID の文書へ移す。 */
export async function updateStaple(
  db: Firestore,
  groupId: string,
  stapleId: string,
  input: StapleInput,
): Promise<StapleResult> {
  const name = parseProductName(input.name);
  if (!name.ok) return { type: "invalid" };
  const nameKey = toNameKey(name.value);
  const p = paths(groupId);
  const oldRef = doc(db, p.staple(stapleId));
  const newId = await stapleIdOf(input.storeId, nameKey);
  if (newId === stapleId) {
    return transact(db, async (tx) => {
      await tx.get(oldRef);
      tx.update(oldRef, { name: name.value, usualQty: input.usualQty });
      return { type: "ok", stapleId };
    });
  }
  const newRef = doc(db, p.staple(newId));
  const storeRef = doc(db, p.store(input.storeId));
  return transact(db, async (tx) => {
    await tx.get(oldRef);
    if ((await tx.get(newRef)).exists()) return { type: "staple-duplicate" };
    tx.delete(oldRef);
    tx.set(newRef, {
      storeId: input.storeId,
      name: name.value,
      nameKey,
      usualQty: input.usualQty,
    });
    touch(tx, storeRef);
    return { type: "ok", stapleId: newId };
  });
}

// ---- リスト（FR-016・017・025・026・037） ----

export async function createList(
  db: Firestore,
  groupId: string,
  storeId: string,
  name: string,
): Promise<string> {
  const p = paths(groupId);
  const listId = autoId(db, `groups/${groupId}/lists`);
  const storeRef = doc(db, p.store(storeId));
  await transact(db, async (tx) => {
    const store = await tx.get(storeRef);
    if (!store.exists()) throw new Error("store-not-found");
    tx.set(doc(db, p.list(listId)), {
      name,
      storeId,
      status: "active",
      storeNameAtClose: null,
      closedAt: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      revision: 0,
    });
    touch(tx, storeRef);
  });
  return listId;
}

export async function changeListStore(
  db: Firestore,
  groupId: string,
  listId: string,
  storeId: string,
): Promise<ListOpResult> {
  const p = paths(groupId);
  const listRef = doc(db, p.list(listId));
  const storeRef = doc(db, p.store(storeId));
  return transact(db, async (tx) => {
    const list = await tx.get(listRef);
    if (list.get("status") !== "active") return { type: "list-not-active" };
    const store = await tx.get(storeRef);
    if (!store.exists()) throw new Error("store-not-found");
    tx.update(listRef, bump({ storeId }));
    touch(tx, storeRef);
    return { type: "ok", revision: (list.get("revision") as number) + 1 };
  });
}

function bump(extra: Record<string, unknown> = {}) {
  return { ...extra, revision: increment(1), updatedAt: serverTimestamp() };
}

export type ListOpResult =
  { type: "ok"; revision: number } | { type: "list-not-active" };

/** 終了（FR-025・026）。トランザクションなので、オフラインでは成立しない。 */
export async function closeList(
  db: Firestore,
  groupId: string,
  listId: string,
): Promise<ListOpResult> {
  const p = paths(groupId);
  const listRef = doc(db, p.list(listId));
  return transact(db, async (tx) => {
    const list = await tx.get(listRef);
    if (list.get("status") !== "active") return { type: "list-not-active" };
    const store = await tx.get(doc(db, p.store(list.get("storeId") as string)));
    tx.update(
      listRef,
      bump({
        status: "closed",
        storeNameAtClose: store.get("name") as string,
        closedAt: serverTimestamp(),
      }),
    );
    return { type: "ok", revision: (list.get("revision") as number) + 1 };
  });
}

/**
 * 削除（FR-026・037）。状態を deleting にして商品の書き込みを止め、商品と操作 ID を消してからリストを消す。
 * 途中で止まったら、次に開いた端末が deleting のリストの削除を続ける。
 */
export async function deleteList(
  db: Firestore,
  groupId: string,
  listId: string,
  { chunk = 10 } = {},
): Promise<void> {
  const p = paths(groupId);
  const listRef = doc(db, p.list(listId));
  await transact(db, async (tx) => {
    const list = await tx.get(listRef);
    if (!list.exists() || list.get("status") === "deleting") return;
    tx.update(listRef, bump({ status: "deleting" }));
  });
  await finishDeletingList(db, groupId, listId, { chunk });
}

export async function finishDeletingList(
  db: Firestore,
  groupId: string,
  listId: string,
  { chunk = 10 } = {},
): Promise<void> {
  const p = paths(groupId);
  for (const sub of ["items", "ops"]) {
    const snapshot = await getDocsFromServer(
      collection(db, `${p.list(listId)}/${sub}`),
    );
    for (let i = 0; i < snapshot.docs.length; i += chunk) {
      const batch = writeBatch(db);
      for (const d of snapshot.docs.slice(i, i + chunk)) batch.delete(d.ref);
      await batch.commit();
    }
  }
  const batch = writeBatch(db);
  batch.delete(doc(db, p.list(listId)));
  await batch.commit();
}

// ---- 商品（FR-018〜024） ----

export interface ItemInput {
  name: string;
  quantity: number;
  assigneeUid: string;
}

interface ItemSnapshot {
  quantity: number;
  purchased: boolean;
}

export type AddResult =
  | { type: "added"; itemId: string; revision: number }
  | { type: "merged"; itemId: string; revision: number; previous: ItemSnapshot }
  | { type: "already-applied"; itemId: string }
  | { type: "total-exceeds-max"; total: number }
  | { type: "list-not-active" }
  | { type: "invalid" };

export async function itemIdOf(name: string): Promise<string> {
  return sha256Hex(toNameKey(name.trim()));
}

/**
 * 追加・合算（FR-018〜021）。同じ操作 ID の操作が確定済みなら、何もせずに already-applied を返す（P01-06）。
 */
export async function addItem(
  db: Firestore,
  groupId: string,
  listId: string,
  input: ItemInput,
  opId: string,
): Promise<AddResult> {
  const name = parseProductName(input.name);
  if (
    !name.ok ||
    !Number.isInteger(input.quantity) ||
    input.quantity < 1 ||
    input.quantity > 9
  ) {
    return { type: "invalid" };
  }
  const nameKey = toNameKey(name.value);
  const itemId = await sha256Hex(nameKey);
  const p = paths(groupId);
  const listRef = doc(db, p.list(listId));
  const itemRef = doc(db, p.item(listId, itemId));
  const opRef = doc(db, p.op(listId, opId));
  return transact(db, async (tx): Promise<AddResult> => {
    const list = await tx.get(listRef);
    if (list.get("status") !== "active") return { type: "list-not-active" };
    if ((await tx.get(opRef)).exists())
      return { type: "already-applied", itemId };
    const item = await tx.get(itemRef);
    const revision = (list.get("revision") as number) + 1;
    if (item.exists()) {
      const previous = {
        quantity: item.get("quantity") as number,
        purchased: item.get("purchased") as boolean,
      };
      const total = previous.quantity + input.quantity;
      if (total > 9) return { type: "total-exceeds-max", total };
      tx.update(itemRef, {
        quantity: total,
        purchased: false,
        updatedAt: serverTimestamp(),
        lastOpId: opId,
      });
      tx.set(opRef, { itemId, createdAt: serverTimestamp() });
      tx.update(listRef, bump());
      return { type: "merged", itemId, revision, previous };
    }
    tx.set(itemRef, {
      name: name.value,
      nameKey,
      quantity: input.quantity,
      assigneeUid: input.assigneeUid,
      purchased: false,
      updatedAt: serverTimestamp(),
      lastOpId: opId,
    });
    tx.set(opRef, { itemId, createdAt: serverTimestamp() });
    tx.update(listRef, bump());
    return { type: "added", itemId, revision };
  });
}

export type ItemOpResult =
  | { type: "ok"; revision: number; itemId: string }
  | { type: "list-not-active" }
  | { type: "item-not-found" }
  | { type: "item-duplicate" }
  | { type: "changed-by-other" }
  | { type: "invalid" };

/** 購入チェック（FR-024）。オンラインのとき。確定した順はリストの版で分かる。 */
export async function setPurchased(
  db: Firestore,
  groupId: string,
  listId: string,
  itemId: string,
  purchased: boolean,
  opId: string,
): Promise<ItemOpResult> {
  return updateItem(db, groupId, listId, itemId, { purchased }, opId);
}

/**
 * 読まずに書く購入チェック。オフラインでも端末に保留でき、復帰したときに送られる。
 * リストの版はサーバーの値に1を足すので、リストを読まなくても終了・削除との順序が決まる。
 */
export function setPurchasedBlind(
  db: Firestore,
  groupId: string,
  listId: string,
  itemId: string,
  purchased: boolean,
  opId: string,
): Promise<void> {
  const p = paths(groupId);
  const batch = writeBatch(db);
  batch.update(doc(db, p.item(listId, itemId)), {
    purchased,
    updatedAt: serverTimestamp(),
    lastOpId: opId,
  });
  batch.update(doc(db, p.list(listId)), {
    revision: increment(1),
    updatedAt: serverTimestamp(),
  });
  return batch.commit();
}

export async function updateItem(
  db: Firestore,
  groupId: string,
  listId: string,
  itemId: string,
  changes: Partial<{
    quantity: number;
    assigneeUid: string;
    purchased: boolean;
  }>,
  opId: string,
): Promise<ItemOpResult> {
  const p = paths(groupId);
  const listRef = doc(db, p.list(listId));
  const itemRef = doc(db, p.item(listId, itemId));
  return transact(db, async (tx): Promise<ItemOpResult> => {
    const list = await tx.get(listRef);
    if (list.get("status") !== "active") return { type: "list-not-active" };
    const item = await tx.get(itemRef);
    if (!item.exists()) return { type: "item-not-found" };
    tx.update(itemRef, {
      ...changes,
      updatedAt: serverTimestamp(),
      lastOpId: opId,
    });
    tx.update(listRef, bump());
    return {
      type: "ok",
      revision: (list.get("revision") as number) + 1,
      itemId,
    };
  });
}

/** 名称変更（FR-018）。正規化後の名前が変わるときは新しい ID の文書へ移し、既にあれば拒否する。 */
export async function renameItem(
  db: Firestore,
  groupId: string,
  listId: string,
  itemId: string,
  input: string,
  opId: string,
): Promise<ItemOpResult> {
  const name = parseProductName(input);
  if (!name.ok) return { type: "invalid" };
  const nameKey = toNameKey(name.value);
  const newId = await sha256Hex(nameKey);
  const p = paths(groupId);
  const listRef = doc(db, p.list(listId));
  const oldRef = doc(db, p.item(listId, itemId));
  const newRef = doc(db, p.item(listId, newId));
  return transact(db, async (tx): Promise<ItemOpResult> => {
    const list = await tx.get(listRef);
    if (list.get("status") !== "active") return { type: "list-not-active" };
    const item = await tx.get(oldRef);
    if (!item.exists()) return { type: "item-not-found" };
    const revision = (list.get("revision") as number) + 1;
    if (newId === itemId) {
      tx.update(oldRef, {
        name: name.value,
        updatedAt: serverTimestamp(),
        lastOpId: opId,
      });
    } else {
      if ((await tx.get(newRef)).exists()) return { type: "item-duplicate" };
      tx.delete(oldRef);
      tx.set(newRef, {
        ...item.data(),
        name: name.value,
        nameKey,
        updatedAt: serverTimestamp(),
        lastOpId: opId,
      });
    }
    tx.update(listRef, bump());
    return { type: "ok", revision, itemId: newId };
  });
}

/**
 * 自分の直前の追加・合算の取り消し（ui.md S-12）。その商品の最後の操作が自分の追加・合算のときだけ取り消す。
 * 相手が後から変更していれば changed-by-other を返し、相手の変更を残す。
 */
export async function undoAdd(
  db: Firestore,
  groupId: string,
  listId: string,
  added: Extract<AddResult, { type: "added" } | { type: "merged" }>,
  addOpId: string,
  undoOpId: string,
): Promise<ItemOpResult> {
  const p = paths(groupId);
  const listRef = doc(db, p.list(listId));
  const itemRef = doc(db, p.item(listId, added.itemId));
  return transact(db, async (tx): Promise<ItemOpResult> => {
    const list = await tx.get(listRef);
    if (list.get("status") !== "active") return { type: "list-not-active" };
    const item = await tx.get(itemRef);
    if (!item.exists() || item.get("lastOpId") !== addOpId)
      return { type: "changed-by-other" };
    if (added.type === "added") {
      tx.delete(itemRef);
    } else {
      tx.update(itemRef, {
        ...added.previous,
        updatedAt: serverTimestamp(),
        lastOpId: undoOpId,
      });
    }
    tx.update(listRef, bump());
    return {
      type: "ok",
      revision: (list.get("revision") as number) + 1,
      itemId: added.itemId,
    };
  });
}
