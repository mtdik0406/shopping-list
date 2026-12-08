import type { RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { expect } from "vitest";
import { EXPIRED_AGE } from "../../support/constants";
import { readAsAdmin } from "../../support/env";
import { paths, userPath } from "../../support/firestore/paths";
import { remainingUnder } from "../../support/firestore/remaining";
import {
  addItem,
  closeList,
  createList,
  createStaple,
  createStore,
  newOpId,
} from "../../support/poc-01/operations";
import { joinByInvitation } from "../../support/poc-02/operations";
import { groupWithInvitation, type Scenario } from "../../support/scenario";
import { setInvitationAge } from "../poc-02/scenario";

export interface Populated extends Scenario {
  activeListId: string;
}

/**
 * validation.md PoC-04 のグループ：利用中のリスト・履歴・購入先・定番・呼び名を持つメンバーがある。
 * member が true なら B が参加済み、false なら B 宛ての招待が期限切れで宛先が残る。
 */
export async function populatedGroup(
  env: RulesTestEnvironment,
  { member }: { member: boolean },
): Promise<Populated> {
  const s = await groupWithInvitation(env);
  if (member)
    await joinByInvitation(s.db("B"), "B", s.groupId, s.invitationId, "B");
  else await setInvitationAge(env, s.groupId, s.invitationId, EXPIRED_AGE);
  const a = s.db("A");
  const store = await createStore(a, s.groupId, "スーパー");
  if (store.type !== "ok") throw new Error(store.type);
  await createStaple(a, s.groupId, {
    storeId: store.storeId,
    name: "牛乳",
    usualQty: 1,
  });
  const lists: string[] = [];
  // 利用中のリストは、削除の1回の書き込みの上限（10件）まで商品を持たせ、Rules の呼び出しの上限を試す。
  for (const [name, count] of [
    ["利用中", 10],
    ["履歴", 1],
  ] as const) {
    const listId = await createList(a, s.groupId, store.storeId, name);
    for (let i = 0; i < count; i++) {
      const added = await addItem(
        a,
        s.groupId,
        listId,
        { name: `卵${i.toString()}`, quantity: 1, assigneeUid: "A" },
        newOpId("A"),
      );
      if (added.type !== "added") throw new Error(added.type);
    }
    lists.push(listId);
  }
  await closeList(a, s.groupId, lists[1] ?? "");
  return { ...s, activeListId: lists[0] ?? "" };
}

/** グループは削除済みの印だけになり、配下に何も残らず、指定した利用者の所属の印がない。 */
export async function expectGroupGone(
  env: RulesTestEnvironment,
  groupId: string,
  uids: readonly string[],
) {
  const group = paths(groupId).group;
  expect(await remainingUnder(group)).toEqual([group]);
  expect(await readAsAdmin(env, group)).toEqual({
    status: "deleted",
    memberUids: [],
  });
  for (const uid of uids) {
    expect((await readAsAdmin(env, userPath(uid)))?.currentGroupId).toBeNull();
  }
}
