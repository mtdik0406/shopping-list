import { appendFileSync } from "node:fs";
import type { Firestore } from "firebase/firestore";
import { takeRetries, takeRetriesOf } from "./retries";

/** Rules の拒否と、トランザクションの版の不一致。 */
export const SERVER_REJECTIONS = [
  "permission-denied",
  "failed-precondition",
  "aborted",
] as const;

export interface Outcome<T> {
  results: PromiseSettledResult<T>[];
  retried: boolean;
  /** Rules の拒否を受けて読み直した回数（PoC-01 の transact）。 */
  denied: number;
}

export interface RaceOptions {
  /**
   * 拒否として認める code。クライアント側の検査で止まった場合は Rules を試していないので、
   * ここにない理由で失敗したら試験を失敗にする。PoC ごとに渡し、ほかの PoC の検査を緩めない。
   */
  accept: readonly string[];
  /** 再試行を数える端末。省くと、すべての端末の再試行を数える。 */
  devices?: Firestore[];
}

/**
 * 同時に送った操作の結果を返す。結果の組み合わせは確定した順序を表すので、
 * POC_RECORD にファイルを指定すると、validation.md に記録する件数のために1行ずつ書き出す。
 */
export async function race<T>(
  label: string,
  operations: Promise<T>[],
  { accept, devices }: RaceOptions,
): Promise<Outcome<T>> {
  const take = () => (devices ? takeRetriesOf(devices) : takeRetries());
  take();
  const results = await Promise.allSettled(operations);
  for (const result of results) {
    if (result.status !== "rejected") continue;
    const code = codeOf(result.reason);
    if (code === undefined || !accept.includes(code)) throw result.reason;
  }
  const counted = take();
  const retried = counted.retries > 0;
  const record = process.env.POC_RECORD;
  if (record) {
    const summary = results.map((r) =>
      r.status === "fulfilled"
        ? summarize(r.value)
        : `拒否(${String(codeOf(r.reason))})`,
    );
    appendFileSync(
      record,
      `${JSON.stringify({ label, results: summary, retried, denied: counted.denied })}\n`,
    );
  }
  return { results, retried, denied: counted.denied };
}

/** 成立した操作の値。拒否されていれば試験を失敗にする。 */
export function value<T>(result: PromiseSettledResult<T> | undefined): T {
  if (result?.status !== "fulfilled")
    throw new Error(`rejected: ${String(result?.reason)}`);
  return result.value;
}

function codeOf(reason: unknown): string | undefined {
  const code = (reason as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : undefined;
}

function summarize(value: unknown): string {
  if (value && typeof value === "object" && "type" in value)
    return String(value.type);
  return "成立";
}
