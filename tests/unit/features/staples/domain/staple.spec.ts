import { describe, expect, it } from "vitest";
import { storeId } from "../../../ids";
import { shownStoreId } from "@/features/staples/domain/staple";

describe("定番の画面に出すお店（ui.md S-20）", () => {
  const stores = [{ id: storeId("s1") }, { id: storeId("s2") }];

  it("?store= の購入先を出す", () => {
    expect(shownStoreId(stores, "s2")).toBe("s2");
  });

  it.each([undefined, "gone"])(
    "指定が %s のときは先頭のお店を出す",
    (requested) => {
      expect(shownStoreId(stores, requested)).toBe("s1");
    },
  );

  it("お店がなければ null", () => {
    expect(shownStoreId([], "s1")).toBeNull();
  });
});
