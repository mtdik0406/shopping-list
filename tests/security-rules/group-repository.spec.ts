// アプリのグループの Repository（src/features/groups/infrastructure）の脱退・除外と削除を、Emulator の Rules に対して確かめる。
import type { RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createEnv,
  deleteAsAdmin,
  listAsAdmin,
  mergeAsAdmin,
} from "../support/env";
import { paths } from "../support/firestore/paths";
import {
  addItem,
  closeList,
  createList,
  newOpId,
} from "../support/poc-01/operations";
import { sharedList, type ListScenario } from "./poc-01/scenario";
import { expectGroupGone, populatedGroup } from "./poc-04/scenario";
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

describe("グループの削除（FR-008、ADR 0021）", () => {
  const A = "A" as UserUid;
  const B = "B" as UserUid;

  it("削除されるリスト（履歴を含む）・定番・購入先を数える", async () => {
    const s = await populatedGroup(env, { member: true });
    const repo = firestoreGroupRepository(s.db("A"));
    expect(await repo.countContents(s.groupId as GroupId)).toEqual({
      lists: 2,
      staples: 1,
      stores: 1,
    });
  });

  it("削除中のリストは、消える途中なので数えない", async () => {
    const s = await populatedGroup(env, { member: true });
    await mergeAsAdmin(env, paths(s.groupId).list(s.activeListId), {
      status: "deleting",
    });
    const repo = firestoreGroupRepository(s.db("A"));
    expect((await repo.countContents(s.groupId as GroupId)).lists).toBe(1);
  });

  it("始めてから消し終えると、削除済みの印のほかに何も残らず、管理者の所属の印が消える", async () => {
    const s = await populatedGroup(env, { member: true });
    const groupId = s.groupId as GroupId;
    const repo = firestoreGroupRepository(s.db("A"));
    await repo.startDeletion(groupId);
    await repo.finishDeletion(groupId, A);
    await expectGroupGone(env, s.groupId, ["A"]);
  });

  it("期限切れの招待に宛先が残る1人のグループも、消し終える", async () => {
    const s = await populatedGroup(env, { member: false });
    const groupId = s.groupId as GroupId;
    const repo = firestoreGroupRepository(s.db("A"));
    await repo.startDeletion(groupId);
    await repo.finishDeletion(groupId, A);
    await expectGroupGone(env, s.groupId, ["A"]);
  });

  it("配下の途中で止まった削除を、別の端末で開き直すと消し終える", async () => {
    const s = await populatedGroup(env, { member: true });
    const groupId = s.groupId as GroupId;
    await firestoreGroupRepository(s.db("A")).startDeletion(groupId);
    // 商品の一部だけを消した状態で止まったものとする。
    const [first] = await listAsAdmin(
      env,
      paths(s.groupId).items(s.activeListId),
    );
    await deleteAsAdmin(
      env,
      paths(s.groupId).item(s.activeListId, String(first.id)),
    );

    const reopened = firestoreGroupRepository(s.db("A", 1));
    expect(await reopened.findMembership(A)).toEqual({
      type: "deleting",
      groupId,
    });
    await reopened.finishDeletion(groupId, A);
    await expectGroupGone(env, s.groupId, ["A"]);
  });

  it("削除が始まると、相手は所属を読めず、所属の印を消せる", async () => {
    const s = await populatedGroup(env, { member: true });
    await firestoreGroupRepository(s.db("A")).startDeletion(
      s.groupId as GroupId,
    );
    const partner = firestoreGroupRepository(s.db("B"));
    expect(await partner.findMembership(B)).toEqual({ type: "lost" });
    await partner.clearMembership(B);
    expect(await partner.findMembership(B)).toEqual({ type: "none" });
  });
});
