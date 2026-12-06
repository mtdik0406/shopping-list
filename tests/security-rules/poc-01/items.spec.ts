import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  collection,
  doc,
  getDocs,
  increment,
  serverTimestamp,
  writeBatch,
  type Firestore,
} from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createEnv, readAsAdmin } from "../poc-02/env";
import {
  addItem,
  createList,
  itemIdOf,
  newOpId,
  renameItem,
  setPurchased,
  undoAdd,
  updateItem,
  type AddResult,
  type ItemOpResult,
} from "./operations";
import {
  race,
  repeatConcurrently,
  REPEAT,
  sharedList,
  type ListScenario,
} from "./scenario";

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

async function items(s: ListScenario, listId: string) {
  let all: Record<string, unknown>[] = [];
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore() as unknown as Firestore;
    const snapshot = await getDocs(
      collection(db, `groups/${s.groupId}/lists/${listId}/items`),
    );
    all = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
  });
  return all;
}

async function add(
  s: ListScenario,
  db: Firestore,
  listId: string,
  name: string,
  quantity: number,
  assigneeUid: string,
  opId = newOpId(db === s.a ? "A" : "B"),
) {
  return addItem(db, s.groupId, listId, { name, quantity, assigneeUid }, opId);
}

function value<T>(result: PromiseSettledResult<T> | undefined): T {
  if (result?.status !== "fulfilled")
    throw new Error(`rejected: ${String(result?.reason)}`);
  return result.value;
}

describe("P01-01 購入チェックの同時更新（FR-032）", () => {
  it("順に変えると、後に確定した値になる。読んだ版に1を足して書く書き込みは、読んだ後に版が進んでいれば拒否する", async () => {
    const s = await sharedList(env);
    const added = await add(s, s.a, s.listId, "牛乳", 1, "A");
    if (added.type !== "added") throw new Error(added.type);
    const first = await setPurchased(
      s.a,
      s.groupId,
      s.listId,
      added.itemId,
      true,
      newOpId("A"),
    );
    const second = await setPurchased(
      s.b,
      s.groupId,
      s.listId,
      added.itemId,
      false,
      newOpId("B"),
    );
    expect(first).toMatchObject({ type: "ok", revision: 2 });
    expect(second).toMatchObject({ type: "ok", revision: 3 });
    expect((await items(s, s.listId))[0]).toMatchObject({ purchased: false });
    // 版 2 を読んだ端末が、版 3 になった後に 3 を書く。
    const stale = writeBatch(s.a);
    stale.update(
      doc(s.a, `groups/${s.groupId}/lists/${s.listId}/items/${added.itemId}`),
      {
        purchased: true,
        updatedAt: serverTimestamp(),
        lastOpId: newOpId("A"),
      },
    );
    stale.update(doc(s.a, `groups/${s.groupId}/lists/${s.listId}`), {
      revision: 3,
      updatedAt: serverTimestamp(),
    });
    await assertFails(stale.commit());
    expect((await items(s, s.listId))[0]).toMatchObject({ purchased: false });
  });

  it(`A と B が同じ商品を購入済み・未購入へ同時に変えると、最後に確定した更新の値になる（${REPEAT.toString()}回）`, async () => {
    const s = await sharedList(env);
    const tally = { aLast: 0, bLast: 0, retried: 0 };
    await repeatConcurrently(
      env,
      s,
      async (i) => {
        const listId = await createList(
          s.a,
          s.groupId,
          s.storeId,
          `L${i.toString()}`,
        );
        const added = await add(s, s.a, listId, "牛乳", 1, "A");
        if (added.type !== "added") throw new Error(added.type);
        return { listId, itemId: added.itemId };
      },
      async (t, { listId, itemId }) => {
        const outcome = await race(
          "P01-01 購入チェック",
          [
            setPurchased(t.a, t.groupId, listId, itemId, true, newOpId("A")),
            setPurchased(t.b, t.groupId, listId, itemId, false, newOpId("B")),
          ],
          [t.a, t.b],
        );
        if (outcome.retried) tally.retried++;
        const [a, b] = outcome.results.map((r) => value(r)) as [
          ItemOpResult,
          ItemOpResult,
        ];
        if (a.type !== "ok" || b.type !== "ok") throw new Error("not ok");
        // 確定した順は、それぞれの操作が進めたリストの版で決まる。
        expect(new Set([a.revision, b.revision])).toEqual(new Set([2, 3]));
        const last = a.revision > b.revision;
        if (last) tally.aLast++;
        else tally.bLast++;
        const [item] = await items(t, listId);
        expect(item.purchased).toBe(last);
        expect(
          (await readAsAdmin(env, `groups/${t.groupId}/lists/${listId}`))
            ?.revision,
        ).toBe(3);
      },
    );
    console.info("P01-01", JSON.stringify(tally));
  });
});

describe("P01-02 同じ商品名の同時追加（FR-019〜021）", () => {
  it("順に追加すると、後の追加は先の商品に合算し、先の担当を残し、購入済みを未購入に戻す", async () => {
    const s = await sharedList(env);
    const first = await add(s, s.a, s.listId, "Milk", 2, "A");
    if (first.type !== "added") throw new Error(first.type);
    await setPurchased(
      s.a,
      s.groupId,
      s.listId,
      first.itemId,
      true,
      newOpId("A"),
    );
    expect(await add(s, s.b, s.listId, " ｍｉｌｋ ", 3, "B")).toMatchObject({
      type: "merged",
    });
    const all = await items(s, s.listId);
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({
      name: "Milk",
      quantity: 5,
      assigneeUid: "A",
      purchased: false,
    });
  });

  it(`表記の違う同じ商品名を同時に追加すると、1商品に合算し、先の担当を残し、購入済みを未購入に戻す（${REPEAT.toString()}回）`, async () => {
    const s = await sharedList(env);
    const tally = { aFirst: 0, bFirst: 0, retried: 0 };
    await repeatConcurrently(
      env,
      s,
      (i) => createList(s.a, s.groupId, s.storeId, `L${i.toString()}`),
      async (t, listId) => {
        const outcome = await race(
          "P01-02 同時追加（新規）",
          [
            add(t, t.a, listId, "Milk", 2, "A"),
            add(t, t.b, listId, " ｍｉｌｋ ", 3, "B"),
          ],
          [t.a, t.b],
        );
        if (outcome.retried) tally.retried++;
        const [a, b] = outcome.results.map((r) => value(r));
        expect(new Set([a.type, b.type])).toEqual(new Set(["added", "merged"]));
        const first = a.type === "added" ? "A" : "B";
        if (first === "A") tally.aFirst++;
        else tally.bFirst++;
        const all = await items(t, listId);
        expect(all).toHaveLength(1);
        expect(all[0]).toMatchObject({
          quantity: 5,
          assigneeUid: first,
          purchased: false,
        });
      },
    );
    console.info("P01-02 新規", JSON.stringify(tally));
  });

  it(`購入済みの商品へ同時に追加すると、両方を合算して未購入に戻し、担当は変えない（${REPEAT.toString()}回）`, async () => {
    const s = await sharedList(env);
    await repeatConcurrently(
      env,
      s,
      async (i) => {
        const listId = await createList(
          s.a,
          s.groupId,
          s.storeId,
          `L${i.toString()}`,
        );
        const first = await add(s, s.a, listId, "牛乳", 1, "A");
        if (first.type !== "added") throw new Error(first.type);
        await setPurchased(
          s.a,
          s.groupId,
          listId,
          first.itemId,
          true,
          newOpId("A"),
        );
        return listId;
      },
      async (t, listId) => {
        const outcome = await race(
          "P01-02 同時追加（購入済み）",
          [
            add(t, t.a, listId, "牛乳", 2, "A"),
            add(t, t.b, listId, "牛乳", 3, "B"),
          ],
          [t.a, t.b],
        );
        expect(outcome.results.map((r) => value(r).type)).toEqual([
          "merged",
          "merged",
        ]);
        const all = await items(t, listId);
        expect(all).toHaveLength(1);
        expect(all[0]).toMatchObject({
          quantity: 6,
          assigneeUid: "A",
          purchased: false,
        });
      },
    );
  });

  it(`合算で9を超える追加を同時に送ると、超える方を拒否し、数量は9以下（${REPEAT.toString()}回）`, async () => {
    const s = await sharedList(env);
    await repeatConcurrently(
      env,
      s,
      async (i) => {
        const listId = await createList(
          s.a,
          s.groupId,
          s.storeId,
          `L${i.toString()}`,
        );
        await add(s, s.a, listId, "牛乳", 5, "A");
        return listId;
      },
      async (t, listId) => {
        const outcome = await race(
          "P01-02 同時追加（上限）",
          [
            add(t, t.a, listId, "牛乳", 3, "A"),
            add(t, t.b, listId, "牛乳", 3, "B"),
          ],
          [t.a, t.b],
        );
        const types = outcome.results.map((r) => value(r).type).sort();
        expect(types).toEqual(["merged", "total-exceeds-max"]);
        expect((await items(t, listId))[0]).toMatchObject({ quantity: 8 });
      },
    );
  });

  it("同じ正規化後の名前を、別の文書 ID で作ることはできない", async () => {
    const s = await sharedList(env);
    await add(s, s.a, s.listId, "牛乳", 1, "A");
    const batch = writeBatch(s.b);
    batch.set(
      doc(s.b, `groups/${s.groupId}/lists/${s.listId}/items/${"Z".repeat(64)}`),
      {
        name: "牛乳",
        nameKey: "牛乳",
        quantity: 1,
        assigneeUid: "B",
        purchased: false,
        updatedAt: serverTimestamp(),
        lastOpId: "B:x",
      },
    );
    batch.update(doc(s.b, `groups/${s.groupId}/lists/${s.listId}`), {
      revision: increment(1),
      updatedAt: serverTimestamp(),
    });
    await assertFails(batch.commit());
  });
});

describe("P01-03 上限と名称変更の重複（FR-018・020）", () => {
  it("合算で9を超える追加と、名称変更での重複は拒否し、既存の値を変えない", async () => {
    const s = await sharedList(env);
    const milk = await add(s, s.a, s.listId, "牛乳", 9, "A");
    const egg = await add(s, s.a, s.listId, "卵", 1, "B");
    if (milk.type !== "added" || egg.type !== "added") throw new Error("setup");
    const before = await items(s, s.listId);

    expect(await add(s, s.b, s.listId, "牛乳", 1, "B")).toEqual({
      type: "total-exceeds-max",
      total: 10,
    });
    expect(
      await renameItem(
        s.b,
        s.groupId,
        s.listId,
        egg.itemId,
        "ＭＩＬＫ",
        newOpId("B"),
      ),
    ).toEqual(expect.objectContaining({ type: "ok" }));
    const renamed = await itemIdOf("ＭＩＬＫ");
    expect(
      await renameItem(
        s.b,
        s.groupId,
        s.listId,
        renamed,
        " 牛乳",
        newOpId("B"),
      ),
    ).toEqual({
      type: "item-duplicate",
    });
    const after = await items(s, s.listId);
    expect(after.find((i) => i.id === milk.itemId)).toEqual(
      before.find((i) => i.id === milk.itemId),
    );
    expect(after.find((i) => i.id === renamed)).toMatchObject({
      name: "ＭＩＬＫ",
      assigneeUid: "B",
    });
  });

  it("読まずに直接書いても、数量を10以上・0以下・整数以外にできない", async () => {
    const s = await sharedList(env);
    const milk = await add(s, s.a, s.listId, "牛乳", 9, "A");
    if (milk.type !== "added") throw new Error(milk.type);
    for (const quantity of [10, 0, 1.5]) {
      const batch = writeBatch(s.b);
      batch.update(
        doc(s.b, `groups/${s.groupId}/lists/${s.listId}/items/${milk.itemId}`),
        {
          quantity,
          updatedAt: serverTimestamp(),
          lastOpId: "B:x",
        },
      );
      batch.update(doc(s.b, `groups/${s.groupId}/lists/${s.listId}`), {
        revision: increment(1),
        updatedAt: serverTimestamp(),
      });
      await assertFails(batch.commit());
    }
    const ok = writeBatch(s.b);
    ok.update(
      doc(s.b, `groups/${s.groupId}/lists/${s.listId}/items/${milk.itemId}`),
      {
        quantity: 8,
        updatedAt: serverTimestamp(),
        lastOpId: "B:x",
      },
    );
    ok.update(doc(s.b, `groups/${s.groupId}/lists/${s.listId}`), {
      revision: increment(1),
      updatedAt: serverTimestamp(),
    });
    await assertSucceeds(ok.commit());
  });

  it("名称変更の後の同じ名前の追加は合算し、追加の後の同じ名前への名称変更は拒否する", async () => {
    const s = await sharedList(env);
    const egg = await add(s, s.a, s.listId, "卵", 1, "A");
    if (egg.type !== "added") throw new Error(egg.type);
    expect(
      await renameItem(
        s.a,
        s.groupId,
        s.listId,
        egg.itemId,
        "牛乳",
        newOpId("A"),
      ),
    ).toMatchObject({ type: "ok" });
    expect(await add(s, s.b, s.listId, "牛乳", 2, "B")).toMatchObject({
      type: "merged",
    });
    expect(await items(s, s.listId)).toEqual([
      expect.objectContaining({ name: "牛乳", quantity: 3, assigneeUid: "A" }),
    ]);

    const bread = await add(s, s.b, s.listId, "パン", 1, "B");
    if (bread.type !== "added") throw new Error(bread.type);
    expect(
      await renameItem(
        s.a,
        s.groupId,
        s.listId,
        bread.itemId,
        "牛乳",
        newOpId("A"),
      ),
    ).toEqual({
      type: "item-duplicate",
    });
    expect(
      (await items(s, s.listId)).find((i) => i.id === bread.itemId),
    ).toMatchObject({
      name: "パン",
    });
  });

  it(`名称変更と、同じ名前の追加を同時に行うと、同じ名前の商品は1件（${REPEAT.toString()}回）`, async () => {
    const s = await sharedList(env);
    const tally = { renamed: 0, rejected: 0 };
    await repeatConcurrently(
      env,
      s,
      async (i) => {
        const listId = await createList(
          s.a,
          s.groupId,
          s.storeId,
          `L${i.toString()}`,
        );
        const egg = await add(s, s.a, listId, "卵", 1, "A");
        if (egg.type !== "added") throw new Error(egg.type);
        return { listId, eggId: egg.itemId };
      },
      async (t, { listId, eggId }) => {
        const outcome = await race<ItemOpResult | AddResult>(
          "P01-03 名称変更と追加",
          [
            renameItem(t.a, t.groupId, listId, eggId, "牛乳", newOpId("A")),
            add(t, t.b, listId, "牛乳", 2, "B"),
          ],
          [t.a, t.b],
        );
        const rename = value(outcome.results[0]) as ItemOpResult;
        const addition = value(outcome.results[1]) as AddResult;
        const all = await items(t, listId);
        const milkId = await itemIdOf("牛乳");
        expect(all.filter((item) => item.id === milkId)).toHaveLength(1);
        if (rename.type === "ok") {
          tally.renamed++;
          // 名称変更が先に確定したので、追加は名称変更した商品に合算される。
          expect(addition.type).toBe("merged");
          expect(all).toHaveLength(1);
          expect(all[0]).toMatchObject({
            id: milkId,
            quantity: 3,
            assigneeUid: "A",
          });
        } else {
          tally.rejected++;
          expect(rename.type).toBe("item-duplicate");
          expect(addition.type).toBe("added");
          expect(all.find((item) => item.id === eggId)).toMatchObject({
            name: "卵",
            quantity: 1,
          });
          expect(all.find((item) => item.id === milkId)).toMatchObject({
            quantity: 2,
            assigneeUid: "B",
          });
        }
      },
    );
    console.info("P01-03 名称変更と追加", JSON.stringify(tally));
  });
});

describe("P01-06 同じ操作 ID の再送", () => {
  it("応答が失われて同じ操作 ID で送り直しても、二重に合算しない。相手の変更を挟んでも同じ", async () => {
    const s = await sharedList(env);
    const opId = newOpId("A");
    const first = await add(s, s.a, s.listId, "牛乳", 2, "A", opId);
    expect(first.type).toBe("added");
    expect(await add(s, s.a, s.listId, "牛乳", 2, "A", opId)).toMatchObject({
      type: "already-applied",
    });
    const mergeOp = newOpId("A");
    expect((await add(s, s.a, s.listId, "牛乳", 3, "A", mergeOp)).type).toBe(
      "merged",
    );
    await setPurchased(
      s.b,
      s.groupId,
      s.listId,
      await itemIdOf("牛乳"),
      true,
      newOpId("B"),
    );
    expect(await add(s, s.a, s.listId, "牛乳", 3, "A", mergeOp)).toMatchObject({
      type: "already-applied",
    });
    expect((await items(s, s.listId))[0]).toMatchObject({
      quantity: 5,
      purchased: true,
    });
  });

  it(`同じ操作 ID の2つの送信が同時に届いても、適用は1回（${REPEAT.toString()}回）`, async () => {
    const s = await sharedList(env);
    await repeatConcurrently(
      env,
      s,
      async (i) => {
        const listId = await createList(
          s.a,
          s.groupId,
          s.storeId,
          `L${i.toString()}`,
        );
        await add(s, s.a, listId, "牛乳", 1, "A");
        return listId;
      },
      async (t, listId) => {
        const opId = newOpId("A");
        const outcome = await race(
          "P01-06 同時の再送",
          [
            add(t, t.a, listId, "牛乳", 2, "A", opId),
            add(t, t.a, listId, "牛乳", 2, "A", opId),
          ],
          [t.a],
        );
        const types = outcome.results.map((r) => value(r).type).sort();
        expect(types).toEqual(["already-applied", "merged"]);
        expect((await items(t, listId))[0]).toMatchObject({ quantity: 3 });
      },
    );
  });

  it("同じ操作 ID の記録を書き換えて再送を通すことはできない", async () => {
    const s = await sharedList(env);
    const opId = newOpId("A");
    const added = await add(s, s.a, s.listId, "牛乳", 2, "A", opId);
    if (added.type !== "added") throw new Error(added.type);
    const batch = writeBatch(s.a);
    batch.set(doc(s.a, `groups/${s.groupId}/lists/${s.listId}/ops/${opId}`), {
      itemId: added.itemId,
      createdAt: serverTimestamp(),
    });
    batch.update(doc(s.a, `groups/${s.groupId}/lists/${s.listId}`), {
      revision: increment(1),
      updatedAt: serverTimestamp(),
    });
    await assertFails(batch.commit());
  });
});

describe("操作 ID と商品の結び付き（P01-06・10）", () => {
  function touchList(s: ListScenario, db: Firestore) {
    return [
      doc(db, `groups/${s.groupId}/lists/${s.listId}`),
      { revision: increment(1), updatedAt: serverTimestamp() },
    ] as const;
  }

  it("相手の操作 ID を残したまま、商品を変えることはできない", async () => {
    const s = await sharedList(env);
    const opId = newOpId("A");
    const added = await add(s, s.a, s.listId, "牛乳", 2, "A", opId);
    if (added.type !== "added") throw new Error(added.type);
    const write = (lastOpId: string) => {
      const batch = writeBatch(s.b);
      batch.update(
        doc(s.b, `groups/${s.groupId}/lists/${s.listId}/items/${added.itemId}`),
        {
          purchased: true,
          updatedAt: serverTimestamp(),
          lastOpId,
        },
      );
      batch.update(...touchList(s, s.b));
      return batch.commit();
    };
    await assertFails(write(opId));
    await assertSucceeds(write(newOpId("B")));
  });

  it("操作 ID の記録は、同じ書き込みでその操作 ID を最後の操作にした本人の商品とだけ作れる", async () => {
    const s = await sharedList(env);
    const added = await add(s, s.a, s.listId, "牛乳", 2, "A");
    if (added.type !== "added") throw new Error(added.type);
    const record = (db: Firestore, opId: string, withItem: boolean) => {
      const batch = writeBatch(db);
      batch.set(doc(db, `groups/${s.groupId}/lists/${s.listId}/ops/${opId}`), {
        itemId: added.itemId,
        createdAt: serverTimestamp(),
      });
      if (withItem) {
        batch.update(
          doc(
            db,
            `groups/${s.groupId}/lists/${s.listId}/items/${added.itemId}`,
          ),
          {
            quantity: 3,
            updatedAt: serverTimestamp(),
            lastOpId: opId,
          },
        );
      }
      batch.update(...touchList(s, db));
      return batch.commit();
    };
    await assertFails(record(s.a, newOpId("A"), false));
    await assertFails(record(s.b, newOpId("A"), true));
    await assertSucceeds(record(s.a, newOpId("A"), true));
  });
});

describe("P01-10 取り消し（ui.md S-12）", () => {
  type Added = Extract<AddResult, { type: "added" } | { type: "merged" }>;

  it("相手が変更していなければ、自分の直前の追加・合算を取り消せる", async () => {
    const s = await sharedList(env);
    const addOp = newOpId("A");
    const added = (await add(s, s.a, s.listId, "牛乳", 2, "A", addOp)) as Added;
    expect(
      await undoAdd(s.a, s.groupId, s.listId, added, addOp, newOpId("A")),
    ).toMatchObject({
      type: "ok",
    });
    expect(await items(s, s.listId)).toHaveLength(0);

    const base = (await add(s, s.a, s.listId, "牛乳", 2, "A")) as Added;
    await setPurchased(
      s.a,
      s.groupId,
      s.listId,
      base.itemId,
      true,
      newOpId("A"),
    );
    const mergeOp = newOpId("A");
    const merged = (await add(
      s,
      s.a,
      s.listId,
      "牛乳",
      3,
      "A",
      mergeOp,
    )) as Added;
    await undoAdd(s.a, s.groupId, s.listId, merged, mergeOp, newOpId("A"));
    expect((await items(s, s.listId))[0]).toMatchObject({
      quantity: 2,
      purchased: true,
    });
  });

  it("相手が後から変更した商品は取り消さず、相手の変更を残す", async () => {
    const s = await sharedList(env);
    const addOp = newOpId("A");
    const added = (await add(s, s.a, s.listId, "牛乳", 2, "A", addOp)) as Added;
    await setPurchased(
      s.b,
      s.groupId,
      s.listId,
      added.itemId,
      true,
      newOpId("B"),
    );
    expect(
      await undoAdd(s.a, s.groupId, s.listId, added, addOp, newOpId("A")),
    ).toEqual({
      type: "changed-by-other",
    });
    expect((await items(s, s.listId))[0]).toMatchObject({
      quantity: 2,
      purchased: true,
    });
  });

  it(`取り消しと、相手の変更・購入チェックを同時に送ると、最終状態は確定した順で決まり、相手の確定した変更を失わない（${REPEAT.toString()}回）`, async () => {
    const s = await sharedList(env);
    const tally: Record<string, number> = {};
    await repeatConcurrently(
      env,
      s,
      async (i) => {
        const listId = await createList(
          s.a,
          s.groupId,
          s.storeId,
          `L${i.toString()}`,
        );
        const merge = i % 2 === 1;
        if (merge) await add(s, s.a, listId, "牛乳", 1, "A");
        const addOp = newOpId("A");
        const added = (await add(
          s,
          s.a,
          listId,
          "牛乳",
          2,
          "A",
          addOp,
        )) as Added;
        return { listId, merge, addOp, added };
      },
      async (t, { listId, merge, addOp, added }, i) => {
        const bChange =
          i % 4 < 2
            ? setPurchased(
                t.b,
                t.groupId,
                listId,
                added.itemId,
                true,
                newOpId("B"),
              )
            : updateItem(
                t.b,
                t.groupId,
                listId,
                added.itemId,
                { quantity: 7 },
                newOpId("B"),
              );
        const outcome = await race<ItemOpResult>(
          "P01-10 取り消しと相手の変更",
          [
            undoAdd(t.a, t.groupId, listId, added, addOp, newOpId("A")),
            bChange,
          ],
          [t.a, t.b],
        );
        const [undo, change] = outcome.results.map((r) => value(r)) as [
          ItemOpResult,
          ItemOpResult,
        ];
        const key = `${merge ? "合算" : "追加"}:取り消し=${undo.type}:相手=${change.type}`;
        tally[key] = (tally[key] ?? 0) + 1;
        const [item] = await items(t, listId);
        if (change.type === "ok") {
          // 相手の変更が確定したら、その値が残る。取り消しが先に確定した場合は、取り消した後の値に相手の変更が載る。
          expect(item).toBeDefined();
          if (i % 4 < 2) expect(item.purchased).toBe(true);
          else expect(item.quantity).toBe(7);
          if (undo.type === "ok")
            expect(change.revision).toBeGreaterThan(undo.revision);
        } else {
          // 相手の変更が確定しなかったのは、取り消しで商品が消えた場合だけ。
          expect(change.type).toBe("item-not-found");
          expect(undo.type).toBe("ok");
          expect(merge).toBe(false);
          expect(item).toBeUndefined();
        }
        if (undo.type === "changed-by-other") {
          expect(change.type).toBe("ok");
        }
      },
    );
    console.info("P01-10", JSON.stringify(tally));
  });
});
