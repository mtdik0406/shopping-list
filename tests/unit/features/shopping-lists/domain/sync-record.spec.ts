import { describe, expect, it } from "vitest";
import { itemId } from "../../../ids";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { ListId } from "@/features/shopping-lists/domain/list";
import type { OpId } from "@/features/shopping-lists/domain/op-id";
import {
  addCheck,
  countLostToRemoval,
  countOpen,
  fromPreviousLaunch,
  judgeRecorded,
  listsWithUnsent,
  type NewCheck,
  queueOpen,
  recordsToReconcile,
  settleCheck,
  type SyncRecord,
  toSyncState,
  unsentItemIds,
} from "@/features/shopping-lists/domain/sync-record";

const l1 = "l1" as ListId;
const l2 = "l2" as ListId;
const op = (value: string) => value as OpId;

function check(opId: string, overrides: Partial<NewCheck> = {}): NewCheck {
  return {
    opId: op(opId),
    launchId: "t1",
    groupId: "g1" as GroupId,
    listId: l1,
    itemId: itemId("i1"),
    listName: "11月23日（月）",
    itemName: "牛乳",
    purchased: true,
    before: false,
    queued: true,
    ...overrides,
  };
}

function record(opId: string, overrides: Partial<SyncRecord> = {}): SyncRecord {
  return {
    ...check(opId),
    state: "pending",
    reason: null,
    reverted: false,
    ...overrides,
  };
}

describe("チェックの記録（ADR 0016）", () => {
  it("同じ商品を続けて押すと、最初の前の値を引き継ぐ", () => {
    const records = addCheck(
      addCheck(
        [],
        check("a:1", { itemId: itemId("i2"), purchased: true, before: false }),
      ),
      check("a:2", { itemId: itemId("i1"), purchased: true, before: false }),
    );
    const next = addCheck(
      records,
      // 届いた表示では、押した後の値が前の値になる。
      check("a:3", { itemId: itemId("i2"), purchased: false, before: true }),
    );
    expect(next.map((r) => [r.opId, r.before, r.reverted])).toEqual([
      ["a:1", false, true],
      ["a:2", false, false],
      ["a:3", false, true],
    ]);
  });

  it("元に戻した後に押し直すと、新しい一続きとして記録する", () => {
    const reverted = addCheck(
      addCheck([], check("a:1")),
      check("a:2", { purchased: false, before: true }),
    );
    const next = addCheck(reverted, check("a:3", { before: false }));
    expect(next.map((r) => [r.opId, r.reverted])).toEqual([
      ["a:1", true],
      ["a:2", true],
      ["a:3", false],
    ]);
    expect(unsentItemIds(next, l1)).toEqual(new Set([itemId("i1")]));
  });

  it("結果の決まった記録は、一続きに含めない", () => {
    const next = addCheck(
      [record("a:1", { state: "unreflected", reason: "closed" })],
      check("a:2", { purchased: false, before: true }),
    );
    expect(next.map((r) => [r.opId, r.before, r.reverted])).toEqual([
      ["a:1", false, false],
      ["a:2", true, false],
    ]);
  });
});

describe("結果の当て方（ui.md 6.1）", () => {
  it.each([
    [{ type: "confirmed" } as const, []],
    [{ type: "no-access" } as const, []],
    [{ type: "failed" } as const, [["failed", null]]],
    [
      { type: "unreflected", reason: "deleted" } as const,
      [["unreflected", "deleted"]],
    ],
    [{ type: "unknown" } as const, [["unknown", null]]],
  ])("%j なら %j", (result, expected) => {
    expect(
      settleCheck([record("a:1")], op("a:1"), result).map((r) => [
        r.state,
        r.reason,
      ]),
    ).toEqual(expected);
  });

  it("元に戻したチェックは、反映されなくても知らせない", () => {
    for (const result of [
      { type: "unreflected", reason: "closed" },
      { type: "unknown" },
    ] as const)
      expect(
        settleCheck([record("a:1", { reverted: true })], op("a:1"), result),
      ).toEqual([]);
  });

  it("ほかの記録は変えない", () => {
    const other = record("a:2");
    expect(
      settleCheck([record("a:1"), other], op("a:1"), { type: "confirmed" }),
    ).toEqual([other]);
  });

  it("確定したら、同じ商品のそれより前の結果の決まっていない記録も消す", () => {
    const records = [
      record("a:1", { state: "failed" }),
      record("a:2", { state: "unknown" }),
      record("a:3", { itemId: itemId("i2") }),
      record("a:4"),
      record("a:5"),
    ];
    expect(
      settleCheck(records, op("a:4"), { type: "confirmed" }).map((r) => r.opId),
    ).toEqual(["a:2", "a:3", "a:5"]);
  });

  it("送信失敗では、同じ商品のほかの記録を消さない", () => {
    const records = [record("a:1", { state: "failed" }), record("a:2")];
    expect(
      settleCheck(records, op("a:2"), { type: "failed" }).map((r) => r.opId),
    ).toEqual(["a:1", "a:2"]);
  });
});

describe("前の起動の記録の決め方（ADR 0016）", () => {
  const opId = op("a:1");
  it.each([
    [{ lastOpId: "a:1", list: "closed" }, { type: "confirmed" }],
    [
      { lastOpId: "b:9", list: "closed" },
      { type: "unreflected", reason: "closed" },
    ],
    [
      { lastOpId: null, list: "gone" },
      { type: "unreflected", reason: "deleted" },
    ],
    [{ lastOpId: "b:9", list: "active" }, { type: "unknown" }],
    [{ lastOpId: null, list: "active" }, { type: "unknown" }],
  ] as const)("%j なら %j", (view, expected) => {
    expect(judgeRecorded(opId, { type: "readable", ...view })).toEqual(
      expected,
    );
  });

  it("商品を読めないときは、所属がないものとする", () => {
    expect(judgeRecorded(opId, { type: "no-access" })).toEqual({
      type: "no-access",
    });
  });
});

describe("送れていないチェックの数え方", () => {
  const records = [
    record("a:1"),
    record("a:2", { queued: false, itemId: itemId("i2") }),
    record("a:3", { listId: l2 }),
    record("a:4", { reverted: true, itemId: itemId("i3") }),
    record("a:5", { state: "failed", itemId: itemId("i4") }),
    record("a:6", { state: "unknown", itemId: itemId("i5") }),
  ];

  it("送れていない商品は、送信待ちで送れていないと分かったものだけ", () => {
    expect(unsentItemIds(records, l1)).toEqual(new Set([itemId("i1")]));
    expect(listsWithUnsent(records)).toEqual(new Set([l1, l2]));
  });

  it("結果の決まっていない記録のうち、対象のものを送れていないものにする", () => {
    expect(
      unsentItemIds(
        queueOpen(records, (r) => r.opId === "a:2"),
        l1,
      ),
    ).toEqual(new Set([itemId("i1"), itemId("i2")]));
    expect(
      unsentItemIds(
        queueOpen(records, () => false),
        l1,
      ),
    ).toEqual(new Set([itemId("i1")]));
  });

  it("ログアウトで失われるのは、結果の決まっていない商品の数", () => {
    expect(countOpen(records)).toBe(4);
  });

  it("照合するのは、結果の決まっていない、SDK の結果を待っていない記録（元に戻したものも消すために照合する）", () => {
    const launch = { id: "t1", live: new Set(["t1"]) };
    expect(
      recordsToReconcile(records, launch, new Set(["a:1"])).map((r) => r.opId),
    ).toEqual(["a:2", "a:3", "a:4", "a:5"]);
  });

  it("開いているほかのタブの記録は照合せず、閉じたタブ・前の起動の記録は照合する", () => {
    const launch = { id: "t1", live: new Set(["t1", "t2"]) };
    const others = [
      record("b:1", { launchId: "t2" }),
      record("b:2", { launchId: "t0" }),
    ];
    expect(
      recordsToReconcile(others, launch, new Set()).map((r) => r.opId),
    ).toEqual(["b:2"]);
    expect(others.map((r) => fromPreviousLaunch(r, launch))).toEqual([
      false,
      true,
    ]);
  });

  it("帯の状態", () => {
    expect(toSyncState(records, true)).toMatchObject({
      offline: true,
      unsent: 2,
      sending: false,
      failed: 1,
      unknown: [records[5]],
      unreflected: [],
    });
    expect(toSyncState(records, false).sending).toBe(true);
    expect(toSyncState([], false).sending).toBe(false);
  });

  it("送信失敗は、同じ商品のチェックが続いても1つと数える", () => {
    const failed = [
      record("a:1", { state: "failed" }),
      record("a:2", { state: "failed", purchased: false, before: true }),
    ];
    expect(toSyncState(failed, false).failed).toBe(1);
  });
});

describe("所属がなくなって反映されないチェック（ui.md S-35）", () => {
  it("結果の決まっていないものと、所属がなく拒否されたものを、同じ商品は1つと数える", () => {
    const records = [
      record("a:1"),
      record("a:2", { state: "failed", itemId: itemId("i2") }),
      record("a:3", { state: "unknown", itemId: itemId("i3") }),
      record("a:4", { reverted: true, itemId: itemId("i4") }),
    ];
    const denied = [
      { listId: l1, itemId: itemId("i1") },
      { listId: l2, itemId: itemId("i1") },
    ];
    expect(countLostToRemoval(records, denied)).toBe(3);
  });
});
