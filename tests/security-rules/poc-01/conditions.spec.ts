// Rules の条件ごとに、その条件だけで拒否される書き込みと、条件を満たして成立する対照を並べる（Issue #60）。
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  increment,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { toNameKey } from "@/shared/domain/product-name";
import { createEnv, writeAsAdmin } from "../poc-02/env";
import {
  addItem,
  createStaple,
  createStore,
  newOpId,
  sha256Hex,
} from "./operations";
import { sharedList, type ListScenario } from "./scenario";

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await createEnv();
});

beforeEach(async () => {
  await env.clearFirestore();
});

afterAll(async () => {
  await env.cleanup();
});

const storePath = (s: ListScenario) =>
  `groups/${s.groupId}/stores/${s.storeId}`;

function newList(name = "L") {
  return {
    name,
    status: "active",
    storeNameAtClose: null,
    closedAt: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    revision: 0,
  };
}

async function newItem(s: ListScenario, name: string) {
  const nameKey = toNameKey(name);
  return {
    id: await sha256Hex(nameKey),
    data: {
      name,
      nameKey,
      quantity: 1,
      assigneeUid: "A",
      purchased: false,
      updatedAt: serverTimestamp(),
      lastOpId: newOpId("A"),
    },
  };
}

describe("引き継ぎ（新しいリストと同じ書き込みで商品を作る）", () => {
  it("新しいリストと同じ書き込みなら、リストの版を進めずに商品を作れる", async () => {
    const s = await sharedList(env);
    const listRef = doc(collection(s.a, `groups/${s.groupId}/lists`));
    const item = await newItem(s, "牛乳");
    const batch = writeBatch(s.a);
    batch.set(listRef, { ...newList(), storeId: s.storeId });
    batch.update(doc(s.a, storePath(s)), { revision: increment(1) });
    batch.set(doc(s.a, `${listRef.path}/items/${item.id}`), item.data);
    await assertSucceeds(batch.commit());
  });

  it("リストを作らずに、ないリストの商品だけを作れない", async () => {
    const s = await sharedList(env);
    const listRef = doc(collection(s.a, `groups/${s.groupId}/lists`));
    const item = await newItem(s, "牛乳");
    await assertFails(
      setDoc(doc(s.a, `${listRef.path}/items/${item.id}`), item.data),
    );
  });

  it("既にあるリストには、版を進めずに商品を作れない", async () => {
    const s = await sharedList(env);
    const item = await newItem(s, "牛乳");
    await assertFails(
      setDoc(
        doc(s.a, `groups/${s.groupId}/lists/${s.listId}/items/${item.id}`),
        item.data,
      ),
    );
  });
});

describe("購入先", () => {
  it("アイコンは許可リストの値か null だけ", async () => {
    const s = await sharedList(env);
    expect((await createStore(s.a, s.groupId, "八百屋", "veg")).type).toBe(
      "ok",
    );
    await assertFails(createStore(s.a, s.groupId, "魚屋", "evil"));
  });

  it("版は1つずつしか進められない", async () => {
    const s = await sharedList(env);
    await assertSucceeds(
      updateDoc(doc(s.a, storePath(s)), { revision: increment(1) }),
    );
    await assertFails(
      updateDoc(doc(s.a, storePath(s)), { revision: increment(2) }),
    );
  });

  it("参照する文書を作るときに、購入先の版を2つ進められない", async () => {
    const s = await sharedList(env);
    for (const [step, expected] of [
      [1, assertSucceeds],
      [2, assertFails],
    ] as const) {
      const batch = writeBatch(s.a);
      batch.set(doc(collection(s.a, `groups/${s.groupId}/lists`)), {
        ...newList(),
        storeId: s.storeId,
      });
      batch.update(doc(s.a, storePath(s)), { revision: increment(step) });
      await expected(batch.commit());
    }
  });
});

describe("購入先名の索引", () => {
  it("既存の名前の索引を、別の購入先に付け替えられない", async () => {
    const s = await sharedList(env);
    const other = await createStore(s.a, s.groupId, "薬局");
    if (other.type !== "ok") throw new Error(other.type);
    const index = doc(
      s.a,
      `groups/${s.groupId}/storeNames/${await sha256Hex("スーパー")}`,
    );
    await assertFails(updateDoc(index, { storeId: other.storeId }));
    await assertFails(setDoc(index, { storeId: other.storeId }));
  });

  it("同じ名前の購入先を作り、既存の索引をそれに付け替えられない", async () => {
    const s = await sharedList(env);
    const storeRef = doc(collection(s.a, `groups/${s.groupId}/stores`));
    const batch = writeBatch(s.a);
    batch.set(storeRef, { name: "スーパー", iconKey: null, revision: 0 });
    batch.set(
      doc(s.a, `groups/${s.groupId}/storeNames/${await sha256Hex("スーパー")}`),
      {
        storeId: storeRef.id,
      },
    );
    await assertFails(batch.commit());
  });
});

describe("定番", () => {
  async function rawStaple(s: ListScenario, name: string, usualQty: number) {
    const nameKey = toNameKey(name);
    const batch = writeBatch(s.a);
    batch.set(
      doc(
        s.a,
        `groups/${s.groupId}/staples/${await sha256Hex(`${s.storeId}/${nameKey}`)}`,
      ),
      { storeId: s.storeId, name, nameKey, usualQty },
    );
    batch.update(doc(s.a, storePath(s)), { revision: increment(1) });
    return batch.commit();
  }

  it("いつもの数量は 1〜9 の整数だけ", async () => {
    const s = await sharedList(env);
    await assertSucceeds(rawStaple(s, "卵", 1));
    await assertSucceeds(rawStaple(s, "米", 9));
    await assertFails(rawStaple(s, "塩", 0));
    await assertFails(rawStaple(s, "酢", 10));
    await assertFails(rawStaple(s, "油", 1.5));
  });

  it("変更で購入先と正規化後の名前は変えられない（新しい文書へ移す）", async () => {
    const s = await sharedList(env);
    const result = await createStaple(s.a, s.groupId, {
      storeId: s.storeId,
      name: "卵",
      usualQty: 1,
    });
    if (result.type !== "ok") throw new Error(result.type);
    const ref = doc(s.a, `groups/${s.groupId}/staples/${result.stapleId}`);
    await assertSucceeds(updateDoc(ref, { name: "卵", usualQty: 2 }));
    await assertFails(updateDoc(ref, { storeId: "other" }));
    await assertFails(updateDoc(ref, { nameKey: "たまご" }));
  });
});

describe("操作 ID の記録", () => {
  it("利用中のリストでは消せない", async () => {
    const s = await sharedList(env);
    const opId = newOpId("A");
    const added = await addItem(
      s.a,
      s.groupId,
      s.listId,
      { name: "牛乳", quantity: 1, assigneeUid: "A" },
      opId,
    );
    expect(added.type).toBe("added");
    await assertFails(
      deleteDoc(doc(s.a, `groups/${s.groupId}/lists/${s.listId}/ops/${opId}`)),
    );
  });
});

describe("グループの状態", () => {
  it("グループが active でなければ、メンバーでも読めない", async () => {
    const s = await sharedList(env);
    const list = doc(s.b, `groups/${s.groupId}/lists/${s.listId}`);
    await assertSucceeds(getDoc(list));
    await writeAsAdmin(env, `groups/${s.groupId}`, { status: "closed" });
    await assertFails(getDoc(list));
  });
});
