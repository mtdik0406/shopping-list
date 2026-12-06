import type { RulesTestEnvironment } from "@firebase/rules-unit-testing";
import {
  doc,
  increment,
  serverTimestamp,
  Timestamp,
  writeBatch,
  type Firestore,
} from "firebase/firestore";
import { setAsAdmin } from "../../support/env";
import {
  bumpList,
  itemDoc,
  listDoc,
  storeDoc,
  storeNameDoc,
} from "../../support/firestore/documents";
import { sha256Hex } from "../../support/firestore/hash";
import { paths, randomAutoId } from "../../support/firestore/paths";

// 共有データの前提は、Rules を外して置く。形は Rules で作れるものにそろえる。

export async function seedStore(
  env: RulesTestEnvironment,
  groupId: string,
  name: string,
): Promise<string> {
  const p = paths(groupId);
  const storeId = randomAutoId();
  await setAsAdmin(env, p.store(storeId), storeDoc(name));
  await setAsAdmin(
    env,
    p.storeName(await sha256Hex(name)),
    storeNameDoc(storeId),
  );
  return storeId;
}

/** closedAs を渡すと、その名前の購入先で終了したリストにする。 */
export async function seedList(
  env: RulesTestEnvironment,
  groupId: string,
  storeId: string,
  { closedAs }: { closedAs?: string } = {},
): Promise<string> {
  const listId = randomAutoId();
  const now = Timestamp.now();
  const closed = closedAs
    ? {
        status: "closed",
        storeNameAtClose: closedAs,
        closedAt: now,
        revision: 1,
      }
    : {};
  await setAsAdmin(env, paths(groupId).list(listId), {
    ...listDoc("L", storeId, now),
    ...closed,
  });
  return listId;
}

/** 商品名をそのまま正規化後の名前にする（小文字の英数字だけを使う）。 */
export async function seedItem(
  env: RulesTestEnvironment,
  groupId: string,
  listId: string,
  name: string,
  assigneeUid: string,
): Promise<string> {
  const itemId = await sha256Hex(name);
  await setAsAdmin(
    env,
    paths(groupId).item(listId, itemId),
    itemDoc(
      { name, nameKey: name, quantity: 1, assigneeUid },
      `${assigneeUid}:seed`,
      Timestamp.now(),
    ),
  );
  return itemId;
}

export interface SharedSeed {
  storeId: string;
  listId: string;
  itemId: string;
}

/** 購入先と、利用中のリストと、A が担当する商品 x を置く。 */
export async function seedSharedList(
  env: RulesTestEnvironment,
  groupId: string,
): Promise<SharedSeed> {
  const storeId = await seedStore(env, groupId, "S");
  const listId = await seedList(env, groupId, storeId);
  const itemId = await seedItem(env, groupId, listId, "x", "A");
  return { storeId, listId, itemId };
}

/**
 * メンバーなら成立する書き込み（商品の変更・追加、リストの作成・削除の始まり）。
 * メンバーでない利用者には、メンバーの条件だけで拒否されることを確かめるために使う。
 */
export function sharedWrites(
  db: Firestore,
  uid: string,
  groupId: string,
  seed: SharedSeed,
) {
  const p = paths(groupId);
  const list = doc(db, p.list(seed.listId));
  return {
    updateItem: () => {
      const batch = writeBatch(db);
      batch.update(doc(db, p.item(seed.listId, seed.itemId)), {
        purchased: true,
        updatedAt: serverTimestamp(),
        lastOpId: `${uid}:u`,
      });
      batch.update(list, bumpList());
      return batch.commit();
    },
    createItem: async () => {
      const batch = writeBatch(db);
      batch.set(
        doc(db, p.item(seed.listId, await sha256Hex("y"))),
        itemDoc(
          { name: "y", nameKey: "y", quantity: 1, assigneeUid: "A" },
          `${uid}:c`,
        ),
      );
      batch.update(list, bumpList());
      return batch.commit();
    },
    createList: () => {
      const batch = writeBatch(db);
      batch.set(doc(db, p.list("M".repeat(20))), listDoc("M", seed.storeId));
      batch.update(doc(db, p.store(seed.storeId)), { revision: increment(1) });
      return batch.commit();
    },
    startDeletingList: () => {
      const batch = writeBatch(db);
      batch.update(list, bumpList({ status: "deleting" }));
      return batch.commit();
    },
  };
}
