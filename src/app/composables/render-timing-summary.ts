import type {
  NetworkCondition,
  TimingKind,
  TimingSample,
} from "../providers/render-timing";
import { median, percentile } from "@/shared/utils/percentile";

/** 条件ごとに測る回数（validation.md PoC-03）。 */
export const RUNS_PER_CONDITION = 30;

export interface TimingSummary extends Omit<TimingSample, "ms"> {
  readonly count: number;
  readonly median: number;
  readonly p95: number;
  readonly max: number;
}

const KIND_ORDER: readonly TimingKind[] = ["list", "check"];
const NETWORK_ORDER: readonly NetworkCondition[] = ["normal", "slow"];

/** 条件（種類・商品数・回線・初回かウォームか）ごとに、回数・中央値・p95・最大を求める。 */
export function summarizeTimings(
  samples: readonly TimingSample[],
): TimingSummary[] {
  const groups = new Map<
    string,
    { condition: Omit<TimingSample, "ms">; ms: number[] }
  >();
  for (const { ms, ...condition } of samples) {
    const key = [
      condition.kind,
      condition.itemCount,
      condition.network,
      condition.first,
    ].join("/");
    const group = groups.get(key);
    if (group) group.ms.push(ms);
    else groups.set(key, { condition, ms: [ms] });
  }
  return [...groups.values()]
    .map(({ condition, ms }) => ({
      ...condition,
      count: ms.length,
      median: median(ms) ?? 0,
      p95: percentile(ms, 95) ?? 0,
      max: Math.max(...ms),
    }))
    .sort(
      (a, b) =>
        KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) ||
        a.itemCount - b.itemCount ||
        NETWORK_ORDER.indexOf(a.network) - NETWORK_ORDER.indexOf(b.network) ||
        Number(b.first) - Number(a.first),
    );
}
