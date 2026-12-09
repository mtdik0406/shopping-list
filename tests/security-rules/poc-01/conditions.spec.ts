// Rules の条件ごとに、その条件だけで拒否される書き込みと、条件を満たして成立する対照を並べる（Issue #60）。
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  increment,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
  type Firestore,
} from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  MAX_USUAL_QUANTITY,
  MIN_USUAL_QUANTITY,
} from "@/features/staples/domain/usual-quantity";
import { toNameKey } from "@/shared/domain/product-name";
import {
  createEnv,
  device,
  mergeAsAdmin,
  readAsAdmin,
  setAsAdmin,
} from "../../support/env";
import {
  bumpList,
  itemDoc,
  listDoc,
  opDoc,
  stapleDoc,
  storeDoc,
  storeNameDoc,
} from "../../support/firestore/documents";
import { sha256Hex } from "../../support/firestore/hash";
import {
  addItem,
  createStaple,
  createStore,
  newOpId,
  renameItem,
  setPurchased,
  undoAdd,
} from "../../support/operations/lists";
import { sharedList, type ListScenario } from "../support/lists";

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

async function newItem(name: string) {
  const nameKey = toNameKey(name);
  return {
    id: await sha256Hex(nameKey),
    data: itemDoc(
      { name, nameKey, quantity: 1, assigneeUid: "A" },
      newOpId("A"),
    ),
  };
}

describe("引き継ぎ（新しいリストと同じ書き込みで商品を作る）", () => {
  it("新しいリストと同じ書き込みなら、リストの版を進めずに商品を作れる", async () => {
    const s = await sharedList(env);
    const listRef = doc(collection(s.a, `groups/${s.groupId}/lists`));
    const item = await newItem("牛乳");
    const batch = writeBatch(s.a);
    batch.set(listRef, listDoc("L", s.storeId));
    batch.update(doc(s.a, storePath(s)), { revision: increment(1) });
    batch.set(doc(s.a, `${listRef.path}/items/${item.id}`), item.data);
    await assertSucceeds(batch.commit());
  });

  it("リストを作らずに、ないリストの商品だけを作れない", async () => {
    const s = await sharedList(env);
    const listRef = doc(collection(s.a, `groups/${s.groupId}/lists`));
    const item = await newItem("牛乳");
    await assertFails(
      setDoc(doc(s.a, `${listRef.path}/items/${item.id}`), item.data),
    );
  });

  it("既にあるリストには、版を進めずに商品を作れない", async () => {
    const s = await sharedList(env);
    const item = await newItem("牛乳");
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
      batch.set(
        doc(collection(s.a, `groups/${s.groupId}/lists`)),
        listDoc("L", s.storeId),
      );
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
    batch.set(storeRef, storeDoc("スーパー"));
    batch.set(
      doc(s.a, `groups/${s.groupId}/storeNames/${await sha256Hex("スーパー")}`),
      storeNameDoc(storeRef.id),
    );
    await assertFails(batch.commit());
  });
});

describe("定番", () => {
  async function rawStaple(
    s: ListScenario,
    name: string,
    usualQty: number,
    { db = s.a, extra = {} }: { db?: Firestore; extra?: object } = {},
  ) {
    const nameKey = toNameKey(name) || "key";
    const batch = writeBatch(db);
    batch.set(
      doc(
        db,
        `groups/${s.groupId}/staples/${await sha256Hex(`${s.storeId}/${nameKey}`)}`,
      ),
      {
        ...stapleDoc({ storeId: s.storeId, name, nameKey, usualQty }),
        ...extra,
      },
    );
    batch.update(doc(db, storePath(s)), { revision: increment(1) });
    return batch.commit();
  }

  it("グループのメンバーでない利用者は、定番を読めず、作れず、変えられず、消せない", async () => {
    const s = await sharedList(env);
    const outsider = device(env, "E");
    await assertSucceeds(rawStaple(s, "卵", 1));
    const path = `groups/${s.groupId}/staples/${await sha256Hex(`${s.storeId}/卵`)}`;
    await assertFails(getDoc(doc(outsider, path)));
    await assertFails(rawStaple(s, "米", 1, { db: outsider }));
    await assertFails(updateDoc(doc(outsider, path), { usualQty: 2 }));
    await assertFails(deleteDoc(doc(outsider, path)));
    await assertSucceeds(getDoc(doc(s.b, path)));
    await assertSucceeds(updateDoc(doc(s.b, path), { usualQty: 2 }));
    await assertSucceeds(deleteDoc(doc(s.b, path)));
  });

  it("決めた項目のほかは持てず、購入先の ID は文字列", async () => {
    const s = await sharedList(env);
    await assertFails(rawStaple(s, "卵", 1, { extra: { assigneeUid: "A" } }));
    await assertFails(rawStaple(s, "卵", 1, { extra: { storeId: 1 } }));
    await assertSucceeds(rawStaple(s, "卵", 1));
  });

  it("名前は空にできない。変更でも同じ", async () => {
    const s = await sharedList(env);
    await assertFails(rawStaple(s, "", 1));
    await assertSucceeds(rawStaple(s, "卵", 1));
    const ref = doc(
      s.a,
      `groups/${s.groupId}/staples/${await sha256Hex(`${s.storeId}/卵`)}`,
    );
    await assertFails(updateDoc(ref, { name: "" }));
    await assertSucceeds(updateDoc(ref, { name: "卵" }));
  });

  it(`いつもの数量は ${MIN_USUAL_QUANTITY.toString()}〜${MAX_USUAL_QUANTITY.toString()} の整数だけ。変更でも同じ`, async () => {
    const s = await sharedList(env);
    await assertSucceeds(rawStaple(s, "卵", MIN_USUAL_QUANTITY));
    await assertSucceeds(rawStaple(s, "米", MAX_USUAL_QUANTITY));
    await assertFails(rawStaple(s, "塩", MIN_USUAL_QUANTITY - 1));
    await assertFails(rawStaple(s, "酢", MAX_USUAL_QUANTITY + 1));
    await assertFails(rawStaple(s, "油", 1.5));
    const ref = doc(
      s.a,
      `groups/${s.groupId}/staples/${await sha256Hex(`${s.storeId}/卵`)}`,
    );
    await assertFails(updateDoc(ref, { usualQty: MAX_USUAL_QUANTITY + 1 }));
    await assertSucceeds(updateDoc(ref, { usualQty: MAX_USUAL_QUANTITY }));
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
    await mergeAsAdmin(env, `groups/${s.groupId}`, { status: "closed" });
    await assertFails(getDoc(list));
  });
});

describe("商品の追加の時刻（createdAt、ui.md S-12 の追加順）", () => {
  const listPath = (s: ListScenario) => `groups/${s.groupId}/lists/${s.listId}`;
  const itemPath = (s: ListScenario, id: string) =>
    `${listPath(s)}/items/${id}`;
  const createdAtOf = async (s: ListScenario, id: string) =>
    (await readAsAdmin(env, itemPath(s, id)))?.createdAt;

  async function addMilk(s: ListScenario) {
    const added = await addItem(
      s.a,
      s.groupId,
      s.listId,
      { name: "牛乳", quantity: 1, assigneeUid: "A" },
      newOpId("A"),
    );
    if (added.type !== "added") throw new Error(added.type);
    return added.itemId;
  }

  /** 名称変更で、元の商品を消して新しい ID の文書へ移す書き込み。 */
  async function move(
    s: ListScenario,
    from: string,
    name: string,
    createdAt: Timestamp,
    {
      deleteFrom = true,
      movedFrom = from,
      opId = newOpId("A"),
      writeRecord = true,
    } = {},
  ) {
    const nameKey = toNameKey(name);
    const to = await sha256Hex(nameKey);
    const batch = writeBatch(s.a);
    if (deleteFrom) batch.delete(doc(s.a, itemPath(s, from)));
    batch.set(doc(s.a, itemPath(s, to)), {
      ...itemDoc({ name, nameKey, quantity: 1, assigneeUid: "A" }, opId),
      createdAt,
    });
    if (writeRecord)
      batch.set(doc(s.a, `${listPath(s)}/ops/${opId}`), opDoc(to, movedFrom));
    batch.update(doc(s.a, listPath(s)), bumpList());
    return batch.commit();
  }

  /** 追加の時刻を createdAt にして商品を作る書き込み。null なら項目を持たない。 */
  async function create(s: ListScenario, createdAt: unknown) {
    const item = await newItem("卵");
    const data: Record<string, unknown> = { ...item.data, createdAt };
    if (createdAt === null) delete data.createdAt;
    const batch = writeBatch(s.a);
    batch.set(doc(s.a, itemPath(s, item.id)), data);
    batch.update(doc(s.a, listPath(s)), bumpList());
    return batch.commit();
  }

  it("作成はサーバーの時刻。合算・購入チェック・合算の取り消しでは変わらない", async () => {
    const s = await sharedList(env);
    const itemId = await addMilk(s);
    const createdAt = await createdAtOf(s, itemId);
    expect(createdAt).toBeInstanceOf(Timestamp);

    const opId = newOpId("B");
    const merged = await addItem(
      s.b,
      s.groupId,
      s.listId,
      { name: "牛乳", quantity: 1, assigneeUid: "B" },
      opId,
    );
    if (merged.type !== "merged") throw new Error(merged.type);
    await setPurchased(s.a, s.groupId, s.listId, itemId, true, newOpId("A"));
    const merged2Op = newOpId("A");
    const merged2 = await addItem(
      s.a,
      s.groupId,
      s.listId,
      { name: "牛乳", quantity: 1, assigneeUid: "A" },
      merged2Op,
    );
    if (merged2.type !== "merged") throw new Error(merged2.type);
    expect(
      await undoAdd(s.a, s.groupId, s.listId, merged2, merged2Op, newOpId("A")),
    ).toMatchObject({ type: "ok" });
    expect(await createdAtOf(s, itemId)).toEqual(createdAt);
  });

  it("名称変更で新しい ID の文書へ移すと、元の時刻を引き継ぐ", async () => {
    const s = await sharedList(env);
    const itemId = await addMilk(s);
    const createdAt = await createdAtOf(s, itemId);
    const renamed = await renameItem(
      s.a,
      s.groupId,
      s.listId,
      itemId,
      "低脂肪乳",
      newOpId("A"),
    );
    if (renamed.type !== "ok") throw new Error(renamed.type);
    expect(renamed.itemId).not.toBe(itemId);
    expect(await createdAtOf(s, renamed.itemId)).toEqual(createdAt);
  });

  it("時刻のない以前の商品も、購入チェック・名称変更できる。移すと移した時刻になる", async () => {
    const s = await sharedList(env);
    const itemId = await addMilk(s);
    await mergeAsAdmin(env, itemPath(s, itemId), { createdAt: deleteField() });
    expect(
      await setPurchased(s.a, s.groupId, s.listId, itemId, true, newOpId("A")),
    ).toMatchObject({ type: "ok" });
    const renamed = await renameItem(
      s.a,
      s.groupId,
      s.listId,
      itemId,
      "低脂肪乳",
      newOpId("A"),
    );
    if (renamed.type !== "ok") throw new Error(renamed.type);
    expect(await createdAtOf(s, renamed.itemId)).toBeInstanceOf(Timestamp);
  });

  it("作成では、時刻なし・過去・未来の時刻を拒否する", async () => {
    const s = await sharedList(env);
    const past = Timestamp.fromDate(new Date("2000-01-01T00:00:00Z"));
    const future = Timestamp.fromDate(new Date("2100-01-01T00:00:00Z"));
    await assertFails(create(s, null));
    await assertFails(create(s, past));
    await assertFails(create(s, future));
    await assertSucceeds(create(s, serverTimestamp()));
  });

  it("更新では、時刻を変える・消す・以前の商品に加えることはできない", async () => {
    const s = await sharedList(env);
    const itemId = await addMilk(s);
    const update = (fields: Record<string, unknown>) => {
      const batch = writeBatch(s.a);
      batch.update(doc(s.a, itemPath(s, itemId)), {
        ...fields,
        updatedAt: serverTimestamp(),
        lastOpId: newOpId("A"),
      });
      batch.update(doc(s.a, listPath(s)), bumpList());
      return batch.commit();
    };
    await assertFails(update({ createdAt: serverTimestamp() }));
    await assertFails(update({ createdAt: deleteField() }));
    await mergeAsAdmin(env, itemPath(s, itemId), { createdAt: deleteField() });
    await assertFails(update({ createdAt: serverTimestamp() }));
    await assertSucceeds(update({ purchased: true }));
  });

  it("移す書き込みは、元を消し、元と同じ時刻のときだけ時刻を引き継げる", async () => {
    const s = await sharedList(env);
    const itemId = await addMilk(s);
    const createdAt = (await createdAtOf(s, itemId)) as Timestamp;
    const other = Timestamp.fromMillis(createdAt.toMillis() - 60_000);
    await assertFails(
      move(s, itemId, "低脂肪乳", createdAt, { deleteFrom: false }),
    );
    await assertFails(move(s, itemId, "低脂肪乳", other));
    // 消さないほかの商品の時刻は引き継げない。
    const egg = await addItem(
      s.a,
      s.groupId,
      s.listId,
      { name: "卵", quantity: 1, assigneeUid: "A" },
      newOpId("A"),
    );
    if (egg.type !== "added") throw new Error(egg.type);
    await assertFails(
      move(s, itemId, "低脂肪乳", createdAt, { movedFrom: egg.itemId }),
    );
    await assertSucceeds(move(s, itemId, "低脂肪乳", createdAt));
  });

  it("引き継ぐ根拠の記録は、この書き込みで作る、この商品を指す記録だけ", async () => {
    const s = await sharedList(env);
    const itemId = await addMilk(s);
    const createdAt = (await createdAtOf(s, itemId)) as Timestamp;
    const to = await sha256Hex(toNameKey("低脂肪乳"));
    // 前からある記録（過去の名称変更の記録など）では引き継げない。
    const past = newOpId("A");
    await setAsAdmin(env, `${listPath(s)}/ops/${past}`, {
      itemId: to,
      createdAt: Timestamp.now(),
      movedFrom: itemId,
    });
    await assertFails(
      move(s, itemId, "低脂肪乳", createdAt, {
        opId: past,
        writeRecord: false,
      }),
    );
    // 同じ書き込みで別の商品（卵）を指す記録では引き継げない。
    const egg = await addItem(
      s.a,
      s.groupId,
      s.listId,
      { name: "卵", quantity: 1, assigneeUid: "A" },
      newOpId("A"),
    );
    if (egg.type !== "added") throw new Error(egg.type);
    const other = newOpId("A");
    const nameKey = toNameKey("低脂肪乳");
    const batch = writeBatch(s.a);
    batch.delete(doc(s.a, itemPath(s, itemId)));
    batch.set(doc(s.a, itemPath(s, to)), {
      ...itemDoc(
        { name: "低脂肪乳", nameKey, quantity: 1, assigneeUid: "A" },
        other,
      ),
      createdAt,
    });
    batch.update(doc(s.a, itemPath(s, egg.itemId)), {
      quantity: 2,
      updatedAt: serverTimestamp(),
      lastOpId: other,
    });
    batch.set(
      doc(s.a, `${listPath(s)}/ops/${other}`),
      opDoc(egg.itemId, itemId),
    );
    batch.update(doc(s.a, listPath(s)), bumpList());
    await assertFails(batch.commit());
    await assertSucceeds(move(s, itemId, "低脂肪乳", createdAt));
  });

  it("操作 ID の記録の movedFrom は、商品の文書 ID の形（SHA-256 の大文字の16進）だけ", async () => {
    const s = await sharedList(env);
    const opId = newOpId("A");
    const added = await addItem(
      s.a,
      s.groupId,
      s.listId,
      { name: "牛乳", quantity: 1, assigneeUid: "A" },
      opId,
    );
    if (added.type !== "added") throw new Error(added.type);
    const record = (movedFrom: unknown) => {
      const id = newOpId("A");
      const batch = writeBatch(s.a);
      batch.update(doc(s.a, itemPath(s, added.itemId)), {
        quantity: 2,
        updatedAt: serverTimestamp(),
        lastOpId: id,
      });
      batch.set(doc(s.a, `${listPath(s)}/ops/${id}`), {
        ...opDoc(added.itemId),
        movedFrom,
      });
      batch.update(doc(s.a, listPath(s)), bumpList());
      return batch.commit();
    };
    await assertFails(record(1));
    await assertFails(record("x".repeat(64)));
    await assertFails(record(added.itemId.toLowerCase()));
    await assertSucceeds(record(added.itemId));
  });
});
