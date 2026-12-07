// アプリの定番の Repository（src/features/staples/infrastructure）を、Emulator の Rules に対して確かめる。
// 方式の検証（P01-09）は poc-01/stores.spec.ts。ここでは、アプリの実装がその方式どおりに書き、
// 同時の登録・リストからの登録・名称変更・購入先変更で重複を作らず、拒否を成功として返さないことを確かめる（RISK-08、T-INV-07）。
import type { RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { REPEAT } from "../support/constants";
import { createEnv, listAsAdmin, readAsAdmin } from "../support/env";
import { sha256Hex } from "../support/firestore/hash";
import {
  addItem,
  closeList,
  createStore,
  deleteStore,
  newOpId,
  renameStore,
} from "../support/poc-01/operations";
import {
  race,
  repeatConcurrently,
  sharedList,
  type ListScenario,
} from "./poc-01/scenario";
import type { GroupId } from "@/features/groups/domain/group-id";
import {
  addStaple,
  deleteStaple,
  editStaple,
  registerItemAsStaple,
} from "@/features/staples/application/save-staple";
import type { StapleRepository } from "@/features/staples/application/staple-repository";
import type { StapleId } from "@/features/staples/domain/staple";
import { firestoreStapleRepository } from "@/features/staples/infrastructure/firestore-staple-repository";
import type { StoreId } from "@/features/stores/domain/store";
import { toNameKey } from "@/shared/domain/product-name";
import { err, ok, type Result } from "@/shared/utils/result";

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

function all(s: ListScenario, sub: string) {
  return listAsAdmin(env, `groups/${s.groupId}/${sub}`);
}

function setup(s: ListScenario) {
  return {
    groupId: s.groupId as GroupId,
    storeId: s.storeId as StoreId,
    a: firestoreStapleRepository(s.a),
    b: firestoreStapleRepository(s.b),
  };
}

async function store(s: ListScenario, name: string): Promise<StoreId> {
  const result = await createStore(s.a, s.groupId, name);
  if (result.type !== "ok") throw new Error(result.type);
  return result.storeId as StoreId;
}

async function staple(
  repo: StapleRepository,
  groupId: GroupId,
  storeId: StoreId,
  name: string,
  usualQty = 1,
): Promise<StapleId> {
  const result = await addStaple(repo, groupId, [], {
    storeId,
    name,
    usualQty,
  });
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}

function revisionOf(s: ListScenario, storeId: string) {
  return readAsAdmin(env, `groups/${s.groupId}/stores/${storeId}`).then(
    (data) => data?.revision as number,
  );
}

async function idOf(storeId: string, name: string) {
  return sha256Hex(`${storeId}/${toNameKey(name)}`);
}

const duplicate = (name: string) => err({ code: "staple-duplicate", name });

describe("定番の直接登録・編集・削除（FR-013・014、AC-07）", () => {
  it("前後の空白を除いた名前で、購入先と正規化後の名前から作った ID に作り、購入先の版を進める", async () => {
    const s = await sharedList(env);
    const { groupId, storeId, a } = setup(s);
    const before = await revisionOf(s, storeId);
    const id = await staple(a, groupId, storeId, " 牛乳　", 2);
    expect(id).toBe(await idOf(storeId, "牛乳"));
    expect(await readAsAdmin(env, `groups/${s.groupId}/staples/${id}`)).toEqual(
      { storeId, name: "牛乳", nameKey: "牛乳", usualQty: 2 },
    );
    expect(await revisionOf(s, storeId)).toBe(before + 1);
  });

  it("表示中の一覧が古くても、同じ購入先で正規化後に同じ名前の登録を拒否し、既存の値を変えない", async () => {
    const s = await sharedList(env);
    const { groupId, storeId, a, b } = setup(s);
    const id = await staple(a, groupId, storeId, "ヨーグルト", 3);
    const before = await revisionOf(s, storeId);
    expect(
      await addStaple(b, groupId, [], { storeId, name: "ﾖｰｸﾞﾙﾄ", usualQty: 1 }),
    ).toEqual(duplicate("ヨーグルト"));
    expect(await all(s, "staples")).toEqual([
      { id, storeId, name: "ヨーグルト", nameKey: "ヨーグルト", usualQty: 3 },
    ]);
    expect(await revisionOf(s, storeId)).toBe(before);

    // 別の購入先なら同じ名前を登録できる。
    const drug = await store(s, "薬局");
    await staple(b, groupId, drug, "ﾖｰｸﾞﾙﾄ");
    expect(await all(s, "staples")).toHaveLength(2);
  });

  it("名前・いつもの数量の変更は、正規化後の名前が同じなら同じ文書を変え、違えば新しい ID へ移す", async () => {
    const s = await sharedList(env);
    const { groupId, storeId, a, b } = setup(s);
    const id = await staple(a, groupId, storeId, "milk");
    expect(
      await editStaple(b, groupId, [], id, {
        storeId,
        name: "Milk",
        usualQty: 4,
      }),
    ).toEqual(ok(id));
    expect(
      await readAsAdmin(env, `groups/${s.groupId}/staples/${id}`),
    ).toMatchObject({ name: "Milk", nameKey: "milk", usualQty: 4 });

    const before = await revisionOf(s, storeId);
    const renamed = await editStaple(b, groupId, [], id, {
      storeId,
      name: "牛乳",
      usualQty: 4,
    });
    const newId = await idOf(storeId, "牛乳");
    expect(renamed).toEqual(ok(newId));
    expect(await all(s, "staples")).toEqual([
      { id: newId, storeId, name: "牛乳", nameKey: "牛乳", usualQty: 4 },
    ]);
    expect(await revisionOf(s, storeId)).toBe(before + 1);
  });

  it("名称変更・購入先変更が重複すれば拒否し、元の定番も既存の定番も変えない（AC-10）", async () => {
    const s = await sharedList(env);
    const { groupId, storeId, a, b } = setup(s);
    const drug = await store(s, "ドラッグストア");
    const yogurt = await staple(a, groupId, storeId, "ヨーグルト");
    const milk = await staple(a, groupId, storeId, "牛乳", 2);
    const moved = await staple(a, groupId, drug, "ＹＯＧＵＲＴ", 5);
    const snapshot = await all(s, "staples");

    expect(
      await editStaple(b, groupId, [], milk, {
        storeId,
        name: "よーぐると",
        usualQty: 2,
      }),
    ).toMatchObject({ ok: true });
    expect(
      await editStaple(b, groupId, [], moved, {
        storeId,
        name: "ＹＯＧＵＲＴ",
        usualQty: 5,
      }),
    ).toMatchObject({ ok: true });
    const changed = await all(s, "staples");

    const third = await staple(a, groupId, drug, "yogurt", 7);
    expect(
      await editStaple(b, groupId, [], third, {
        storeId,
        name: "yogurt",
        usualQty: 7,
      }),
    ).toEqual(duplicate("ＹＯＧＵＲＴ"));
    expect(
      await editStaple(b, groupId, [], yogurt, {
        storeId,
        name: "ＹＯＧＵＲＴ",
        usualQty: 1,
      }),
    ).toEqual(duplicate("ＹＯＧＵＲＴ"));
    const after = await all(s, "staples");
    expect(after.filter((x) => x.id !== third)).toEqual(changed);
    expect(after.find((x) => x.id === third)).toMatchObject({
      storeId: drug,
      name: "yogurt",
      usualQty: 7,
    });
    expect(snapshot).toHaveLength(3);
  });

  it("相手が消した定番は変えず、移す先を作らない。消えた定番の削除は成功とする", async () => {
    const s = await sharedList(env);
    const { groupId, storeId, a, b } = setup(s);
    const id = await staple(a, groupId, storeId, "卵");
    expect(await deleteStaple(a, groupId, id)).toEqual(ok(undefined));
    expect(
      await editStaple(b, groupId, [], id, {
        storeId,
        name: "たまご",
        usualQty: 1,
      }),
    ).toEqual(err({ code: "staple-not-found" }));
    expect(
      await editStaple(b, groupId, [], id, {
        storeId,
        name: "卵",
        usualQty: 2,
      }),
    ).toEqual(err({ code: "staple-not-found" }));
    expect(await all(s, "staples")).toEqual([]);
    expect(await deleteStaple(b, groupId, id)).toEqual(ok(undefined));
  });

  it("ない購入先には登録・移動しない", async () => {
    const s = await sharedList(env);
    const { groupId, storeId, a } = setup(s);
    const closed = await store(s, "閉店");
    expect(await deleteStore(s.a, s.groupId, closed)).toEqual({
      type: "deleted",
    });
    expect(
      await addStaple(a, groupId, [], {
        storeId: closed,
        name: "卵",
        usualQty: 1,
      }),
    ).toEqual(err({ code: "store-not-found" }));
    const id = await staple(a, groupId, storeId, "卵");
    expect(
      await editStaple(a, groupId, [], id, {
        storeId: closed,
        name: "卵",
        usualQty: 1,
      }),
    ).toEqual(err({ code: "store-not-found" }));
    expect((await all(s, "staples")).map((x) => x.id)).toEqual([id]);
  });

  it("定番を変更・削除しても、リストに追加済みの商品は変わらない（FR-014）", async () => {
    const s = await sharedList(env);
    const { groupId, storeId, a } = setup(s);
    const id = await staple(a, groupId, storeId, "牛乳", 3);
    await addItem(
      s.a,
      s.groupId,
      s.listId,
      { name: "牛乳", quantity: 3, assigneeUid: "A" },
      newOpId("A"),
    );
    const items = await all(s, `lists/${s.listId}/items`);
    const moved = await editStaple(a, groupId, [], id, {
      storeId,
      name: "低脂肪乳",
      usualQty: 1,
    });
    if (!moved.ok) throw new Error(moved.error.code);
    await deleteStaple(a, groupId, moved.value);
    expect(await all(s, `lists/${s.listId}/items`)).toEqual(items);
  });
});

describe("リストの商品からの定番登録（FR-036、AC-09）", () => {
  it("利用中・終了済みのリストの商品を、リストが今参照する購入先に、いつもの数量1で登録し、リストを変えない", async () => {
    const s = await sharedList(env);
    const { groupId, storeId, b } = setup(s);
    const list = `groups/${s.groupId}/lists/${s.listId}`;
    const before = await readAsAdmin(env, list);
    expect(
      await registerItemAsStaple(b, groupId, [], storeId, " 牛乳 "),
    ).toEqual(ok(await idOf(storeId, "牛乳")));
    expect(await readAsAdmin(env, list)).toEqual(before);

    await closeList(s.a, s.groupId, s.listId);
    // 終了の後に購入先の名前を変えても、登録先は同じ購入先（今の名前）になる（AC-10）。
    expect(await renameStore(s.a, s.groupId, storeId, "食品スーパー")).toEqual({
      type: "ok",
      storeId,
    });
    const closed = await readAsAdmin(env, list);
    expect(await registerItemAsStaple(b, groupId, [], storeId, "卵")).toEqual(
      ok(await idOf(storeId, "卵")),
    );
    expect(await readAsAdmin(env, list)).toEqual(closed);
    expect(closed).toMatchObject({
      status: "closed",
      storeNameAtClose: "スーパー",
    });
    expect(
      (await all(s, "staples")).map(({ name, usualQty }) => ({
        name,
        usualQty,
      })),
    ).toEqual(
      expect.arrayContaining([
        { name: "牛乳", usualQty: 1 },
        { name: "卵", usualQty: 1 },
      ]),
    );
  });

  it("重複すれば登録せず、既存の定番を変えない", async () => {
    const s = await sharedList(env);
    const { groupId, storeId, a, b } = setup(s);
    await staple(a, groupId, storeId, "牛乳", 4);
    const before = await all(s, "staples");
    expect(await registerItemAsStaple(b, groupId, [], storeId, "牛乳")).toEqual(
      duplicate("牛乳"),
    );
    expect(await all(s, "staples")).toEqual(before);
  });
});

interface Op {
  readonly run: (
    repo: StapleRepository,
    groupId: GroupId,
  ) => Promise<Result<StapleId, { readonly code: string }>>;
  /** 変更する定番。登録なら undefined。 */
  readonly source?: StapleId;
}

interface Prepared {
  /** この回で使う購入先。ほかの回と同時に動くので、確かめるのはこれらの購入先の定番だけにする。 */
  readonly stores: readonly StoreId[];
  readonly ops: readonly [Op, Op];
}

/** 回ごとに別の購入先で競合させる（定番の登録・移動は購入先の版を進めるので、回どうしは競合させない）。 */
const pairs: Record<string, (s: ListScenario, n: string) => Promise<Prepared>> =
  {
    直接登録とリストからの登録: async (s, n) => {
      const target = await store(s, `店${n}`);
      return {
        stores: [target],
        ops: [
          {
            run: (repo, g) =>
              addStaple(repo, g, [], {
                storeId: target,
                name: `ﾖｰｸﾞﾙﾄ${n}`,
                usualQty: 2,
              }),
          },
          {
            run: (repo, g) =>
              registerItemAsStaple(repo, g, [], target, `ヨーグルト${n}`),
          },
        ],
      };
    },
    名称変更どうし: async (s, n) => {
      const { groupId, a } = setup(s);
      const target = await store(s, `店${n}`);
      const x = await staple(a, groupId, target, `x${n}`);
      const y = await staple(a, groupId, target, `y${n}`);
      return {
        stores: [target],
        ops: [
          {
            source: x,
            run: (repo, g) =>
              editStaple(repo, g, [], x, {
                storeId: target,
                name: `Milk${n}`,
                usualQty: 1,
              }),
          },
          {
            source: y,
            run: (repo, g) =>
              editStaple(repo, g, [], y, {
                storeId: target,
                name: `ｍｉｌｋ${n}`,
                usualQty: 1,
              }),
          },
        ],
      };
    },
    購入先変更どうし: async (s, n) => {
      const { groupId, a } = setup(s);
      const from1 = await store(s, `元A${n}`);
      const from2 = await store(s, `元B${n}`);
      const target = await store(s, `先${n}`);
      const p = await staple(a, groupId, from1, `egg${n}`);
      const q = await staple(a, groupId, from2, `EGG${n}`);
      return {
        stores: [from1, from2, target],
        ops: [
          {
            source: p,
            run: (repo, g) =>
              editStaple(repo, g, [], p, {
                storeId: target,
                name: `egg${n}`,
                usualQty: 1,
              }),
          },
          {
            source: q,
            run: (repo, g) =>
              editStaple(repo, g, [], q, {
                storeId: target,
                name: `EGG${n}`,
                usualQty: 1,
              }),
          },
        ],
      };
    },
    リストからの登録と名称変更: async (s, n) => {
      const { groupId, a } = setup(s);
      const target = await store(s, `店${n}`);
      const y = await staple(a, groupId, target, `y${n}`);
      return {
        stores: [target],
        ops: [
          {
            run: (repo, g) =>
              registerItemAsStaple(repo, g, [], target, `Ｔｅａ${n}`),
          },
          {
            source: y,
            run: (repo, g) =>
              editStaple(repo, g, [], y, {
                storeId: target,
                name: `tea${n}`,
                usualQty: 1,
              }),
          },
        ],
      };
    },
    名称変更と購入先変更: async (s, n) => {
      const { groupId, a } = setup(s);
      const other = await store(s, `元${n}`);
      const target = await store(s, `先${n}`);
      const x = await staple(a, groupId, target, `x${n}`);
      const q = await staple(a, groupId, other, `RICE${n}`);
      return {
        stores: [other, target],
        ops: [
          {
            source: x,
            run: (repo, g) =>
              editStaple(repo, g, [], x, {
                storeId: target,
                name: `rice${n}`,
                usualQty: 1,
              }),
          },
          {
            source: q,
            run: (repo, g) =>
              editStaple(repo, g, [], q, {
                storeId: target,
                name: `RICE${n}`,
                usualQty: 1,
              }),
          },
        ],
      };
    },
  };

describe("T-INV-07 定番の同時操作（RISK-08、P01-09）", () => {
  for (const [label, prepare] of Object.entries(pairs)) {
    it(`${label}を、表記の違う同じ名前で同時に行うと、一方だけが成立し、他方は重複で拒否されて何も変えない（${REPEAT.toString()}回）`, async () => {
      const s = await sharedList(env);
      const tally = [0, 0];
      await repeatConcurrently(
        env,
        s,
        (i) => prepare(s, i.toString()),
        async (t, { stores, ops }) => {
          const { groupId, a, b } = setup(t);
          const staplesOf = async () =>
            (await all(t, "staples")).filter((x) =>
              stores.includes(x.storeId as StoreId),
            );
          const before = await staplesOf();
          const outcome = await race(
            `定番の同時操作：${label}`,
            [ops[0].run(a, groupId), ops[1].run(b, groupId)],
            [t.a, t.b],
          );
          const codes = outcome.results.map((r) => {
            if (r.status === "rejected") return "rejected";
            return r.value.ok ? "ok" : r.value.error.code;
          });
          expect([...codes].sort()).toEqual(["ok", "staple-duplicate"]);
          const won = codes[0] === "ok" ? 0 : 1;
          tally[won]++;
          const result = outcome.results[won];
          if (result.status !== "fulfilled" || !result.value.ok)
            throw new Error("no winner");
          const written = result.value.value;
          // 拒否された側の定番は変わらず、成立した側の元の定番だけが移った。
          const after = await staplesOf();
          const source = ops[won].source;
          expect(after.filter((x) => x.id !== written)).toEqual(
            before.filter((x) => x.id !== source),
          );
          expect(after.map((x) => x.id)).toContain(written);
        },
      );
      const staples = await all(s, "staples");
      const keys = staples.map(
        (x) => `${x.storeId as string}/${x.nameKey as string}`,
      );
      expect(new Set(keys).size).toBe(keys.length);
      for (const x of staples)
        expect(x.id).toBe(await idOf(x.storeId as string, x.name as string));
      console.info(`定番の同時操作：${label}`, JSON.stringify(tally));
    });
  }
});
