import { describe, expect, it } from "vitest";
import { itemId, uid } from "./ids";
import { addItem, type ListItem } from "@/features/shopping-lists/domain/item";

const members = [uid("a"), uid("b")];
const milk: ListItem = {
  id: itemId("i1"),
  name: "牛乳",
  quantity: 2,
  assigneeUid: uid("a"),
  purchased: true,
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
        },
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
