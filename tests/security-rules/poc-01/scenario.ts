import type { RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { appendFileSync } from "node:fs";
import type { Firestore } from "firebase/firestore";
import { device } from "../poc-02/env";
import { joinByInvitation } from "../poc-02/operations";
import { groupWithInvitation } from "../poc-02/scenario";
import {
  createList,
  createStore,
  takeDeniedRetries,
  takeRetries,
  takeRetriesOf,
} from "./operations";

// validation.md「実施方法」：CI では10回。結果を記録するときは POC_REPEAT=20 で実行する。
export const REPEAT = Number(process.env.POC_REPEAT ?? "10");

export interface ListScenario {
  groupId: string;
  storeId: string;
  listId: string;
  a: Firestore;
  b: Firestore;
}

/** A（管理者）と B のグループに、購入先 S と利用中のリスト L を作る。 */
export async function sharedList(
  env: RulesTestEnvironment,
): Promise<ListScenario> {
  const s = await groupWithInvitation(env);
  await joinByInvitation(s.db("B"), "B", s.groupId, s.invitationId, "B");
  const a = device(env, "A");
  const b = device(env, "B");
  const store = await createStore(a, s.groupId, "スーパー");
  if (store.type !== "ok") throw new Error(store.type);
  const listId = await createList(a, s.groupId, store.storeId, "12/5");
  return { groupId: s.groupId, storeId: store.storeId, listId, a, b };
}

/**
 * 同時の試験を REPEAT 回、並行に行う。競合した操作は、SDK が約1秒待ってから試し直すので、順に行うと時間がかかる。
 * 準備は購入先の版を進めるので、並行にすると準備どうしが競合する。準備は順に行い、競合させる操作と確認だけを並行にする。
 * 回ごとに A・B の別の端末を使い、再試行を回ごとに数える（race に devices を渡す）。
 */
export async function repeatConcurrently<P>(
  env: RulesTestEnvironment,
  s: ListScenario,
  prepare: (i: number) => Promise<P>,
  run: (t: ListScenario, prepared: P, i: number) => Promise<void>,
): Promise<void> {
  const prepared: P[] = [];
  for (let i = 0; i < REPEAT; i++) prepared.push(await prepare(i));
  // 1回が失敗しても残りの回を待つ。待たずに終えると、残りの書き込みが次の試験の clearFirestore と重なる。
  const results = await Promise.allSettled(
    prepared.map((p, i) =>
      run(
        { ...s, a: device(env, "A", i + 1), b: device(env, "B", i + 1) },
        p,
        i,
      ),
    ),
  );
  const failed = results.find((r) => r.status === "rejected");
  if (failed) throw failed.reason;
}

export interface Outcome<T> {
  results: PromiseSettledResult<T>[];
  retried: boolean;
  /** Rules の拒否を受けて読み直した回数（operations.ts の transact）。 */
  denied: number;
}

/**
 * 同時に送った操作の結果を返す。拒否は Rules か版の不一致によるものだけを認める。
 * POC_RECORD にファイルを指定すると、validation.md に記録する件数のために1行ずつ書き出す。
 */
export async function race<T>(
  label: string,
  operations: Promise<T>[],
  devices?: Firestore[],
): Promise<Outcome<T>> {
  if (devices) takeRetriesOf(devices);
  else {
    takeRetries();
    takeDeniedRetries();
  }
  const results = await Promise.allSettled(operations);
  for (const result of results) {
    if (result.status === "rejected" && !isServerRejection(result.reason))
      throw result.reason;
  }
  const counted = devices
    ? takeRetriesOf(devices)
    : { retries: takeRetries(), denied: takeDeniedRetries() };
  const retried = counted.retries > 0;
  const denied = counted.denied;
  const record = process.env.POC_RECORD;
  if (record) {
    const summary = results.map((r) =>
      r.status === "fulfilled"
        ? summarize(r.value)
        : `拒否(${String((r.reason as { code?: string }).code)})`,
    );
    appendFileSync(
      record,
      `${JSON.stringify({ label, results: summary, retried, denied })}\n`,
    );
  }
  return { results, retried, denied };
}

function summarize(value: unknown): string {
  if (value && typeof value === "object" && "type" in value)
    return String(value.type);
  return "成立";
}

function isServerRejection(reason: unknown): boolean {
  const code = (reason as { code?: unknown } | null)?.code;
  return (
    code === "permission-denied" ||
    code === "failed-precondition" ||
    code === "aborted" ||
    code === "not-found"
  );
}
