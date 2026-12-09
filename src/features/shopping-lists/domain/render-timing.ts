/** 画面反映の時間の計測（validation.md PoC-03）。開発用のビルドだけが使う。 */

/** list：保存済みリストの表示。check：購入チェック。 */
export type TimingKind = "list" | "check";

/** 回線は端末から判定できないので、測る人が選ぶ。 */
export type NetworkCondition = "normal" | "slow";

interface TimingCondition {
  readonly kind: TimingKind;
  readonly itemCount: number;
  readonly network: NetworkCondition;
  /** 起動してから、そのリストで最初の計測。 */
  readonly first: boolean;
}

export interface TimingSample extends TimingCondition {
  readonly ms: number;
}

export interface TimingSummary extends TimingCondition {
  readonly count: number;
  readonly median: number;
  readonly p95: number;
  readonly max: number;
}

/** 条件ごとに測る回数（validation.md PoC-03）。 */
export const RUNS_PER_CONDITION = 30;

/** 最近順位法の百分位数。昇順に並べた値の ceil(p/100 × 件数) 番目。値がなければ undefined。 */
export function percentile(
  values: readonly number[],
  p: number,
): number | undefined {
  if (values.length === 0) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[rank - 1];
}

function median(sorted: readonly number[]): number {
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[mid] ?? 0)
    : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

const KIND_ORDER: readonly TimingKind[] = ["list", "check"];
const NETWORK_ORDER: readonly NetworkCondition[] = ["normal", "slow"];

/** 条件（種類・商品数・回線・初回かウォームか）ごとに、回数・中央値・p95・最大を求める。 */
export function summarizeTimings(
  samples: readonly TimingSample[],
): TimingSummary[] {
  const groups = new Map<
    string,
    { condition: TimingCondition; ms: number[] }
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
    .map(({ condition, ms }) => {
      const sorted = [...ms].sort((a, b) => a - b);
      return {
        ...condition,
        count: sorted.length,
        median: median(sorted),
        p95: percentile(sorted, 95) ?? 0,
        max: sorted[sorted.length - 1] ?? 0,
      };
    })
    .sort(
      (a, b) =>
        KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) ||
        a.itemCount - b.itemCount ||
        NETWORK_ORDER.indexOf(a.network) - NETWORK_ORDER.indexOf(b.network) ||
        Number(b.first) - Number(a.first),
    );
}
