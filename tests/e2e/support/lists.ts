// アプリの E2E で、入力欄からの追加を通さずに、Rules を外してリストと商品を置く操作。
import type { RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { Timestamp } from "firebase/firestore";
import { listAsAdmin, readAsAdmin, setAsAdmin } from "../../support/env";
import { itemDoc, listDoc, storeDoc } from "../../support/firestore/documents";
import { sha256Hex } from "../../support/firestore/hash";
import { paths, randomAutoId } from "../../support/firestore/paths";

export const LIST_NAME = "11月23日（月）";

export interface SeedItem {
  readonly name: string;
  readonly assigneeUid: string;
  readonly quantity?: number;
  readonly purchased?: boolean;
}

export interface SeedListOptions {
  readonly status?: "active" | "closed" | "deleting";
  /** 省くと、購入先「スーパー」を新しく置く。 */
  readonly storeId?: string;
  readonly storeNameAtClose?: string;
}

export async function seedList(
  env: RulesTestEnvironment,
  groupId: string,
  items: readonly SeedItem[],
  {
    status = "active",
    storeId,
    storeNameAtClose = "スーパー",
  }: SeedListOptions = {},
) {
  const p = paths(groupId);
  const store = storeId ?? randomAutoId();
  if (storeId === undefined)
    await setAsAdmin(env, p.store(store), storeDoc("スーパー", "fish"));
  const listId = randomAutoId();
  const now = Timestamp.now();
  await setAsAdmin(env, p.list(listId), {
    ...listDoc(LIST_NAME, store, now),
    status,
    ...(status === "closed" ? { storeNameAtClose, closedAt: now } : {}),
  });
  const itemPath = async (name: string) =>
    p.item(listId, await sha256Hex(name));
  for (const item of items)
    await setAsAdmin(env, await itemPath(item.name), {
      ...itemDoc(
        {
          name: item.name,
          nameKey: item.name,
          quantity: item.quantity ?? 1,
          assigneeUid: item.assigneeUid,
        },
        `${item.assigneeUid}:seed`,
        now,
      ),
      purchased: item.purchased ?? false,
    });
  return {
    listId,
    storeId: store,
    listPath: p.list(listId),
    itemPath,
    list: () => readAsAdmin(env, p.list(listId)),
    item: async (name: string) => readAsAdmin(env, await itemPath(name)),
    items: () => listAsAdmin(env, p.items(listId)),
  };
}
