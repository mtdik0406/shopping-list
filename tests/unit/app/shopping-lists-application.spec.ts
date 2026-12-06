import { describe, expect, it, vi } from "vitest";
import { storeId } from "../domain/ids";
import { changeListStore } from "@/features/shopping-lists/application/change-list-store";
import { closeList } from "@/features/shopping-lists/application/close-list";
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
    changeStore: vi.fn(() => Promise.resolve(ok(undefined))),
    close: vi.fn(() => Promise.resolve(ok(undefined))),
    delete: vi.fn(() => Promise.resolve(ok(undefined))),
    finishPendingDeletions: vi.fn(() => Promise.resolve()),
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
