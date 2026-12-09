import { describe, expect, it } from "vitest";
import { itemId, storeId, uid } from "../../../ids";
import {
  carryOver,
  carryOverCandidates,
} from "@/features/shopping-lists/domain/carry-over";
import type { ListItem } from "@/features/shopping-lists/domain/item";
import {
  type ActiveList,
  checkStoreChange,
  closeList,
  displayedStoreName,
  finishPlacement,
  groupHistoryByMonth,
  initialStoreChoice,
  isActiveList,
  isSelectablePurchaseDate,
  listProgress,
  resolveListName,
  resolveListTab,
} from "@/features/shopping-lists/domain/list";
import { unreflectedReason } from "@/features/shopping-lists/domain/unreflected";
import { err, ok } from "@/shared/utils/result";

describe("リスト名の初期値（FR-016）", () => {
  const date = { year: 2026, month: 11, day: 24 };

  it.each(["", " \u3000", "\u200B", " \uFEFF\u200B "])(
    "入力が見た目で空（%j）なら購入予定日にする",
    (input) => {
      expect(resolveListName(input, date)).toEqual({
        ok: true,
        value: "11月24日（火）",
      });
    },
  );

  it("入力があればその名前にする", () => {
    expect(resolveListName(" 週末 ", date)).toEqual({
      ok: true,
      value: "週末",
    });
    expect(resolveListName("週末\u200B", date)).toEqual({
      ok: true,
      value: "週末\u200B",
    });
  });
});

describe("T-INV-05 終了時の購入先名の固定", () => {
  const active: ActiveList = Object.freeze({
    name: "週末",
    storeId: storeId("st1"),
    status: "active",
  });

  it("終了後に購入先の名前が変わっても、終了時の名前を表示する", () => {
    const closed = closeList(active, "スーパー");
    expect(closed).toEqual({
      name: "週末",
      storeId: storeId("st1"),
      status: "closed",
      storeNameAtClose: "スーパー",
    });
    expect(displayedStoreName(closed, "新しい名前")).toBe("スーパー");
  });

  it("利用中のリストは現在の名前を表示する", () => {
    expect(displayedStoreName(active, "新しい名前")).toBe("新しい名前");
  });
});

describe("AC-18 未購入商品の引き継ぎ", () => {
  const milk: ListItem = {
    id: itemId("i1"),
    name: "牛乳",
    quantity: 2,
    assigneeUid: uid("a"),
    purchased: false,
    createdAt: null,
    lastOpId: "a:op",
  };
  const egg: ListItem = {
    ...milk,
    id: itemId("i2"),
    name: "卵",
    purchased: true,
    createdAt: null,
    lastOpId: "a:op",
  };
  const tofu: ListItem = {
    ...milk,
    id: itemId("i3"),
    name: "豆腐",
    assigneeUid: uid("former"),
  };
  const source = {
    storeId: storeId("st1"),
    items: [milk, egg, tofu].map((item) => Object.freeze(item)),
  };

  it("未購入の商品だけを候補にする", () => {
    expect(carryOverCandidates(source.items)).toEqual([milk, tofu]);
  });

  it("選んだ未購入の商品だけを、同じ購入先へ未購入で写す", () => {
    expect(
      carryOver(
        source,
        new Set([itemId("i1"), itemId("i2")]),
        [uid("a"), uid("b")],
        uid("b"),
      ),
    ).toEqual(
      ok({
        storeId: storeId("st1"),
        items: [
          {
            name: "牛乳",
            quantity: 2,
            assigneeUid: uid("a"),
            purchased: false,
          },
        ],
      }),
    );
  });

  it("以前のメンバーの担当は操作者にする", () => {
    expect(
      carryOver(
        source,
        new Set([itemId("i3")]),
        [uid("a"), uid("b")],
        uid("b"),
      ),
    ).toMatchObject(
      ok({
        items: [
          {
            name: "豆腐",
            quantity: 2,
            assigneeUid: uid("b"),
            purchased: false,
          },
        ],
      }),
    );
  });

  it("正規化後に同じ名前になる商品を2件以上選んだら、合算せずに作らない", () => {
    const fullWidth: ListItem = {
      ...milk,
      id: itemId("i4"),
      name: "ＭＩＬＫ ",
    };
    const ascii: ListItem = { ...milk, id: itemId("i5"), name: "milk" };
    const withDuplicates = { ...source, items: [ascii, fullWidth, tofu] };
    expect(
      carryOver(
        withDuplicates,
        new Set([itemId("i4"), itemId("i5"), itemId("i3")]),
        [uid("a")],
        uid("a"),
      ),
    ).toEqual(err({ code: "duplicate-item", name: "ＭＩＬＫ " }));
    // 片方だけなら写せる。
    expect(
      carryOver(withDuplicates, new Set([itemId("i4")]), [uid("a")], uid("a"))
        .ok,
    ).toBe(true);
  });

  it("名前・数量が今の規則に合わない以前の商品を選んだら作らない", () => {
    const tooMany: ListItem = { ...tofu, quantity: 10 };
    expect(
      carryOver(
        { ...source, items: [milk, tooMany] },
        new Set([milk.id, tooMany.id]),
        [uid("a")],
        uid("a"),
      ),
    ).toEqual(err({ code: "invalid-item", name: "豆腐" }));
  });

  it("今の上限ちょうどの数量の商品は写せる", () => {
    expect(
      carryOver(
        { ...source, items: [{ ...tofu, quantity: 9 }] },
        new Set([tofu.id]),
        [uid("a")],
        uid("a"),
      ).ok,
    ).toBe(true);
  });

  it("未購入を1つも選んでいなければ作らない", () => {
    expect(
      carryOver(source, new Set([itemId("i2")]), [uid("a")], uid("a")),
    ).toEqual(err({ code: "nothing-selected" }));
    expect(carryOver(source, new Set(), [uid("a")], uid("a"))).toEqual(
      err({ code: "nothing-selected" }),
    );
  });
});

describe("一覧のカードの進捗（ui.md S-10）", () => {
  it("購入済みの数・全体の数・残りの数を数える", () => {
    expect(
      listProgress([
        { purchased: true },
        { purchased: false },
        { purchased: false },
      ]),
    ).toEqual({ total: 3, purchased: 1, remaining: 2 });
    expect(listProgress([])).toEqual({ total: 0, purchased: 0, remaining: 0 });
  });
});

describe("利用中のリスト（FR-016）", () => {
  it("終了済みのリストは利用中に含めない", () => {
    const active: ActiveList = {
      name: "11月24日（火）",
      storeId: storeId("s1"),
      status: "active",
    };
    expect(
      [active, closeList(active, "スーパー")].filter(isActiveList),
    ).toEqual([active]);
  });
});

describe("購入予定日（ui.md S-11）", () => {
  const today = { year: 2026, month: 12, day: 31 };

  it.each([
    [{ year: 2026, month: 12, day: 30 }, false],
    [{ year: 2026, month: 12, day: 31 }, true],
    [{ year: 2027, month: 1, day: 1 }, true],
  ])("%j は選べるか：%s", (date, expected) => {
    expect(isSelectablePurchaseDate(date, today)).toBe(expected);
  });
});

describe("購入先の変更先（FR-017・FR-036）", () => {
  it("未選択と今と同じ購入先は変更にならない", () => {
    expect(checkStoreChange(storeId("s1"), null)).toEqual({
      ok: false,
      error: { code: "store-unselected" },
    });
    expect(checkStoreChange(storeId("s1"), storeId("s1"))).toEqual({
      ok: false,
      error: { code: "store-unchanged" },
    });
    expect(checkStoreChange(storeId("s1"), storeId("s2"))).toEqual({
      ok: true,
      value: "s2",
    });
  });
});

describe("購入先の変更の初期の選択（FR-036）", () => {
  const stores = [{ id: storeId("s1") }, { id: storeId("s2") }];

  it("今の購入先があれば選び、消えていれば未選択にする", () => {
    expect(initialStoreChoice(storeId("s2"), stores)).toBe("s2");
    expect(initialStoreChoice(storeId("gone"), stores)).toBeNull();
  });
});

describe("「買い物を終える」の出し方（ui.md S-12）", () => {
  const items = (...purchased: boolean[]) =>
    purchased.map((p) => ({ purchased: p }));

  it("何もチェックしていない間と、商品がないときは出さない", () => {
    expect(finishPlacement(items(false, false))).toBe("hidden");
    expect(finishPlacement([])).toBe("hidden");
  });

  it("1つ以上チェックしたらリストの最後に出す", () => {
    expect(finishPlacement(items(true, false))).toBe("after-list");
  });

  it("全部そろったら下に出す", () => {
    expect(finishPlacement(items(true, true))).toBe("bottom");
  });
});

describe("S-10 の切替", () => {
  it.each([
    ["closed", "closed"],
    ["active", "active"],
    [undefined, "active"],
    [["closed"], "active"],
    ["other", "active"],
  ])("%j は %s", (input, tab) => {
    expect(resolveListTab(input)).toBe(tab);
  });
});

describe("履歴の月の見出し（ui.md S-10）", () => {
  it("終えた月ごとに、新しい順に並べる", () => {
    const at = (iso: string, id: string) => ({ id, closedAt: new Date(iso) });
    const months = groupHistoryByMonth([
      at("2026-11-02T10:00:00", "a"),
      at("2026-12-01T09:00:00", "b"),
      at("2026-11-30T20:00:00", "c"),
      at("2025-12-31T23:00:00", "d"),
    ]);
    expect(
      months.map((m) => [m.year, m.month, m.lists.map((l) => l.id)]),
    ).toEqual([
      [2026, 12, ["b"]],
      [2026, 11, ["c", "a"]],
      [2025, 12, ["d"]],
    ]);
  });
});

describe("反映されなかったチェックの理由（ADR 0016）", () => {
  it.each([
    ["closed", "closed"],
    ["gone", "deleted"],
    ["active", "unknown"],
  ] as const)("拒否の後のリストが %s なら %s", (state, reason) => {
    expect(unreflectedReason(state)).toBe(reason);
  });
});
