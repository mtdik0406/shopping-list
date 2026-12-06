// トランザクションの再試行の回数。同時の操作が実際に重なった証拠として記録する。
import type { Firestore, Transaction } from "firebase/firestore";

let retries = 0;
let deniedRetries = 0;
// 繰り返しを並行に行うときは、回ごとに別の端末を使い、端末ごとに数える。
const retriesOf = new WeakMap<Firestore, { retries: number; denied: number }>();

/** denied：Rules の拒否を受けて読み直した（PoC-01 の transact）。 */
export function recordRetry(db: Firestore, denied: boolean) {
  retries++;
  if (denied) deniedRetries++;
  const c = retriesOf.get(db) ?? { retries: 0, denied: 0 };
  c.retries++;
  if (denied) c.denied++;
  retriesOf.set(db, c);
}

/** SDK がトランザクションの本体を呼び直すたびに、再試行として数える。 */
export function counted<T>(
  db: Firestore,
  body: (tx: Transaction) => Promise<T>,
): (tx: Transaction) => Promise<T> {
  let attempt = 0;
  return (tx) => {
    if (attempt++ > 0) recordRetry(db, false);
    return body(tx);
  };
}

/** 前回の呼び出しからの再試行の回数と、そのうち Rules の拒否を受けて試し直した回数。 */
export function takeRetries(): { retries: number; denied: number } {
  const total = { retries, denied: deniedRetries };
  retries = 0;
  deniedRetries = 0;
  return total;
}

/** 指定した端末の、前回の呼び出しからの再試行の回数。 */
export function takeRetriesOf(dbs: Firestore[]): {
  retries: number;
  denied: number;
} {
  const total = { retries: 0, denied: 0 };
  for (const db of new Set(dbs)) {
    const c = retriesOf.get(db);
    if (!c) continue;
    total.retries += c.retries;
    total.denied += c.denied;
    retriesOf.delete(db);
  }
  return total;
}
