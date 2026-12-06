import type { RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { createHash } from "node:crypto";
import {
  doc,
  increment,
  serverTimestamp,
  writeBatch,
  type Firestore,
} from "firebase/firestore";
import { writeAsAdmin } from "./env";

/** Rules の `hashing.sha256(...).toHexString()` と同じ値。 */
export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex").toUpperCase();
}

export function item(name: string, assigneeUid: string) {
  return {
    name,
    nameKey: name.toLowerCase(),
    quantity: 1,
    assigneeUid,
    purchased: false,
    updatedAt: serverTimestamp(),
    lastOpId: `${assigneeUid}:seed`,
  };
}

/** 購入先 S と、利用中のリスト L と商品 x を置く。 */
export async function seedList(env: RulesTestEnvironment, groupId: string) {
  await writeAsAdmin(env, `groups/${groupId}/stores/S`, {
    name: "S",
    iconKey: null,
    revision: 0,
  });
  await writeAsAdmin(env, `groups/${groupId}/lists/L`, {
    name: "L",
    storeId: "S",
    status: "active",
    storeNameAtClose: null,
    closedAt: null,
    revision: 0,
  });
  await writeAsAdmin(env, `groups/${groupId}/lists/L/items/x`, item("x", "A"));
}

/**
 * メンバーなら成立する書き込み（商品の変更・追加、リストの作成・削除の始まり）。
 * メンバーでない利用者には、メンバーの条件だけで拒否されることを確かめるために使う。
 */
export function sharedWrites(db: Firestore, uid: string, groupId: string) {
  const list = doc(db, `groups/${groupId}/lists/L`);
  const touch = { revision: increment(1), updatedAt: serverTimestamp() };
  return {
    updateItem: () => {
      const batch = writeBatch(db);
      batch.update(doc(db, `groups/${groupId}/lists/L/items/x`), {
        purchased: true,
        updatedAt: serverTimestamp(),
        lastOpId: `${uid}:u`,
      });
      batch.update(list, touch);
      return batch.commit();
    },
    createItem: () => {
      const batch = writeBatch(db);
      batch.set(doc(db, `groups/${groupId}/lists/L/items/${sha256Hex("y")}`), {
        ...item("y", "A"),
        lastOpId: `${uid}:c`,
      });
      batch.update(list, touch);
      return batch.commit();
    },
    createList: () => {
      const batch = writeBatch(db);
      batch.set(doc(db, `groups/${groupId}/lists/${"M".repeat(20)}`), {
        name: "M",
        storeId: "S",
        status: "active",
        storeNameAtClose: null,
        closedAt: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        revision: 0,
      });
      batch.update(doc(db, `groups/${groupId}/stores/S`), {
        revision: increment(1),
      });
      return batch.commit();
    },
    startDeletingList: () => {
      const batch = writeBatch(db);
      batch.update(list, { ...touch, status: "deleting" });
      return batch.commit();
    },
  };
}
