// アプリの購入先の Repository（src/features/stores/infrastructure）を、Emulator の Rules に対して確かめる。
// 方式の検証（P01-11・12）は poc-01/stores.spec.ts。ここでは、アプリの実装がその方式どおりに書くことを確かめる。
import type { RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { deleteDoc, doc } from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { REPEAT } from "../support/constants";
import {
  createEnv,
  listAsAdmin,
  mergeAsAdmin,
  readAsAdmin,
} from "../support/env";
import { sha256Hex } from "../support/firestore/hash";
import {
  closeList,
  createList,
  createStaple,
  deleteList,
} from "../support/poc-01/operations";
import { value } from "../support/race";
import {
  race,
  repeatConcurrently,
  sharedList,
  type ListScenario,
} from "./poc-01/scenario";
import type { GroupId } from "@/features/groups/domain/group-id";
import { addStore, editStore } from "@/features/stores/application/save-store";
import type {
  DeleteStoreError,
  StoreRepository,
} from "@/features/stores/application/store-repository";
import type { StoreId, StoreName } from "@/features/stores/domain/store";
import { firestoreStoreRepository } from "@/features/stores/infrastructure/firestore-store-repository";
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
    a: firestoreStoreRepository(s.a),
    b: firestoreStoreRepository(s.b),
  };
}

async function add(repo: StoreRepository, groupId: GroupId, name: string) {
  const result = await addStore(repo, groupId, [], { name, iconKey: null });
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}

function referencedIds(
  repo: StoreRepository,
  groupId: GroupId,
): Promise<ReadonlySet<StoreId>> {
  return new Promise((resolve, reject) => {
    const stop = repo.observeReferencedIds(groupId, {
      next: (value) => {
        stop();
        resolve(value);
      },
      error: (error) => {
        stop();
        reject(new Error(error.code));
      },
    });
  });
}

describe("購入先の追加・名称変更・アイコンの変更（FR-011）", () => {
  it("前後の空白を除いた名前で、名前の索引と一緒に作り、変える", async () => {
    const s = await sharedList(env);
    const { groupId, a, b } = setup(s);
    const created = await addStore(a, groupId, [], {
      name: " ホームセンター　",
      iconKey: "tool",
    });
    if (!created.ok) throw new Error(created.error.code);
    const path = `groups/${s.groupId}/stores/${created.value}`;
    expect(await readAsAdmin(env, path)).toEqual({
      name: "ホームセンター",
      iconKey: "tool",
      revision: 0,
    });
    expect(
      await readAsAdmin(
        env,
        `groups/${s.groupId}/storeNames/${await sha256Hex("ホームセンター")}`,
      ),
    ).toEqual({ storeId: created.value });

    // 相手もアイコンだけを変えられる。名前の索引は変えない。
    expect(
      await b.update(groupId, created.value, {
        name: "ホームセンター" as StoreName,
        iconKey: null,
      }),
    ).toEqual(ok(undefined));
    expect(await readAsAdmin(env, path)).toMatchObject({ iconKey: null });

    expect(
      await editStore(b, groupId, [], created.value, {
        name: "DIY ",
        iconKey: "home",
      }),
    ).toEqual(ok(undefined));
    expect(await readAsAdmin(env, path)).toEqual({
      name: "DIY",
      iconKey: "home",
      revision: 0,
    });
    const index = await all(s, "storeNames");
    expect(index.map((x) => x.storeId).sort()).toEqual(
      [s.storeId, created.value].sort(),
    );
    expect(index.find((x) => x.storeId === created.value)?.id).toBe(
      await sha256Hex("DIY"),
    );
  });

  it("表示中の一覧が古くても、前後の空白が違う同じ名前の追加・変更は拒否し、既存の値を変えない", async () => {
    const s = await sharedList(env);
    const { groupId, b } = setup(s);
    const drug = await add(b, groupId, "薬局");
    expect(
      await addStore(b, groupId, [], { name: "スーパー　", iconKey: null }),
    ).toEqual(err({ code: "store-duplicate" }));
    expect(
      await editStore(b, groupId, [], drug, {
        name: " スーパー",
        iconKey: null,
      }),
    ).toEqual(err({ code: "store-duplicate" }));
    expect((await all(s, "stores")).map((x) => x.name).sort()).toEqual([
      "スーパー",
      "薬局",
    ]);
    expect(await all(s, "storeNames")).toHaveLength(2);
  });

  it("相手が消した購入先は変えられない", async () => {
    const s = await sharedList(env);
    const { groupId, a, b } = setup(s);
    const gone = await add(a, groupId, "閉店");
    expect(await a.delete(groupId, gone)).toEqual(ok(undefined));
    expect(
      await b.update(groupId, gone, {
        name: "閉店" as StoreName,
        iconKey: "gift",
      }),
    ).toEqual(err({ code: "store-not-found" }));
    expect(await b.delete(groupId, gone)).toEqual(ok(undefined));
  });

  it(`前後の空白が違う同じ名前を同時に追加すると、1件だけ作る（${REPEAT.toString()}回）`, async () => {
    const s = await sharedList(env);
    await repeatConcurrently(
      env,
      s,
      () => Promise.resolve(),
      async (t, _, i) => {
        const { groupId, a, b } = setup(t);
        const name = `店${i.toString()}`;
        const outcome = await race(
          "購入先の同時追加",
          [
            addStore(a, groupId, [], { name: ` ${name}`, iconKey: null }),
            addStore(b, groupId, [], { name: name + "\u3000", iconKey: null }),
          ],
          [t.a, t.b],
        );
        expect(
          outcome.results.map((r) => (value(r).ok ? "ok" : "dup")).sort(),
        ).toEqual(["dup", "ok"]);
      },
    );
    const names = (await all(s, "stores")).map((x) => x.name as string);
    expect(new Set(names).size).toBe(names.length);
    expect(await all(s, "storeNames")).toHaveLength(names.length);
  });

  it(`別々の購入先を、前後の空白が違う同じ名前へ同時に変えると、1件だけ変わる（${REPEAT.toString()}回）`, async () => {
    const s = await sharedList(env);
    await repeatConcurrently(
      env,
      s,
      async (i) => {
        const { groupId, a } = setup(s);
        return {
          x: await add(a, groupId, `x${i.toString()}`),
          y: await add(a, groupId, `y${i.toString()}`),
        };
      },
      async (t, { x, y }, i) => {
        const { groupId, a, b } = setup(t);
        const name = `z${i.toString()}`;
        const outcome = await race(
          "購入先の同時名称変更",
          [
            editStore(a, groupId, [], x, { name: ` ${name}`, iconKey: "cart" }),
            editStore(b, groupId, [], y, { name: `${name} `, iconKey: "fish" }),
          ],
          [t.a, t.b],
        );
        expect(
          outcome.results.map((r) => (value(r).ok ? "ok" : "dup")).sort(),
        ).toEqual(["dup", "ok"]);
      },
    );
    const stores = await all(s, "stores");
    const names = stores.map((x) => x.name as string);
    expect(new Set(names).size).toBe(names.length);
    const index = await all(s, "storeNames");
    expect(index).toHaveLength(names.length);
    for (const store of stores)
      expect(index.find((x) => x.storeId === store.id)?.id).toBe(
        await sha256Hex(store.name as string),
      );
  });
});

describe("購入先の削除（FR-012）", () => {
  it("利用中・終了済みのリストと定番から参照される購入先は消さず、参照がなければ索引と一緒に消す", async () => {
    const s = await sharedList(env);
    const { groupId, b } = setup(s);
    const storeId = s.storeId as StoreId;
    const inUse = err({ code: "store-in-use" });
    expect(await b.delete(groupId, storeId)).toEqual(inUse);
    await closeList(s.a, s.groupId, s.listId);
    expect(await b.delete(groupId, storeId)).toEqual(inUse);
    await deleteList(s.a, s.groupId, s.listId);

    const staple = await createStaple(s.a, s.groupId, {
      storeId,
      name: "卵",
      usualQty: 1,
    });
    if (staple.type !== "ok") throw new Error(staple.type);
    expect(await b.delete(groupId, storeId)).toEqual(inUse);
    expect(await all(s, "stores")).toHaveLength(1);
    await deleteDoc(doc(s.a, `groups/${s.groupId}/staples/${staple.stapleId}`));

    expect(await b.delete(groupId, storeId)).toEqual(ok(undefined));
    expect(await all(s, "stores")).toHaveLength(0);
    expect(await all(s, "storeNames")).toHaveLength(0);
    await add(b, groupId, "スーパー");
  });

  it("削除中のリストだけが参照する購入先は、使用中と表示せず、削除できる", async () => {
    const s = await sharedList(env);
    const { groupId, b } = setup(s);
    const storeId = s.storeId as StoreId;
    // 削除の途中で止まったリスト（状態は deleting のまま残る）。
    await mergeAsAdmin(env, `groups/${s.groupId}/lists/${s.listId}`, {
      status: "deleting",
    });
    expect(await referencedIds(b, groupId)).toEqual(new Set());
    expect(await b.delete(groupId, storeId)).toEqual(ok(undefined));
    expect(await all(s, "stores")).toHaveLength(0);
  });

  it(`削除とリストの作成を同時に行っても、参照される購入先は消えない（${REPEAT.toString()}回）`, async () => {
    const s = await sharedList(env);
    const tally: Record<string, number> = {};
    await repeatConcurrently(
      env,
      s,
      async (i) => add(setup(s).a, s.groupId as GroupId, `店${i.toString()}`),
      async (t, target, i) => {
        const { groupId, a } = setup(t);
        const outcome = await race<Result<void, DeleteStoreError> | string>(
          "購入先の削除とリストの作成",
          [
            a.delete(groupId, target),
            createList(t.b, t.groupId, target, `L${i.toString()}`),
          ],
          [t.a, t.b],
        );
        const deleted = (
          value(outcome.results[0]) as Result<void, DeleteStoreError>
        ).ok;
        const listed = outcome.results[1]?.status === "fulfilled";
        const key = `削除=${String(deleted)}:作成=${String(listed)}`;
        tally[key] = (tally[key] ?? 0) + 1;
        expect(deleted && listed).toBe(false);
        const exists =
          (await readAsAdmin(env, `groups/${t.groupId}/stores/${target}`)) !==
          undefined;
        expect(exists).toBe(!deleted);
      },
    );
    console.info("購入先の削除とリストの作成", JSON.stringify(tally));
  });
});

describe("使用中の表示（ui.md S-22）", () => {
  it("リスト（状態を問わない）と定番が参照する購入先の ID を返す", async () => {
    const s = await sharedList(env);
    const { groupId, a } = setup(s);
    const drug = await add(a, groupId, "薬局");
    const unused = await add(a, groupId, "未使用");
    await closeList(s.a, s.groupId, s.listId);
    const staple = await createStaple(s.a, s.groupId, {
      storeId: drug,
      name: "目薬",
      usualQty: 1,
    });
    if (staple.type !== "ok") throw new Error(staple.type);

    const ids = await referencedIds(a, groupId);
    expect([...ids].sort()).toEqual([s.storeId, drug].sort());
    expect(ids.has(unused)).toBe(false);
  });
});
