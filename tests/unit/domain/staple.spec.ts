import { describe, expect, it } from "vitest";
import { storeId } from "./ids";
import { shownStoreId } from "@/features/staples/domain/staple";

describe("定番の画面に出すお店（ui.md S-20）", () => {
  const stores = [{ id: storeId("s1") }, { id: storeId("s2") }];

  it("?store= の購入先を出す", () => {
    expect(shownStoreId(stores, "s2")).toBe("s2");
  });

  it("指定がない・見つからないときは先頭のお店、お店がなければ null", () => {
    expect(shownStoreId(stores, undefined)).toBe("s1");
    expect(shownStoreId(stores, "gone")).toBe("s1");
    expect(shownStoreId([], "s1")).toBeNull();
  });
});
