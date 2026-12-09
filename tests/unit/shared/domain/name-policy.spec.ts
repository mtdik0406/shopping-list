import { describe, expect, it } from "vitest";
import { parseNickname } from "@/features/groups/domain/nickname";
import { resolveListName } from "@/features/shopping-lists/domain/list";
import { checkStoreName } from "@/features/stores/domain/store";
import { parseProductName } from "@/shared/domain/product-name";
import { countGraphemes } from "@/shared/utils/grapheme";

const date = { year: 2026, month: 11, day: 24 };

describe("T-INV-01 名前の長さ", () => {
  it.each([
    { label: "呼び名", max: 20, parse: parseNickname },
    {
      label: "購入先名",
      max: 50,
      parse: (s: string) => checkStoreName([], null, s),
    },
    {
      label: "リスト名",
      max: 50,
      parse: (s: string) => resolveListName(s, date),
    },
    { label: "商品名", max: 100, parse: parseProductName },
  ])("$label は $max 文字まで", ({ max, parse }) => {
    const longest = "あ".repeat(max);
    expect(parse("あ")).toEqual({ ok: true, value: "あ" });
    expect(parse(longest)).toEqual({ ok: true, value: longest });
    expect(parse(` ${longest}\u3000`)).toEqual({ ok: true, value: longest });
    expect(parse(`${longest}あ`)).toEqual({
      ok: false,
      error: { code: "name-too-long", length: max + 1, max },
    });
  });

  it.each([
    { label: "呼び名", parse: parseNickname },
    { label: "購入先名", parse: (s: string) => checkStoreName([], null, s) },
    { label: "商品名", parse: parseProductName },
  ])("$label は空・空白のみを拒否する", ({ parse }) => {
    for (const input of ["", " ", "\u3000", "\u00A0", "\uFEFF", "\t\n"]) {
      expect(parse(input)).toEqual({
        ok: false,
        error: { code: "name-empty" },
      });
    }
  });
});

describe("T-INV-01 見えない文字", () => {
  it.each([
    { label: "ゼロ幅空白", input: "​" },
    { label: "ゼロ幅接合子", input: "‍" },
    { label: "ワードジョイナー", input: "⁠" },
    { label: "ソフトハイフン", input: "­" },
    { label: "ハングルの埋め字", input: "ㅤ" },
    { label: "異体字セレクタ", input: "️" },
    { label: "空白との組み合わせ", input: " ​　‍ " },
  ])("$label だけの名前を拒否する", ({ input }) => {
    expect(parseProductName(input)).toEqual({
      ok: false,
      error: { code: "name-empty" },
    });
  });

  it("見える文字と一緒なら取り除かず、1文字と数える", () => {
    expect(parseProductName("牛乳​")).toEqual({ ok: true, value: "牛乳​" });
    expect(countGraphemes("​")).toBe(1);
  });

  it("ゼロ幅接合子を含む絵文字は受け付ける", () => {
    expect(parseProductName("\u{1F468}‍\u{1F469}‍\u{1F467}")).toEqual({
      ok: true,
      value: "\u{1F468}‍\u{1F469}‍\u{1F467}",
    });
  });
});

describe("T-INV-01 文字数は書記素で数える", () => {
  it.each([
    { label: "家族の絵文字（ZWJ）", text: "👨‍👩‍👧", count: 1 },
    { label: "肌の色付きの絵文字", text: "👍🏽", count: 1 },
    { label: "国旗", text: "🇯🇵", count: 1 },
    { label: "異体字セレクタ付きの漢字", text: "葛\u{E0100}", count: 1 },
    { label: "結合文字の濁点", text: "か\u3099", count: 1 },
    { label: "半角カナと濁点", text: "ｶﾞ", count: 1 },
    { label: "組文字", text: "㌔", count: 1 },
  ])("$label", ({ text, count }) => {
    expect(countGraphemes(text)).toBe(count);
  });

  it("NFKC で長くなる名前も、入力したままの文字数で判定する", () => {
    const name = "㌔".repeat(100);
    expect(parseProductName(name)).toEqual({ ok: true, value: name });
  });
});
