import { describe, expect, it } from "vitest";
import {
  checkItemRename,
  type ListItem,
} from "@/features/shopping-lists/domain/item";
import { checkStaple } from "@/features/staples/domain/staple";
import { checkStoreName } from "@/features/stores/domain/store";

describe("T-INV-02 リスト商品の名称変更", () => {
  const items: ListItem[] = [
    { id: "i1", name: "Milk", quantity: 2, assigneeUid: "a", purchased: false },
    { id: "i2", name: "卵", quantity: 1, assigneeUid: "a", purchased: true },
  ];

  it("ほかの商品と重複する名前を拒否する", () => {
    expect(checkItemRename(items, "i2", " ＭＩＬＫ ")).toEqual({
      ok: false,
      error: { code: "item-duplicate", name: "Milk" },
    });
  });

  it("自分自身の表記だけを変えられる", () => {
    expect(checkItemRename(items, "i1", " milk ")).toEqual({
      ok: true,
      value: "milk",
    });
  });

  it("空の名前を拒否する", () => {
    expect(checkItemRename(items, "i1", " ")).toEqual({
      ok: false,
      error: { code: "name-empty" },
    });
  });
});

describe("T-INV-02 定番商品の重複", () => {
  const staples = [
    { id: "s1", storeId: "super", name: "Milk", usualQty: 2 },
    { id: "s2", storeId: "drug", name: "milk", usualQty: 1 },
    { id: "s3", storeId: "super", name: "卵", usualQty: 1 },
  ];
  const duplicate = {
    ok: false,
    error: { code: "staple-duplicate", name: "Milk" },
  };

  it("同じ購入先への登録・名称変更・購入先変更を拒否する", () => {
    const input = { storeId: "super", name: "ＭＩＬＫ", usualQty: 1 };
    expect(checkStaple(staples, null, input)).toEqual(duplicate);
    expect(checkStaple(staples, "s3", input)).toEqual(duplicate);
    expect(checkStaple(staples, "s2", { ...input, name: "milk" })).toEqual(
      duplicate,
    );
  });

  it("別の購入先には同じ名前を登録でき、名前の前後の空白を除く", () => {
    expect(
      checkStaple(staples, null, {
        storeId: "drug",
        name: " 卵 ",
        usualQty: 9,
      }),
    ).toEqual({
      ok: true,
      value: { storeId: "drug", name: "卵", usualQty: 9 },
    });
  });

  it("自分自身とは重複しない", () => {
    const input = { storeId: "super", name: "MILK", usualQty: 3 };
    expect(checkStaple(staples, "s1", input)).toEqual({
      ok: true,
      value: input,
    });
  });

  it.each([0, 10, 1.5, -1])(
    "T-INV-01 いつもの数量 %d を拒否する",
    (usualQty) => {
      expect(
        checkStaple([], null, { storeId: "super", name: "卵", usualQty }),
      ).toEqual({
        ok: false,
        error: { code: "usual-quantity-invalid" },
      });
    },
  );
});

describe("T-INV-02 購入先名の重複", () => {
  const stores = [
    { id: "st1", name: "Super" },
    { id: "st2", name: "薬局" },
  ];

  it("前後の空白を除いて同じ名前の登録と名称変更を拒否する", () => {
    const duplicate = {
      ok: false,
      error: { code: "store-duplicate", name: "Super" },
    };
    expect(checkStoreName(stores, null, "\u3000Super ")).toEqual(duplicate);
    expect(checkStoreName(stores, "st2", "Super")).toEqual(duplicate);
  });

  it("商品名の正規化は使わず、大文字小文字・全角半角の違いを区別する", () => {
    expect(checkStoreName(stores, null, "super").ok).toBe(true);
    expect(checkStoreName(stores, null, "Ｓｕｐｅｒ").ok).toBe(true);
  });

  it("自分自身とは重複しない", () => {
    expect(checkStoreName(stores, "st1", " Super ")).toEqual({
      ok: true,
      value: "Super",
    });
  });
});
