import { describe, expect, it } from "vitest";
import {
  percentile,
  summarizeTimings,
  type TimingSample,
} from "@/features/shopping-lists/domain/render-timing";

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

  it("並んでいない値も並べてから選ぶ", () => {
    expect(percentile([900, 100, 500, 300, 700], 95)).toBe(900);
    expect(percentile([900, 100, 500, 300, 700], 50)).toBe(500);
  });

  it("元の配列を並べ替えない", () => {
    const values = [3, 1, 2];
    percentile(values, 95);
    expect(values).toEqual([3, 1, 2]);
  });
});

describe("summarizeTimings", () => {
  const sample = (
    ms: number,
    overrides: Partial<TimingSample> = {},
  ): TimingSample => ({
    kind: "check",
    itemCount: 30,
    network: "normal",
    first: false,
    ms,
    ...overrides,
  });

  it("記録がなければ空", () => {
    expect(summarizeTimings([])).toEqual([]);
  });

  it("条件ごとに回数・中央値・p95・最大を求める", () => {
    const samples = range(30).map((ms) => sample(ms * 10));
    expect(summarizeTimings(samples)).toEqual([
      {
        kind: "check",
        itemCount: 30,
        network: "normal",
        first: false,
        count: 30,
        median: 155,
        p95: 290,
        max: 300,
      },
    ]);
  });

  it("奇数件の中央値は真ん中の値", () => {
    const [summary] = summarizeTimings([30, 10, 20].map((ms) => sample(ms)));
    expect(summary?.median).toBe(20);
  });

  it("種類・商品数・回線・初回かウォームかを分け、その順に並べる", () => {
    const summaries = summarizeTimings([
      sample(1, { kind: "check" }),
      sample(2, { kind: "list", itemCount: 100 }),
      sample(3, { kind: "list", itemCount: 30, network: "slow" }),
      sample(4, { kind: "list", itemCount: 30 }),
      sample(5, { kind: "list", itemCount: 30, first: true }),
    ]);
    expect(
      summaries.map(({ kind, itemCount, network, first, max }) => [
        kind,
        itemCount,
        network,
        first,
        max,
      ]),
    ).toEqual([
      ["list", 30, "normal", true, 5],
      ["list", 30, "normal", false, 4],
      ["list", 30, "slow", false, 3],
      ["list", 100, "normal", false, 2],
      ["check", 30, "normal", false, 1],
    ]);
  });
});
