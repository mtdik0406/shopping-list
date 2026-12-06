import { describe, expect, it, vi } from "vitest";
import type { ShoppingListRepository } from "@/features/shopping-lists/application/shopping-list-repository";
import { togglePurchased } from "@/features/shopping-lists/application/toggle-purchased";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { UserUid } from "@/features/groups/domain/user-uid";
import type { ItemId } from "@/features/shopping-lists/domain/item";
import type { ListId } from "@/features/shopping-lists/domain/list";
import type { StoreId } from "@/features/stores/domain/store";

const target = {
  groupId: "g1" as GroupId,
  listId: "l1" as ListId,
  viewerUid: "a" as UserUid,
};
const base = { name: "11月23日（月）", storeId: "s1" as StoreId };
const item = {
  id: "i1" as ItemId,
  name: "牛乳",
  quantity: 2,
  assigneeUid: "b" as UserUid,
  purchased: false,
};

function repository() {
  return {
    observeList: vi.fn(() => () => undefined),
    observeItems: vi.fn(() => () => undefined),
    setPurchased: vi.fn(() => Promise.resolve()),
  } satisfies ShoppingListRepository;
}

describe("購入チェック（FR-024）", () => {
  it("相手の担当でも切り替え、自分の操作 ID を書く", async () => {
    const lists = repository();
    const result = togglePurchased(
      lists,
      target,
      { ...base, status: "active" },
      item,
      "x1",
    );
    expect(result.ok).toBe(true);
    if (result.ok) await result.value;
    expect(lists.setPurchased).toHaveBeenCalledWith(
      "g1",
      "l1",
      "i1",
      true,
      "a:x1",
    );
  });

  it("購入済みなら未購入に戻す", () => {
    const lists = repository();
    togglePurchased(
      lists,
      target,
      { ...base, status: "active" },
      { ...item, purchased: true },
      "x2",
    );
    expect(lists.setPurchased).toHaveBeenCalledWith(
      "g1",
      "l1",
      "i1",
      false,
      "a:x2",
    );
  });

  it("終了済みのリストには書かない（FR-025）", () => {
    const lists = repository();
    const result = togglePurchased(
      lists,
      target,
      { ...base, status: "closed", storeNameAtClose: "店" },
      item,
    );
    expect(result).toEqual({ ok: false, error: { code: "list-not-active" } });
    expect(lists.setPurchased).not.toHaveBeenCalled();
  });
});
