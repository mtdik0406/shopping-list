import { describe, expect, it } from "vitest";
import { itemId, uid } from "../../../ids";
import {
  addItem,
  checkItemEdit,
  isSameItem,
  type ListItem,
  mergeInto,
} from "@/features/shopping-lists/domain/item";
import type { Quantity } from "@/features/shopping-lists/domain/quantity";

const members = [uid("a"), uid("b")];
const milk: ListItem = {
  id: itemId("i1"),
  name: "牛乳",
  quantity: 2,
  assigneeUid: uid("a"),
  purchased: true,
  createdAt: null,
  lastOpId: "a:op",
};

describe("T-INV-03 商品の追加と合算", () => {
  it("同じ商品がなければ、名前の前後の空白を除いて未購入で追加する", () => {
    expect(
      addItem(
        [milk],
        { name: " 卵 ", quantity: 1, assigneeUid: uid("b") },
        members,
      ),
    ).toEqual({
      ok: true,
      value: {
        type: "added",
        item: {
          name: "卵",
          quantity: 1,
          assigneeUid: uid("b"),
          purchased: false,
        },
      },
    });
  });

  it("合算しても担当と元の名前を保ち、購入済みを未購入に戻す", () => {
    const items = [Object.freeze({ ...milk, name: "Milk" })];
    expect(
      addItem(
        items,
        { name: "ＭＩＬＫ", quantity: 1, assigneeUid: uid("b") },
        members,
      ),
    ).toEqual({
      ok: true,
      value: {
        type: "merged",
        item: {
          id: itemId("i1"),
          name: "Milk",
          quantity: 3,
          assigneeUid: uid("a"),
          purchased: false,
          createdAt: null,
          lastOpId: "a:op",
        },
        previous: { quantity: 2, purchased: true },
      },
    });
  });

  it("合計9は合算し、合計10は合計を示して拒否する", () => {
    const add = (quantity: number) =>
      addItem(
        [milk],
        { name: "牛乳", quantity, assigneeUid: uid("b") },
        members,
      );
    expect(add(7)).toMatchObject({
      ok: true,
      value: { item: { quantity: 9 } },
    });
    expect(add(8)).toEqual({
      ok: false,
      error: { code: "total-exceeds-max", total: 10, max: 9 },
    });
  });

  it.each([
    { label: "空の名前", input: { name: " " }, code: "name-empty" },
    {
      label: "不正な数量（合計は範囲内）",
      input: { quantity: -1 },
      code: "quantity-invalid",
    },
    {
      label: "担当なし",
      input: { assigneeUid: uid("") },
      code: "assignee-not-member",
    },
    {
      label: "所属していない担当",
      input: { assigneeUid: uid("x") },
      code: "assignee-not-member",
    },
  ])("$label を拒否する", ({ input, code }) => {
    const base = { name: "牛乳", quantity: 1, assigneeUid: uid("a") };
    expect(addItem([milk], { ...base, ...input }, members)).toEqual({
      ok: false,
      error: { code },
    });
  });
});

describe("T-INV-03 サーバーの商品への合算", () => {
  it("数量を足して未購入にし、合計が上限を超えれば拒否する", () => {
    expect(mergeInto({ quantity: 2, purchased: true }, 7 as Quantity)).toEqual({
      ok: true,
      value: { quantity: 9, purchased: false },
    });
    expect(mergeInto({ quantity: 2, purchased: false }, 8 as Quantity)).toEqual(
      {
        ok: false,
        error: { code: "total-exceeds-max", total: 10, max: 9 },
      },
    );
  });
});

describe("AC-12 商品の編集（FR-018・019・022）", () => {
  const egg: ListItem = {
    id: itemId("i2"),
    name: "卵",
    quantity: 1,
    assigneeUid: uid("c"),
    purchased: false,
    createdAt: null,
    lastOpId: "a:op",
  };
  const items = [milk, egg];
  const edit = (
    changes: Partial<{ name: string; quantity: number; assigneeUid: string }>,
  ) =>
    checkItemEdit(
      items,
      egg,
      {
        ...(changes.name === undefined ? {} : { name: changes.name }),
        ...(changes.quantity === undefined
          ? {}
          : { quantity: changes.quantity }),
        ...(changes.assigneeUid === undefined
          ? {}
          : { assigneeUid: uid(changes.assigneeUid) }),
      },
      members,
    );

  it("変えた項目だけを返す。何も変えなければ空", () => {
    expect(edit({ quantity: 3 })).toEqual({ ok: true, value: { quantity: 3 } });
    expect(edit({})).toEqual({ ok: true, value: {} });
  });

  it("名前・数量・担当を確かめて返す", () => {
    expect(edit({ name: " 生卵 ", quantity: 3, assigneeUid: "a" })).toEqual({
      ok: true,
      value: { name: "生卵", quantity: 3, assigneeUid: uid("a") },
    });
  });

  it("ほかの商品と重複する名前は合算せずに拒否する（移す先の文書があれば拒否する判定、ADR 0012）", () => {
    expect(edit({ name: "ぎゅうにゅう", assigneeUid: "a" }).ok).toBe(true);
    expect(edit({ name: " 牛乳 ", assigneeUid: "a" })).toEqual({
      ok: false,
      error: { code: "item-duplicate", name: "牛乳" },
    });
  });

  it("数量は範囲の中だけ", () => {
    expect(edit({ quantity: 10 })).toEqual({
      ok: false,
      error: { code: "quantity-invalid" },
    });
  });

  it("以前のメンバーの担当は、変えずに正規化後の名前も変えないときだけ残せる", () => {
    expect(edit({ quantity: 2 }).ok).toBe(true);
    expect(edit({ name: "ＥＧＧ" })).toEqual({
      ok: false,
      error: { code: "assignee-not-member" },
    });
    expect(edit({ assigneeUid: "x" })).toEqual({
      ok: false,
      error: { code: "assignee-not-member" },
    });
  });
});

describe("削除して同じ名前で追加し直された商品の見分け", () => {
  const opened = { id: itemId("i1"), createdAt: new Date(1), lastOpId: "a:1" };

  it("追加の時刻か最後の操作が同じなら、同じ商品とする", () => {
    expect(isSameItem(opened, { ...opened, lastOpId: "b:2" })).toBe(true);
    // 自分の追加が確定する前に見た時刻は見積もり。
    expect(isSameItem(opened, { ...opened, createdAt: new Date(5) })).toBe(
      true,
    );
    const legacy = { ...opened, createdAt: null };
    expect(isSameItem(legacy, { ...legacy, lastOpId: "b:2" })).toBe(true);
  });

  it("どちらも違うか、ID が違えば、別の商品とする", () => {
    expect(
      isSameItem(opened, {
        ...opened,
        createdAt: new Date(5),
        lastOpId: "b:2",
      }),
    ).toBe(false);
    expect(
      isSameItem(
        { ...opened, createdAt: null },
        { ...opened, createdAt: new Date(5), lastOpId: "b:2" },
      ),
    ).toBe(false);
    expect(isSameItem(opened, { ...opened, id: itemId("i2") })).toBe(false);
  });
});
