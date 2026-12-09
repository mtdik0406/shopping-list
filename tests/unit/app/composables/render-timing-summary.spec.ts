import { describe, expect, it } from "vitest";
import { summarizeTimings } from "@/app/composables/render-timing-summary";
import type { TimingSample } from "@/app/providers/render-timing";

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

describe("summarizeTimings", () => {
  it("記録がなければ空", () => {
    expect(summarizeTimings([])).toEqual([]);
  });

  it("条件ごとに回数・中央値・p95・最大を求める", () => {
    const samples = Array.from({ length: 30 }, (_, i) => sample((i + 1) * 10));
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
