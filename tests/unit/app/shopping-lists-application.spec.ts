import { describe, expect, it, vi } from "vitest";
import { itemId, storeId } from "../domain/ids";
import {
  addToList,
  undoAddToList,
} from "@/features/shopping-lists/application/add-item";
import { changeListStore } from "@/features/shopping-lists/application/change-list-store";
import { closeList } from "@/features/shopping-lists/application/close-list";
import {
  deleteListItem,
  editListItem,
} from "@/features/shopping-lists/application/edit-item";
import {
  carryOverToNewList,
  newCarryOverAttempt,
} from "@/features/shopping-lists/application/carry-over";
import { createList } from "@/features/shopping-lists/application/create-list";
import type {
  ListAccess,
  SetPurchasedError,
  ShoppingListRepository,
} from "@/features/shopping-lists/application/shopping-list-repository";
import { togglePurchased } from "@/features/shopping-lists/application/toggle-purchased";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { UserUid } from "@/features/groups/domain/user-uid";
import type { ItemId } from "@/features/shopping-lists/domain/item";
import type { ListId } from "@/features/shopping-lists/domain/list";
import type { OpId } from "@/features/shopping-lists/domain/op-id";
import type { Quantity } from "@/features/shopping-lists/domain/quantity";
import type { StoreId } from "@/features/stores/domain/store";
import { err, ok, type Result } from "@/shared/utils/result";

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
  createdAt: null,
  lastOpId: "a:op",
};

function repository() {
  return {
    observeAll: vi.fn(() => () => undefined),
    observeList: vi.fn(() => () => undefined),
    observeItems: vi.fn(() => () => undefined),
    setPurchased: vi.fn((): Promise<Result<void, SetPurchasedError>> =>
      Promise.resolve(ok(undefined)),
    ),
    readServerState: vi.fn((): Promise<ListAccess> =>
      Promise.resolve("active"),
    ),
    create: vi.fn(() => Promise.resolve(ok(target.listId))),
    newListId: vi.fn(() => "l2" as ListId),
    createWithItems: vi.fn(() => Promise.resolve(ok("l2" as ListId))),
    changeStore: vi.fn(() => Promise.resolve(ok(undefined))),
    close: vi.fn(() => Promise.resolve(ok(undefined))),
    delete: vi.fn(() => Promise.resolve(ok(undefined))),
    finishPendingDeletions: vi.fn(() => Promise.resolve()),
    addOrMerge: vi.fn(() =>
      Promise.resolve(
        ok({ type: "added", itemId: itemId("i9"), name: "卵" } as const),
      ),
    ),
    undoAddition: vi.fn(() => Promise.resolve(ok(undefined))),
    editItem: vi.fn(() => Promise.resolve(ok(itemId("i9")))),
    deleteItem: vi.fn(() => Promise.resolve(ok(undefined))),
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
    if (result.ok) expect(await result.value).toEqual({ type: "confirmed" });
    expect(lists.readServerState).not.toHaveBeenCalled();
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

describe("拒否された購入チェック（FR-034・037、ADR 0016）", () => {
  it.each([
    ["closed", { type: "unreflected", reason: "closed" }],
    ["gone", { type: "unreflected", reason: "deleted" }],
    ["active", { type: "unreflected", reason: "unknown" }],
    ["no-access", { type: "no-access" }],
  ] as const)(
    "拒否の後にサーバーのリストが %s なら %j",
    async (state, outcome) => {
      const lists = repository();
      lists.setPurchased.mockResolvedValue(err({ code: "rejected" }));
      lists.readServerState.mockResolvedValue(state);
      const result = togglePurchased(
        lists,
        target,
        { ...base, status: "active" },
        item,
      );
      if (!result.ok) throw new Error("書き込まなかった");
      expect(await result.value).toEqual(outcome);
      expect(lists.readServerState).toHaveBeenCalledWith("g1", "l1");
    },
  );
});

describe("拒否の後にリストを読めないとき", () => {
  it("理由を決めずに、反映されていないことを返す", async () => {
    const lists = repository();
    lists.setPurchased.mockResolvedValue(err({ code: "rejected" }));
    lists.readServerState.mockRejectedValue(new Error("unavailable"));
    const result = togglePurchased(
      lists,
      target,
      { ...base, status: "active" },
      item,
    );
    if (!result.ok) throw new Error("書き込まなかった");
    expect(await result.value).toEqual({
      type: "unreflected",
      reason: "unknown",
    });
  });
});

describe("買い物を終える（FR-025）", () => {
  it("利用中のリストを終える", async () => {
    const lists = repository();
    const result = await closeList(lists, target.groupId, target.listId, {
      ...base,
      status: "active",
    });
    expect(result).toEqual(ok(undefined));
    expect(lists.close).toHaveBeenCalledWith("g1", "l1");
  });

  it("終了済みのリストは終えない（再開もしない）", async () => {
    const lists = repository();
    const result = await closeList(lists, target.groupId, target.listId, {
      ...base,
      status: "closed",
      storeNameAtClose: "店",
    });
    expect(result).toEqual(err({ code: "list-not-active" }));
    expect(lists.close).not.toHaveBeenCalled();
  });
});

describe("リストの作成（FR-016）", () => {
  const today = { year: 2026, month: 11, day: 23 };

  it("名前が空なら購入予定日を名前にして作成する", async () => {
    const lists = repository();
    const result = await createList(
      lists,
      target.groupId,
      {
        storeId: storeId("s1"),
        name: " ",
        purchaseDate: { year: 2026, month: 11, day: 24 },
      },
      today,
    );
    expect(result).toEqual(ok(target.listId));
    expect(lists.create).toHaveBeenCalledWith(target.groupId, {
      name: "11月24日（火）",
      storeId: "s1",
    });
  });

  it("名前の前後の空白を除いて作成する", async () => {
    const lists = repository();
    await createList(
      lists,
      target.groupId,
      {
        storeId: storeId("s1"),
        name: " 週末 ",
        purchaseDate: { year: 2026, month: 11, day: 24 },
      },
      today,
    );
    expect(lists.create).toHaveBeenCalledWith(target.groupId, {
      name: "週末",
      storeId: "s1",
    });
  });

  it("名前が50文字を超えると作成しない", async () => {
    const lists = repository();
    const result = await createList(
      lists,
      target.groupId,
      {
        storeId: storeId("s1"),
        name: "あ".repeat(51),
        purchaseDate: { year: 2026, month: 11, day: 24 },
      },
      today,
    );
    expect(result).toEqual({
      ok: false,
      error: { code: "name-too-long", length: 51, max: 50 },
    });
    expect(lists.create).not.toHaveBeenCalled();
  });

  it("購入予定日が過去なら作成しない（ui.md S-11）", async () => {
    const lists = repository();
    const result = await createList(
      lists,
      target.groupId,
      {
        storeId: storeId("s1"),
        name: "",
        purchaseDate: { year: 2026, month: 11, day: 22 },
      },
      today,
    );
    expect(result).toEqual({ ok: false, error: { code: "date-past" } });
    expect(lists.create).not.toHaveBeenCalled();
  });
});

describe("未購入を新しいリストへ（FR-027・028、AC-18）", () => {
  const today = { year: 2026, month: 11, day: 23 };
  const members = { uids: ["a", "b"] as UserUid[], operator: "a" as UserUid };
  const egg = { ...item, id: itemId("i2"), name: "卵", purchased: true };
  const tofu = { ...item, id: itemId("i3"), name: "豆腐", quantity: 1 };
  const attempt = { listId: "l2" as ListId, unique: "u1" };
  const source = {
    id: target.listId,
    list: {
      ...base,
      status: "closed" as const,
      storeNameAtClose: "スーパー",
    },
    items: [item, egg, tofu],
  };

  it("選んだ未購入だけを、元と同じ購入先の新しいリストへ写す。名前が空なら明日の日付", async () => {
    const lists = repository();
    const result = await carryOverToNewList(
      lists,
      target.groupId,
      source,
      { selectedIds: new Set([item.id, egg.id]), name: "" },
      members,
      today,
      { listId: "l2" as ListId, unique: "u1" },
    );
    expect(result).toEqual(ok("l2"));
    expect(lists.createWithItems).toHaveBeenCalledWith(
      target.groupId,
      target.listId,
      { id: "l2", name: "11月24日（火）", storeId: "s1" },
      [{ name: "牛乳", quantity: 2, assigneeUid: "b", purchased: false }],
      "a:u1",
    );
  });

  it("何も選んでいない・名前が長すぎるときは作らない", async () => {
    const lists = repository();
    expect(
      await carryOverToNewList(
        lists,
        target.groupId,
        source,
        { selectedIds: new Set([egg.id]), name: "" },
        members,
        today,
        attempt,
      ),
    ).toEqual(err({ code: "nothing-selected" }));
    expect(
      await carryOverToNewList(
        lists,
        target.groupId,
        source,
        { selectedIds: new Set([item.id]), name: "あ".repeat(51) },
        members,
        today,
        attempt,
      ),
    ).toEqual(err({ code: "name-too-long", length: 51, max: 50 }));
    expect(lists.createWithItems).not.toHaveBeenCalled();
  });

  it("今の規則に合わない以前の商品があれば作らない", async () => {
    const lists = repository();
    expect(
      await carryOverToNewList(
        lists,
        target.groupId,
        { ...source, items: [{ ...tofu, quantity: 99 }] },
        { selectedIds: new Set([tofu.id]), name: "" },
        members,
        today,
        attempt,
      ),
    ).toEqual(err({ code: "invalid-item", name: "豆腐" }));
    expect(lists.createWithItems).not.toHaveBeenCalled();
  });

  it("押し直しても、画面を開いたときに決めたリストの ID と操作 ID で書く", async () => {
    const lists = repository();
    const fixed = newCarryOverAttempt(lists, target.groupId, "u7");
    for (let i = 0; i < 2; i++)
      await carryOverToNewList(
        lists,
        target.groupId,
        source,
        { selectedIds: new Set([item.id]), name: "" },
        members,
        today,
        fixed,
      );
    expect(lists.newListId).toHaveBeenCalledTimes(1);
    const calls = lists.createWithItems.mock.calls as unknown[][];
    expect(calls).toHaveLength(2);
    expect(calls[1]).toEqual(calls[0]);
    expect(calls[0]?.[2]).toMatchObject({ id: "l2" });
    expect(calls[0]?.[4]).toBe("a:u7");
  });

  it("正規化後に同じ名前になる商品を2件選んだら作らない", async () => {
    const lists = repository();
    const twin = { ...item, id: itemId("i4"), name: "牛乳 " };
    expect(
      await carryOverToNewList(
        lists,
        target.groupId,
        { ...source, items: [item, twin] },
        { selectedIds: new Set([item.id, twin.id]), name: "" },
        members,
        today,
        attempt,
      ),
    ).toEqual(err({ code: "duplicate-item", name: "牛乳 " }));
    expect(lists.createWithItems).not.toHaveBeenCalled();
  });
});

describe("購入先の変更（FR-017）", () => {
  it("リストと変更先を Repository に渡す", async () => {
    const lists = repository();
    expect(
      await changeListStore(
        lists,
        target.groupId,
        target.listId,
        storeId("s2"),
      ),
    ).toEqual(ok(undefined));
    expect(lists.changeStore).toHaveBeenCalledWith(
      target.groupId,
      target.listId,
      "s2",
    );
  });
});

describe("入力欄からの追加と取り消し（FR-018〜021、ui.md S-12）", () => {
  const active = { ...base, status: "active" } as const;
  const closed = { ...base, status: "closed", storeNameAtClose: "店" } as const;
  const members = ["a" as UserUid, "b" as UserUid];

  it("確かめた商品を、自分の操作 ID で送る", async () => {
    const lists = repository();
    const result = await addToList(
      lists,
      target,
      active,
      { name: " 卵 ", quantity: 2, assigneeUid: "a" as UserUid },
      members,
      "x1",
    );
    expect(result).toMatchObject({ ok: true, value: { target, opId: "a:x1" } });
    expect(lists.addOrMerge).toHaveBeenCalledWith(
      target.groupId,
      target.listId,
      { name: "卵", quantity: 2, assigneeUid: "a", purchased: false },
      "a:x1",
    );
  });

  it("終了済みのリストと、上限を超える入力は送らない。合算後の上限はサーバーの商品で決める", async () => {
    const lists = repository();
    const input = { name: "牛乳", quantity: 8, assigneeUid: "a" as UserUid };
    expect(await addToList(lists, target, closed, input, members)).toEqual({
      ok: false,
      error: { code: "list-not-active" },
    });
    expect(
      (
        await addToList(
          lists,
          target,
          active,
          { ...input, quantity: 10 },
          members,
        )
      ).ok,
    ).toBe(false);
    expect(lists.addOrMerge).not.toHaveBeenCalled();
    // 画面では 牛乳×2 が見えていても、合算するかはトランザクションで決める。
    await addToList(lists, target, active, input, members);
    expect(lists.addOrMerge).toHaveBeenCalledTimes(1);
  });

  it("合算の取り消しは、合算の前の値と追加の操作 ID を渡す", async () => {
    const lists = repository();
    const previous = { quantity: 2, purchased: true };
    // 追加を送ったリストで取り消す（取り消す時に別のリストを開いていても）。
    const sent = { ...target, listId: "l-sent" as ListId };
    await undoAddToList(
      lists,
      {
        target: sent,
        opId: "a:x1" as OpId,
        outcome: {
          type: "merged",
          itemId: itemId("i1"),
          name: "牛乳",
          quantity: 3 as Quantity,
          assigneeUid: "b" as UserUid,
          previous,
        },
      },
      "x2",
    );
    expect(lists.undoAddition).toHaveBeenCalledWith(
      target.groupId,
      "l-sent",
      { itemId: "i1", addOpId: "a:x1", previous },
      "a:x2",
    );
  });
});

describe("商品の編集と削除（FR-018）", () => {
  const active = { ...base, status: "active" } as const;
  const closed = { ...base, status: "closed", storeNameAtClose: "店" } as const;
  const members = ["a" as UserUid, "b" as UserUid];

  it("確かめた値を送る。重複する名前は送らない", async () => {
    const lists = repository();
    const egg = { ...item, id: itemId("i2"), name: "卵" };
    const opened = { id: egg.id, createdAt: new Date(1), lastOpId: "a:op1" };
    await editListItem(
      lists,
      target,
      active,
      [item, egg],
      egg,
      opened,
      { name: "生卵", quantity: 3, assigneeUid: "a" as UserUid },
      members,
      "x1",
    );
    // 何も変えなければ書かない。
    expect(
      await editListItem(
        lists,
        target,
        active,
        [item, egg],
        egg,
        egg,
        {},
        members,
      ),
    ).toEqual(ok(itemId("i2")));
    expect(lists.editItem).toHaveBeenCalledWith(
      target.groupId,
      target.listId,
      opened,
      { name: "生卵", quantity: 3, assigneeUid: "a" },
      "a:x1",
    );
    expect(
      await editListItem(
        lists,
        target,
        active,
        [item, egg],
        egg,
        egg,
        { name: "牛乳", quantity: 1, assigneeUid: "a" as UserUid },
        members,
      ),
    ).toEqual({ ok: false, error: { code: "item-duplicate", name: "牛乳" } });
    expect(lists.editItem).toHaveBeenCalledTimes(1);
  });

  it("終了済みのリストの商品は削除しない", async () => {
    const lists = repository();
    expect(await deleteListItem(lists, target, closed, item)).toEqual({
      ok: false,
      error: { code: "list-not-active" },
    });
    await deleteListItem(lists, target, active, item);
    expect(lists.deleteItem).toHaveBeenCalledWith(
      target.groupId,
      target.listId,
      item,
    );
  });
});
