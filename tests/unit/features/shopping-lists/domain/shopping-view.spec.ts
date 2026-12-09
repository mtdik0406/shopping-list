import { describe, expect, it } from "vitest";
import { itemId, storeId, uid } from "../../../ids";
import type { ListItem } from "@/features/shopping-lists/domain/item";
import { acceptsChanges } from "@/features/shopping-lists/domain/list";
import {
  isLastOperation,
  newOpId,
  sameOperator,
} from "@/features/shopping-lists/domain/op-id";
import {
  arrivedKeys,
  quickAddCandidates,
  staplesOfStore,
  usualQuantityOf,
} from "@/features/shopping-lists/domain/quick-add";
import {
  availableViews,
  countUnpurchased,
  itemToFlash,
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
    createdAt: null,
    lastOpId: "a:op",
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

  it("行は追加順（ui.md S-12）。時刻のない以前の商品は先頭、同じ時刻は名前の順", () => {
    const at = (name: string, id: string, ms: number | null): ListItem => ({
      ...item(name, "a"),
      id: itemId(id),
      createdAt: ms === null ? null : new Date(ms),
      lastOpId: "a:op",
    });
    const summary = summarizeView(
      [
        at("ねぎ", "1", 2),
        at("かぶ", "2", 1),
        at("あじ", "3", 2),
        at("昔", "4", null),
        at("いか", "5", null),
      ],
      { type: "all" },
    );
    expect(summary.unpurchased.map((i) => i.name)).toEqual([
      "いか",
      "昔",
      "かぶ",
      "あじ",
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

describe("追加した行を光らせるか（ui.md S-12）", () => {
  const self = { type: "member", uid: a } as const;
  const id = itemId("牛乳");

  it("新しく追加した行は、追加した担当が結果の届いた時点の表示に出るときだけ光らせる", () => {
    const added = { type: "added", itemId: id } as const;
    expect(itemToFlash(added, a, self)).toBe(id);
    expect(itemToFlash(added, a, { type: "member", uid: b })).toBeUndefined();
    expect(itemToFlash(added, b, { type: "all" })).toBe(id);
  });

  it("合算した行は、今の担当が表示に出るときだけ光らせる", () => {
    const merged = (assignee: string) =>
      ({ type: "merged", itemId: id, assigneeUid: uid(assignee) }) as const;
    expect(itemToFlash(merged("a"), a, self)).toBe(id);
    expect(itemToFlash(merged("b"), a, self)).toBeUndefined();
    expect(itemToFlash(merged("b"), a, { type: "all" })).toBe(id);
  });

  it("すでに反映済みの追加は光らせない", () => {
    expect(
      itemToFlash({ type: "already-applied" }, a, { type: "all" }),
    ).toBeUndefined();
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

  it("取り消せるのは、商品の最後の操作がその追加・合算のときだけ（ADR 0014）", () => {
    expect(isLastOperation("a:x1", newOpId(a, "x1"))).toBe(true);
    expect(isLastOperation("b:y1", newOpId(a, "x1"))).toBe(false);
    expect(isLastOperation(undefined, newOpId(a, "x1"))).toBe(false);
  });

  it("取り消せない原因が自分の操作かを、操作 ID の UID の部分で見分ける", () => {
    expect(sameOperator("a:y1", newOpId(a, "x1"))).toBe(true);
    expect(sameOperator("b:y1", newOpId(a, "x1"))).toBe(false);
  });
});

describe("AC-08 入力欄の定番の候補（FR-015）", () => {
  const s1 = storeId("s1");
  const staples = [
    { storeId: s1, name: "牛乳", usualQty: 2 },
    { storeId: s1, name: "ヨーグルト", usualQty: 1 },
    { storeId: s1, name: "Tofu", usualQty: 1 },
    { storeId: storeId("s2"), name: "シャンプー", usualQty: 1 },
  ];

  it("リストの購入先の定番のうち、リストにないものだけ", () => {
    const listed = [item("ＴＯＦＵ", "b")];
    expect(
      quickAddCandidates(staples, s1, listed, "").map((s) => s.name),
    ).toEqual(["牛乳", "ヨーグルト"]);
  });

  it("追加を送った定番は、リストに届く前から外す", () => {
    expect(
      quickAddCandidates(staples, s1, [], "", new Set(["tofu"])).map(
        (s) => s.name,
      ),
    ).toEqual(["牛乳", "ヨーグルト"]);
  });

  it("送った名前のうち、正規化後の名前でリストに届いたものを返す", () => {
    expect(arrivedKeys(["tofu", "牛乳"], [item("ＴＯＦＵ", "b")])).toEqual([
      "tofu",
    ]);
  });

  it("入力した文字を正規化後の名前に含むものに絞る", () => {
    expect(
      quickAddCandidates(staples, s1, [], " tof ").map((s) => s.name),
    ).toEqual(["Tofu"]);
    expect(quickAddCandidates(staples, s1, [], "パン")).toEqual([]);
  });

  it("リストの購入先の定番だけを選ぶ", () => {
    expect(staplesOfStore(staples, s1).map((s) => s.name)).toEqual([
      "牛乳",
      "ヨーグルト",
      "Tofu",
    ]);
    expect(staplesOfStore(staples, storeId("s3"))).toEqual([]);
  });

  it("入力した名前が定番なら、いつもの数量で追加する", () => {
    expect(usualQuantityOf(staples, s1, " 牛乳 ")).toBe(2);
    expect(usualQuantityOf(staples, s1, "シャンプー")).toBeNull();
  });
});
