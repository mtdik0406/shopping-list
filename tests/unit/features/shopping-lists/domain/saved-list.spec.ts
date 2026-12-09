import { describe, expect, it } from "vitest";
import {
  showsItems,
  waitingState,
} from "@/features/shopping-lists/domain/saved-list";

describe("保存済みのリスト（FR-030、ui.md 6.2）", () => {
  it.each([
    [true, false, true],
    [false, true, true],
    [false, false, false],
  ])(
    "サーバーが応えた %s・保存済み %s なら、商品を出すのは %s",
    (answered, saved, expected) => {
      expect(showsItems(answered, saved)).toBe(expected);
    },
  );

  it.each([
    [true, false, "unsaved"],
    [true, true, "loading"],
    [false, false, "loading"],
  ] as const)(
    "オフライン %s・保存済み %s なら %s",
    (offline, saved, expected) => {
      expect(waitingState(offline, saved)).toBe(expected);
    },
  );
});
