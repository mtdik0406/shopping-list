import { describe, expect, it } from "vitest";
import { itemId, storeId, uid } from "./ids";
import type { ListItem } from "@/features/shopping-lists/domain/item";
import { acceptsChanges } from "@/features/shopping-lists/domain/list";
import { newOpId } from "@/features/shopping-lists/domain/op-id";
import {
  availableViews,
  countUnpurchased,
  partnerOf,
  resolveViewKey,
  summarizeView,
  toAssigneeView,
} from "@/features/shopping-lists/domain/shopping-view";

const a = uid("a");
const b = uid("b");
const former = uid("c");

function item(name: string, assignee: string, purchased = false): ListItem {
  return {
    id: itemId(name),
    name,
    quantity: 1,
    assigneeUid: uid(assignee),
    purchased,
  };
}

describe("担当の切替（FR-023）", () => {
  it("開いたときは自分。相手がいないときは「相手」を選べない", () => {
    expect(resolveViewKey(undefined, b)).toBe("self");
    expect(resolveViewKey("partner", b)).toBe("partner");
    expect(resolveViewKey("partner", undefined)).toBe("self");
    expect(resolveViewKey("all", undefined)).toBe("all");
    expect(resolveViewKey(["all"], b)).toBe("self");
  });

  it("相手がいなければ「相手」を出さない", () => {
    expect(availableViews(b)).toEqual(["self", "partner", "all"]);
    expect(availableViews(undefined)).toEqual(["self", "all"]);
  });

  it("自分・相手・すべてを、担当の範囲にする", () => {
    expect(toAssigneeView("self", a, b)).toEqual({ type: "member", uid: a });
    expect(toAssigneeView("partner", a, b)).toEqual({ type: "member", uid: b });
    expect(toAssigneeView("all", a, b)).toEqual({ type: "all" });
  });

  it("相手は自分ではないメンバー", () => {
    expect(partnerOf([a, b], a)).toBe(b);
    expect(partnerOf([a, b], b)).toBe(a);
    expect(partnerOf([a], a)).toBeUndefined();
  });
});

describe("表示中の担当の商品（FR-023・ui.md S-12）", () => {
  const items = [
    item("卵", "b"),
    item("牛乳", "a"),
    item("パン", "c"),
    item("納豆", "a", true),
  ];

  it("件数は未購入の数。以前のメンバーの担当は「すべて」にだけ数える", () => {
    expect(countUnpurchased(items, { type: "member", uid: a })).toBe(1);
    expect(countUnpurchased(items, { type: "member", uid: b })).toBe(1);
    expect(countUnpurchased(items, { type: "all" })).toBe(3);
  });

  it("未購入と購入済みに分ける", () => {
    const summary = summarizeView(items, { type: "member", uid: a });
    expect(summary.unpurchased.map((i) => i.name)).toEqual(["牛乳"]);
    expect(summary.purchased.map((i) => i.name)).toEqual(["納豆"]);
    expect(summary.completion).toBe("none");
  });

  it("以前のメンバーの担当の商品は「すべて」に出る", () => {
    const summary = summarizeView(items, { type: "all" });
    expect(summary.unpurchased.map((i) => i.assigneeUid)).toContain(former);
  });

  it("行は名前の順にする（追加の時刻を持つまで）", () => {
    const names = ["ねぎ", "あじ", "かぶ"];
    const before = summarizeView(
      names.map((n) => item(n, "a")),
      { type: "all" },
    );
    expect(before.unpurchased.map((i) => i.name)).toEqual([
      "あじ",
      "かぶ",
      "ねぎ",
    ]);
  });

  it("表示中の担当がそろうと view、リスト全体がそろうと list", () => {
    const partly = [item("牛乳", "a", true), item("卵", "b")];
    expect(summarizeView(partly, { type: "member", uid: a }).completion).toBe(
      "view",
    );
    expect(summarizeView(partly, { type: "member", uid: b }).completion).toBe(
      "none",
    );
    const all = [item("牛乳", "a", true), item("卵", "b", true)];
    expect(summarizeView(all, { type: "member", uid: a }).completion).toBe(
      "list",
    );
    expect(summarizeView(all, { type: "all" }).completion).toBe("list");
  });

  it("表示中の担当に商品がなければ、そろったとしない", () => {
    expect(summarizeView([], { type: "all" }).completion).toBe("none");
    expect(
      summarizeView([item("卵", "b", true)], { type: "member", uid: a })
        .completion,
    ).toBe("none");
  });
});

describe("購入チェックの前提", () => {
  it("終了済みのリストは変えられない（FR-025）", () => {
    const base = { name: "11月23日（月）", storeId: storeId("s") };
    expect(acceptsChanges({ ...base, status: "active" })).toBe(true);
    expect(
      acceptsChanges({ ...base, status: "closed", storeNameAtClose: "店" }),
    ).toBe(false);
  });

  it("操作 ID は本人の UID で始める（ADR 0014）", () => {
    expect(newOpId(a, "x1")).toBe("a:x1");
  });
});
