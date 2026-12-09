// 所属がなくなったときの、端末に残したグループの内容の扱い（FR-007、ui.md S-35）。
import { describe, expect, it } from "vitest";
import {
  groupDataOnDevice,
  type LaunchClearing,
  mayHoldGroupData,
} from "@/features/groups/domain/device-group-data";

describe("端末にグループの内容が残っているかもしれないか", () => {
  const none = { wasInGroup: false, marked: false, savedLists: 0, records: 0 };

  it("所属していた・印がある・記録があるなら、残っているかもしれない", () => {
    expect(mayHoldGroupData({ ...none, wasInGroup: true })).toBe(true);
    expect(mayHoldGroupData({ ...none, marked: true })).toBe(true);
    expect(mayHoldGroupData({ ...none, savedLists: 1 })).toBe(true);
    expect(mayHoldGroupData({ ...none, records: 1 })).toBe(true);
  });

  it("どれもなければ、残っていない", () => {
    expect(mayHoldGroupData(none)).toBe(false);
  });
});

describe("所属を読み直したときの扱い", () => {
  it("所属がなく、残っているかもしれず、この起動で消していなければ、消す", () => {
    expect(groupDataOnDevice(false, true, "not-requested")).toBe("clear");
  });

  it("この起動で消せなかったなら、読み込み直さず、消せないまま進める", () => {
    expect(groupDataOnDevice(false, false, "failed")).toBe("cannot-clear");
    expect(groupDataOnDevice(false, true, "failed")).toBe("cannot-clear");
  });

  it.each<[boolean, boolean, LaunchClearing]>([
    [true, true, "not-requested"],
    [true, true, "failed"],
    [false, false, "not-requested"],
    // 印を外せていなくても、この起動で消したなら読み込み直さない。
    [false, true, "cleared"],
  ])(
    "所属 %s・残りうる %s・この起動の消去 %s なら残す",
    (stillInGroup, mayHold, clearing) => {
      expect(groupDataOnDevice(stillInGroup, mayHold, clearing)).toBe("keep");
    },
  );
});
