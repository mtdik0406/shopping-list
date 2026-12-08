// アプリのグループの Repository（src/features/groups/infrastructure）の脱退・除外を、Emulator の Rules に対して確かめる。
import type { RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createEnv, listAsAdmin } from "../support/env";
import {
  addItem,
  closeList,
  createList,
  newOpId,
} from "../support/poc-01/operations";
import { sharedList, type ListScenario } from "./poc-01/scenario";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { UserUid } from "@/features/groups/domain/user-uid";
import { firestoreGroupRepository } from "@/features/groups/infrastructure/firestore-group-repository";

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

async function add(s: ListScenario, listId: string, name: string, uid: string) {
  const result = await addItem(
    s.a,
    s.groupId,
    listId,
    { name, quantity: 1, assigneeUid: uid },
    newOpId("A"),
  );
  if (result.type !== "added") throw new Error(result.type);
}

/** 利用中のリスト L に B の担当2件と A の担当1件、終了済みのリストに B の担当1件を置く。 */
async function withAssignments(): Promise<
  ListScenario & { closedListId: string }
> {
  const s = await sharedList(env);
  await add(s, s.listId, "牛乳", "B");
  await add(s, s.listId, "卵", "B");
  await add(s, s.listId, "豆腐", "A");
  const closedListId = await createList(s.a, s.groupId, s.storeId, "12/4");
  await add(s, closedListId, "納豆", "B");
  const closed = await closeList(s.a, s.groupId, closedListId);
  if (closed.type !== "ok") throw new Error(closed.type);
  return { ...s, closedListId };
}

function assignees(s: ListScenario, listId: string) {
  return listAsAdmin(env, `groups/${s.groupId}/lists/${listId}/items`).then(
    (items) =>
      Object.fromEntries(items.map((item) => [item.name, item.assigneeUid])),
  );
}

describe("脱退・除外の担当の付け替え（FR-007）", () => {
  it("利用中のリストの、対象者が担当の商品だけを数える", async () => {
    const s = await withAssignments();
    const repo = firestoreGroupRepository(s.a);
    expect(
      await repo.countActiveAssignments(s.groupId as GroupId, "B" as UserUid),
    ).toBe(2);
  });

  it("数えた商品だけを管理者へ付け替え、終了済みのリストは変えない", async () => {
    const s = await withAssignments();
    const repo = firestoreGroupRepository(s.a);
    await repo.removeMember(
      s.groupId as GroupId,
      "A" as UserUid,
      "B" as UserUid,
    );
    expect(await assignees(s, s.listId)).toEqual({
      牛乳: "A",
      卵: "A",
      豆腐: "A",
    });
    expect(await assignees(s, s.closedListId)).toEqual({ 納豆: "B" });
  });
});
