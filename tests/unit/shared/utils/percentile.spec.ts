import { describe, expect, it } from "vitest";
import { median, percentile } from "@/shared/utils/percentile";

const range = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

describe("percentile", () => {
  it("値がなければ undefined", () => {
    expect(percentile([], 95)).toBeUndefined();
  });

  it("1件ならその値", () => {
    expect(percentile([420], 95)).toBe(420);
  });

  it("30件の p95 は小さい方から29番目", () => {
    expect(percentile(range(30), 95)).toBe(29);
  });

  it("100件の p95 は小さい方から95番目", () => {
    expect(percentile(range(100), 95)).toBe(95);
  });

  it("並んでいない値も並べてから選び、元の配列は変えない", () => {
    const values = [900, 100, 500, 300, 700];
    expect(percentile(values, 95)).toBe(900);
    expect(values).toEqual([900, 100, 500, 300, 700]);
  });
});

describe("median", () => {
  it("値がなければ undefined", () => {
    expect(median([])).toBeUndefined();
  });

  it("奇数件は真ん中の値", () => {
    expect(median([30, 10, 20])).toBe(20);
  });

  it("偶数件は中央の2つの平均", () => {
    expect(median(range(30))).toBe(15.5);
  });
});
