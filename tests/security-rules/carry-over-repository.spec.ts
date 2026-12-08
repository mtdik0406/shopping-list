// アプリのリストの Repository（src/features/shopping-lists/infrastructure）の引き継ぎを、Emulator の Rules に対して確かめる。
// Emulator は Rules のアクセスの呼び出しの上限（まとめた書き込みで20回）で拒否しなかったので、商品の数を変えた試験は上限の確認にならない。
import type { RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createEnv,
  deleteAsAdmin,
  listAsAdmin,
  mergeAsAdmin,
  readAsAdmin,
} from "../support/env";
import { sha256Hex } from "../support/firestore/hash";
import { closeList } from "../support/poc-01/operations";
import { sharedList, type ListScenario } from "./poc-01/scenario";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { UserUid } from "@/features/groups/domain/user-uid";
import { parseNewItem } from "@/features/shopping-lists/domain/item";
import type { ListId, ListName } from "@/features/shopping-lists/domain/list";
import { newOpId } from "@/features/shopping-lists/domain/op-id";
import { MAX_QUANTITY } from "@/features/shopping-lists/domain/quantity";
import { firestoreShoppingListRepository } from "@/features/shopping-lists/infrastructure/firestore-shopping-list-repository";
import type { StoreId } from "@/features/stores/domain/store";
import { toNameKey } from "@/shared/domain/product-name";
import { err, ok } from "@/shared/utils/result";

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

const MEMBERS = ["A", "B"] as UserUid[];

function newItems(count: number) {
  return Array.from({ length: count }, (_, i) => {
    const item = parseNewItem(
      {
        name: `商品${String(i + 1)}`,
        quantity: (i % MAX_QUANTITY) + 1,
        assigneeUid: i % 2 === 0 ? ("A" as UserUid) : ("B" as UserUid),
      },
      MEMBERS,
    );
    if (!item.ok) throw new Error(item.error.code);
    return item.value;
  });
}

function carry(s: ListScenario, count: number, id?: ListId) {
  const repo = firestoreShoppingListRepository(s.b);
  const groupId = s.groupId as GroupId;
  return repo.createWithItems(
    groupId,
    s.listId as ListId,
    {
      id: id ?? repo.newListId(groupId),
      name: "12/6" as ListName,
      storeId: s.storeId as StoreId,
    },
    newItems(count),
    newOpId("B" as UserUid, "carry"),
  );
}

describe("引き継ぎ（FR-027・028）", () => {
  it.each([1, 5, 11, 30])(
    "%i品を、新しいリストと同じ書き込みで作る。元のリストは変えない",
    async (count) => {
      const s = await sharedList(env);
      await closeList(s.a, s.groupId, s.listId);
      const sourcePath = `groups/${s.groupId}/lists/${s.listId}`;
      const sourceBefore = await readAsAdmin(env, sourcePath);
      const storePath = `groups/${s.groupId}/stores/${s.storeId}`;
      const storeRevision = (await readAsAdmin(env, storePath))
        ?.revision as number;

      const result = await carry(s, count);
      if (!result.ok) throw new Error(result.error.code);

      const listPath = `groups/${s.groupId}/lists/${result.value}`;
      expect(await readAsAdmin(env, listPath)).toMatchObject({
        name: "12/6",
        storeId: s.storeId,
        status: "active",
        revision: 0,
      });
      const items = await listAsAdmin(env, `${listPath}/items`);
      expect(items).toHaveLength(count);
      const first = items.find((item) => item.name === "商品1");
      expect(first).toMatchObject({
        id: await sha256Hex(toNameKey("商品1")),
        quantity: 1,
        assigneeUid: "A",
        purchased: false,
        lastOpId: "B:carry",
      });
      expect(await listAsAdmin(env, `${listPath}/ops`)).toEqual([]);
      expect(await readAsAdmin(env, sourcePath)).toEqual(sourceBefore);
      expect((await readAsAdmin(env, storePath))?.revision).toBe(
        storeRevision + 1,
      );
    },
  );

  it("同じ ID で押し直すと、前の試みで作ったリストを返し、2つ目を作らない", async () => {
    const s = await sharedList(env);
    const id = firestoreShoppingListRepository(s.b).newListId(
      s.groupId as GroupId,
    );
    expect(await carry(s, 2, id)).toEqual(ok(id));
    const storePath = `groups/${s.groupId}/stores/${s.storeId}`;
    const storeBefore = await readAsAdmin(env, storePath);

    expect(await carry(s, 5, id)).toEqual(ok(id));
    expect(await listAsAdmin(env, `groups/${s.groupId}/lists`)).toHaveLength(2);
    expect(
      await listAsAdmin(env, `groups/${s.groupId}/lists/${id}/items`),
    ).toHaveLength(2);
    expect(await readAsAdmin(env, storePath)).toEqual(storeBefore);
  });

  it("元のリストが削除中なら作らない（FR-026・037）", async () => {
    const s = await sharedList(env);
    await mergeAsAdmin(env, `groups/${s.groupId}/lists/${s.listId}`, {
      status: "deleting",
    });
    expect(await carry(s, 1)).toEqual(err({ code: "source-missing" }));
    expect(await listAsAdmin(env, `groups/${s.groupId}/lists`)).toHaveLength(1);
  });

  it("元のリストが消し終えられていたら作らない（FR-026・037）", async () => {
    const s = await sharedList(env);
    await deleteAsAdmin(env, `groups/${s.groupId}/lists/${s.listId}`);
    expect(await carry(s, 1)).toEqual(err({ code: "source-missing" }));
    expect(await listAsAdmin(env, `groups/${s.groupId}/lists`)).toEqual([]);
  });
});
