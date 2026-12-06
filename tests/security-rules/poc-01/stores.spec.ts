import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  increment,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type Firestore,
} from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createEnv, readAsAdmin } from "../poc-02/env";
import {
  changeListStore,
  closeList,
  createList,
  createStaple,
  createStore,
  deleteList,
  deleteStore,
  renameStore,
  sha256Hex,
  updateStaple,
  type StapleResult,
  type StoreResult,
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

async function all(s: ListScenario, sub: string) {
  let docs: Record<string, unknown>[] = [];
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore() as unknown as Firestore;
    const snapshot = await getDocs(
      collection(db, `groups/${s.groupId}/${sub}`),
    );
    docs = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
  });
  return docs;
}

function value<T>(result: PromiseSettledResult<T> | undefined): T {
  if (result?.status !== "fulfilled")
    throw new Error(`rejected: ${String(result?.reason)}`);
  return result.value;
}

async function store(s: ListScenario, name: string) {
  const result = await createStore(s.a, s.groupId, name);
  if (result.type !== "ok") throw new Error(result.type);
  return result.storeId;
}

async function staple(s: ListScenario, storeId: string, name: string) {
  const result = await createStaple(s.a, s.groupId, {
    storeId,
    name,
    usualQty: 1,
  });
  if (result.type !== "ok") throw new Error(result.type);
  return result.stapleId;
}

describe("P01-12 購入先の名前の重複（FR-011）", () => {
  it("前後の空白だけが違う名前の登録と、同じ名前への変更を拒否し、既存の値を変えない", async () => {
    const s = await sharedList(env);
    const drug = await store(s, "薬局");
    expect(await createStore(s.b, s.groupId, " スーパー\u3000")).toEqual({
      type: "store-duplicate",
    });
    expect(await renameStore(s.b, s.groupId, drug, "スーパー ")).toEqual({
      type: "store-duplicate",
    });
    const stores = await all(s, "stores");
    expect(stores.map((x) => x.name).sort()).toEqual(["スーパー", "薬局"]);
    // 購入先の名前には商品名の正規化を使わない（FR-011）。
    expect((await createStore(s.b, s.groupId, "ｽｰﾊﾟｰ")).type).toBe("ok");
  });

  it("索引を作らずに購入先を作ること、索引と違う名前に変えること、前後に空白のある名前は拒否する", async () => {
    const s = await sharedList(env);
    const id = "a".repeat(20);
    await assertFails(
      setDoc(doc(s.b, `groups/${s.groupId}/stores/${id}`), {
        name: "八百屋",
        iconKey: null,
        revision: 0,
      }),
    );
    const spaced = writeBatch(s.b);
    spaced.set(doc(s.b, `groups/${s.groupId}/stores/${id}`), {
      name: " 八百屋",
      iconKey: null,
      revision: 0,
    });
    spaced.set(
      doc(s.b, `groups/${s.groupId}/storeNames/${await sha256Hex(" 八百屋")}`),
      {
        storeId: id,
      },
    );
    await assertFails(spaced.commit());
    await assertFails(
      updateDoc(doc(s.b, `groups/${s.groupId}/stores/${s.storeId}`), {
        name: "別",
      }),
    );
    // 他の購入先の索引を消すことはできない。
    await assertFails(
      deleteDoc(
        doc(
          s.b,
          `groups/${s.groupId}/storeNames/${await sha256Hex("スーパー")}`,
        ),
      ),
    );
  });

  it("JavaScript の trim が除く空白（全角空白など）が前後に残る名前は、直接書いても登録できない", async () => {
    const s = await sharedList(env);
    for (const name of [
      "スーパー\u3000",
      "\u00A0スーパー",
      "スーパー\uFEFF",
      "スーパー\n",
    ]) {
      const id = "c".repeat(20);
      const batch = writeBatch(s.b);
      batch.set(doc(s.b, `groups/${s.groupId}/stores/${id}`), {
        name,
        iconKey: null,
        revision: 0,
      });
      batch.set(
        doc(s.b, `groups/${s.groupId}/storeNames/${await sha256Hex(name)}`),
        {
          storeId: id,
        },
      );
      await assertFails(batch.commit());
    }
    const id = "d".repeat(20);
    const ok = writeBatch(s.b);
    ok.set(doc(s.b, `groups/${s.groupId}/stores/${id}`), {
      name: "まち の 店",
      iconKey: null,
      revision: 0,
    });
    ok.set(
      doc(
        s.b,
        `groups/${s.groupId}/storeNames/${await sha256Hex("まち の 店")}`,
      ),
      {
        storeId: id,
      },
    );
    await assertSucceeds(ok.commit());
  });

  it(`前後の空白が違う同じ名前を同時に登録・変更すると、同じ名前の購入先は1件（${REPEAT.toString()}回）`, async () => {
    const s = await sharedList(env);
    const tally = { create: [0, 0], rename: [0, 0] };
    await repeatConcurrently(
      env,
      s,
      async (i) => ({
        x: await store(s, `x${i.toString()}`),
        y: await store(s, `y${i.toString()}`),
      }),
      async (t, { x, y }, i) => {
        const name = `店${i.toString()}`;
        const created = await race<StoreResult>(
          "P01-12 同時登録",
          [
            createStore(t.a, t.groupId, ` ${name}`),
            createStore(t.b, t.groupId, `${name}\u3000`),
          ],
          [t.a, t.b],
        );
        const types = created.results.map((r) => value(r).type);
        expect(types.sort()).toEqual(["ok", "store-duplicate"]);
        if (value(created.results[0]).type === "ok") tally.create[0]++;
        else tally.create[1]++;

        const renamed = await race<StoreResult>(
          "P01-12 同時変更",
          [
            renameStore(t.a, t.groupId, x, `z${i.toString()}`),
            renameStore(t.b, t.groupId, y, ` z${i.toString()} `),
          ],
          [t.a, t.b],
        );
        expect(renamed.results.map((r) => value(r).type).sort()).toEqual([
          "ok",
          "store-duplicate",
        ]);
        if (value(renamed.results[0]).type === "ok") tally.rename[0]++;
        else tally.rename[1]++;
      },
    );
    const names = (await all(s, "stores")).map((x) => x.name as string);
    expect(new Set(names).size).toBe(names.length);
    const index = await all(s, "storeNames");
    expect(index).toHaveLength(names.length);
    console.info("P01-12", JSON.stringify(tally));
  });
});

describe("P01-09 定番の重複（FR-013・036）", () => {
  it("同じ購入先で正規化後に同じ名前の登録・名称変更・購入先変更を拒否し、既存の値を変えない", async () => {
    const s = await sharedList(env);
    const drug = await store(s, "薬局");
    const yogurt = await staple(s, s.storeId, "ヨーグルト");
    expect(
      await createStaple(s.b, s.groupId, {
        storeId: s.storeId,
        name: "ﾖｰｸﾞﾙﾄ",
        usualQty: 2,
      }),
    ).toEqual({ type: "staple-duplicate" });
    const milk = await staple(s, s.storeId, "Milk");
    expect(
      await updateStaple(s.b, s.groupId, milk, {
        storeId: s.storeId,
        name: "よーぐると",
        usualQty: 1,
      }),
    ).toMatchObject({ type: "ok" });
    const moved = await staple(s, drug, "ＹＯＧＵＲＴ");
    expect(
      await updateStaple(s.b, s.groupId, moved, {
        storeId: s.storeId,
        name: "ＹＯＧＵＲＴ",
        usualQty: 1,
      }),
    ).toMatchObject({ type: "ok" });
    const third = await staple(s, drug, "yogurt");
    expect(
      await updateStaple(s.b, s.groupId, third, {
        storeId: s.storeId,
        name: "yogurt",
        usualQty: 3,
      }),
    ).toEqual({ type: "staple-duplicate" });
    // 別の購入先なら同じ名前を登録できる。
    expect((await all(s, "staples")).find((x) => x.id === third)).toMatchObject(
      {
        storeId: drug,
        usualQty: 1,
      },
    );
    expect(
      (await all(s, "staples")).find((x) => x.id === yogurt),
    ).toMatchObject({
      name: "ヨーグルト",
      usualQty: 1,
    });
  });

  it("正規化後の名前と購入先から作った ID 以外では、定番を作れない", async () => {
    const s = await sharedList(env);
    const batch = writeBatch(s.b);
    batch.set(doc(s.b, `groups/${s.groupId}/staples/${"Z".repeat(64)}`), {
      storeId: s.storeId,
      name: "卵",
      nameKey: "卵",
      usualQty: 1,
    });
    batch.update(doc(s.b, `groups/${s.groupId}/stores/${s.storeId}`), {
      revision: increment(1),
    });
    await assertFails(batch.commit());
  });

  for (const kind of ["登録", "名称変更", "購入先変更"] as const) {
    it(`表記の違う同じ名前の定番を同時に${kind}すると、重複は0件（${REPEAT.toString()}回）`, async () => {
      const s = await sharedList(env);
      const drug = await store(s, "薬局");
      const tally = [0, 0];
      // 定番の登録・変更は購入先の版を進めるので、回ごとに別の購入先で競合させ、回どうしは競合させない。
      await repeatConcurrently(
        env,
        s,
        async (i) => {
          const n = i.toString();
          if (kind === "登録") return { storeId: await store(s, `店${n}`) };
          if (kind === "名称変更") {
            const storeId = await store(s, `店${n}`);
            const x = await staple(s, storeId, `x${n}`);
            const y = await staple(s, storeId, `y${n}`);
            return { storeId, x, y };
          }
          const p = await staple(s, s.storeId, `egg${n}`);
          const q = await staple(s, drug, `EGG${n}`);
          return { storeId: await store(s, `八百屋${n}`), x: p, y: q };
        },
        async (t, { storeId, x, y }, i) => {
          const n = i.toString();
          let operations: Promise<StapleResult>[];
          if (kind === "登録") {
            operations = [
              createStaple(t.a, t.groupId, {
                storeId,
                name: `ﾖｰｸﾞﾙﾄ${n}`,
                usualQty: 1,
              }),
              createStaple(t.b, t.groupId, {
                storeId,
                name: `ヨーグルト${n}`,
                usualQty: 2,
              }),
            ];
          } else {
            const [a, b] =
              kind === "名称変更"
                ? [`Milk${n}`, `ｍｉｌｋ${n}`]
                : [`egg${n}`, `EGG${n}`];
            if (!x || !y) throw new Error("staple not prepared");
            operations = [
              updateStaple(t.a, t.groupId, x, {
                storeId,
                name: a,
                usualQty: 1,
              }),
              updateStaple(t.b, t.groupId, y, {
                storeId,
                name: b,
                usualQty: 1,
              }),
            ];
          }
          const { results } = await race<StapleResult>(
            `P01-09 同時${kind}`,
            operations,
            [t.a, t.b],
          );
          const types = results.map((r) => value(r).type);
          expect([...types].sort()).toEqual(["ok", "staple-duplicate"]);
          tally[types[0] === "ok" ? 0 : 1]++;
        },
      );
      const staples = await all(s, "staples");
      const keys = staples.map(
        (x) => `${x.storeId as string}/${x.nameKey as string}`,
      );
      expect(new Set(keys).size).toBe(keys.length);
      console.info(`P01-09 ${kind}`, JSON.stringify(tally));
    });
  }
});

/** 削除が先に確定すると、リストの作成・購入先の変更はトランザクションの中で購入先がないと分かって止まる。 */
function storeNotFound(error: unknown): { type: "store-not-found" } {
  if (error instanceof Error && error.message === "store-not-found")
    return { type: "store-not-found" };
  throw error;
}

describe("P01-11 参照中の購入先の削除（FR-012）", () => {
  it("利用中・終了済みのリストと定番から参照される購入先は削除できず、参照がなければ削除できる", async () => {
    const s = await sharedList(env);
    expect(await deleteStore(s.b, s.groupId, s.storeId)).toEqual({
      type: "store-in-use",
    });
    await closeList(s.a, s.groupId, s.listId);
    expect(await deleteStore(s.b, s.groupId, s.storeId)).toEqual({
      type: "store-in-use",
    });
    await deleteList(s.a, s.groupId, s.listId);

    const stapleId = await staple(s, s.storeId, "卵");
    expect(await deleteStore(s.b, s.groupId, s.storeId)).toEqual({
      type: "store-in-use",
    });
    await deleteDoc(doc(s.a, `groups/${s.groupId}/staples/${stapleId}`));

    expect(await deleteStore(s.b, s.groupId, s.storeId)).toEqual({
      type: "deleted",
    });
    expect(await all(s, "stores")).toHaveLength(0);
    expect(await all(s, "storeNames")).toHaveLength(0);
    // 消した名前で、また登録できる。
    expect((await createStore(s.a, s.groupId, "スーパー")).type).toBe("ok");
  });

  it("購入先の版を進めずに、購入先を参照するリスト・定番を作ることや、リストの購入先を変えることはできない", async () => {
    const s = await sharedList(env);
    const other = await store(s, "薬局");
    await assertFails(
      setDoc(doc(s.b, `groups/${s.groupId}/lists/${"b".repeat(20)}`), {
        name: "L",
        storeId: other,
        status: "active",
        storeNameAtClose: null,
        closedAt: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        revision: 0,
      }),
    );
    await assertFails(
      updateDoc(doc(s.b, `groups/${s.groupId}/lists/${s.listId}`), {
        storeId: other,
        revision: increment(1),
        updatedAt: serverTimestamp(),
      }),
    );
    await assertFails(
      setDoc(
        doc(
          s.b,
          `groups/${s.groupId}/staples/${await sha256Hex(`${other}/卵`)}`,
        ),
        {
          storeId: other,
          name: "卵",
          nameKey: "卵",
          usualQty: 1,
        },
      ),
    );
  });

  it("削除した購入先を参照するリスト・定番は、読まずに直接書いても作れない", async () => {
    const s = await sharedList(env);
    const gone = await store(s, "閉店");
    expect(await deleteStore(s.a, s.groupId, gone)).toEqual({
      type: "deleted",
    });
    const touch = doc(s.b, `groups/${s.groupId}/stores/${gone}`);
    const list = writeBatch(s.b);
    list.set(doc(s.b, `groups/${s.groupId}/lists/${"b".repeat(20)}`), {
      name: "L",
      storeId: gone,
      status: "active",
      storeNameAtClose: null,
      closedAt: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      revision: 0,
    });
    list.update(touch, { revision: increment(1) });
    await assertFails(list.commit());
    const change = writeBatch(s.b);
    change.update(doc(s.b, `groups/${s.groupId}/lists/${s.listId}`), {
      storeId: gone,
      revision: increment(1),
      updatedAt: serverTimestamp(),
    });
    await assertFails(change.commit());
    const nameKey = "卵";
    const stapleBatch = writeBatch(s.b);
    stapleBatch.set(
      doc(
        s.b,
        `groups/${s.groupId}/staples/${await sha256Hex(`${gone}/${nameKey}`)}`,
      ),
      { storeId: gone, name: "卵", nameKey, usualQty: 1 },
    );
    stapleBatch.update(touch, { revision: increment(1) });
    await assertFails(stapleBatch.commit());
    expect(
      await changeListStore(s.b, s.groupId, s.listId, gone).catch(
        (e: unknown) => e,
      ),
    ).toEqual(new Error("store-not-found"));
  });

  it("削除が参照がないことを確かめた後、確定する前に参照が作られると、削除は読み直して拒否する", async () => {
    const s = await sharedList(env);
    for (const kind of ["list", "change", "staple"] as const) {
      const target = await store(s, `対象-${kind}`);
      let injected = false;
      const result = await deleteStore(s.a, s.groupId, target, {
        beforeCommit: async () => {
          if (injected) return;
          injected = true;
          if (kind === "list") await createList(s.b, s.groupId, target, "L");
          else if (kind === "change")
            await changeListStore(s.b, s.groupId, s.listId, target);
          else
            await createStaple(s.b, s.groupId, {
              storeId: target,
              name: "卵",
              usualQty: 1,
            });
        },
      });
      expect(result).toEqual({ type: "store-in-use" });
      expect(
        await readAsAdmin(env, `groups/${s.groupId}/stores/${target}`),
      ).toBeDefined();
      if (kind === "change")
        await changeListStore(s.a, s.groupId, s.listId, s.storeId);
    }
  });

  it("索引を残したまま購入先を消すことはできない", async () => {
    const s = await sharedList(env);
    const lone = await store(s, "空き店");
    await assertFails(
      deleteDoc(doc(s.b, `groups/${s.groupId}/stores/${lone}`)),
    );
    const batch = writeBatch(s.b);
    batch.delete(doc(s.b, `groups/${s.groupId}/stores/${lone}`));
    batch.delete(
      doc(s.b, `groups/${s.groupId}/storeNames/${await sha256Hex("空き店")}`),
    );
    await assertSucceeds(batch.commit());
  });

  it("削除済みの購入先で、リストの作成・購入先の変更をしようとすると、購入先がないと分かって止まる", async () => {
    const s = await sharedList(env);
    const gone = await store(s, "閉店");
    expect(await deleteStore(s.a, s.groupId, gone)).toEqual({
      type: "deleted",
    });
    const missing = { type: "store-not-found" };
    expect(
      await createList(s.b, s.groupId, gone, "L").catch(storeNotFound),
    ).toEqual(missing);
    expect(
      await changeListStore(s.b, s.groupId, s.listId, gone).catch(
        storeNotFound,
      ),
    ).toEqual(missing);
  });

  it(`購入先の削除と、参照の追加（リストの作成・購入先の変更・定番の登録）を同時に行うと、参照される購入先が消えることは0件（${REPEAT.toString()}回）`, async () => {
    const s = await sharedList(env);
    const tally: Record<string, number> = {};
    // 購入先の変更は、回ごとに別のリストで行い、回どうしは競合させない。
    await repeatConcurrently(
      env,
      s,
      async (i) => {
        const n = i.toString();
        const kind = (["list", "change", "staple"] as const)[i % 3] ?? "list";
        const listId =
          kind === "change"
            ? await createList(s.a, s.groupId, s.storeId, `M${n}`)
            : s.listId;
        return { kind, listId, target: await store(s, `対象${n}`) };
      },
      async (t, { kind, listId, target }, i) => {
        const n = i.toString();
        const reference = (
          kind === "list"
            ? createList(t.b, t.groupId, target, `L${n}`)
            : kind === "change"
              ? changeListStore(t.b, t.groupId, listId, target)
              : createStaple(t.b, t.groupId, {
                  storeId: target,
                  name: `卵${n}`,
                  usualQty: 1,
                })
        ).catch(storeNotFound);
        const outcome = await race<unknown>(
          "P01-11 削除と参照の追加",
          [deleteStore(t.a, t.groupId, target), reference],
          [t.a, t.b],
        );
        const deleted = value(
          outcome.results[0] as PromiseSettledResult<{ type: string }>,
        ).type;
        const second = outcome.results[1];
        const missing =
          second.status === "fulfilled" &&
          (second.value as { type?: string }).type === "store-not-found";
        const referenced = second.status === "fulfilled" && !missing;
        const key = `${kind}:削除=${deleted}:参照=${referenced ? "成立" : missing ? "購入先なし" : "拒否"}`;
        tally[key] = (tally[key] ?? 0) + 1;
        const exists =
          (await readAsAdmin(env, `groups/${t.groupId}/stores/${target}`)) !==
          undefined;
        const lists = (await all(t, "lists")).filter(
          (l) => l.storeId === target,
        );
        const staples = (await all(t, "staples")).filter(
          (x) => x.storeId === target,
        );
        if (!exists) expect(lists.length + staples.length).toBe(0);
        if (missing) expect(deleted).toBe("deleted");
        expect(deleted === "deleted").toBe(!exists);
      },
    );
    console.info("P01-11", JSON.stringify(tally));
  });
});
