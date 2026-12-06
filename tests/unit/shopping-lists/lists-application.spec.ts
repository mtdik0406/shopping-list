import { describe, expect, it, vi } from "vitest";
import { storeId } from "../domain/ids";
import { changeListStore } from "@/features/shopping-lists/application/change-list-store";
import { createList } from "@/features/shopping-lists/application/create-list";
import type { ListRepository } from "@/features/shopping-lists/application/list-repository";
import type { ListId } from "@/features/shopping-lists/domain/list";
import type { GroupId } from "@/features/groups/domain/group-id";
import { ok } from "@/shared/utils/result";

const groupId = "g1" as GroupId;
const listId = "l1" as ListId;
const date = { year: 2026, month: 11, day: 24 };

function repository() {
  return {
    observeAll: vi.fn(() => () => undefined),
    observePurchases: vi.fn(() => () => undefined),
    create: vi.fn(() => Promise.resolve(ok(listId))),
    changeStore: vi.fn(() => Promise.resolve(ok(undefined))),
  } satisfies ListRepository;
}

describe("リストの作成（FR-016）", () => {
  it("名前が空なら購入予定日を名前にして作成する", async () => {
    const lists = repository();
    const result = await createList(lists, groupId, {
      storeId: storeId("s1"),
      name: " ",
      purchaseDate: date,
    });
    expect(result).toEqual(ok(listId));
    expect(lists.create).toHaveBeenCalledWith(groupId, {
      name: "11月24日（火）",
      storeId: "s1",
    });
  });

  it("名前の前後の空白を除いて作成する", async () => {
    const lists = repository();
    await createList(lists, groupId, {
      storeId: storeId("s1"),
      name: " 週末 ",
      purchaseDate: date,
    });
    expect(lists.create).toHaveBeenCalledWith(groupId, {
      name: "週末",
      storeId: "s1",
    });
  });

  it("名前が50文字を超えると作成しない", async () => {
    const lists = repository();
    const result = await createList(lists, groupId, {
      storeId: storeId("s1"),
      name: "あ".repeat(51),
      purchaseDate: date,
    });
    expect(result).toEqual({
      ok: false,
      error: { code: "name-too-long", length: 51, max: 50 },
    });
    expect(lists.create).not.toHaveBeenCalled();
  });
});

describe("購入先の変更（FR-017）", () => {
  it("リストと変更先を Repository に渡す", async () => {
    const lists = repository();
    expect(
      await changeListStore(lists, groupId, listId, storeId("s2")),
    ).toEqual(ok(undefined));
    expect(lists.changeStore).toHaveBeenCalledWith(groupId, listId, "s2");
  });
});
