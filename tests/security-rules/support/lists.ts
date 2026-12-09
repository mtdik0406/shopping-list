import type { RulesTestEnvironment } from "@firebase/rules-unit-testing";
import type { Firestore } from "firebase/firestore";
import { REPEAT } from "../../support/constants";
import { device } from "../../support/env";
import { createList, createStore } from "../../support/operations/lists";
import { joinByInvitation } from "../../support/operations/membership";
import {
  race as raceAccepting,
  SERVER_REJECTIONS,
  type Outcome,
} from "../../support/race";
import { groupWithInvitation } from "../../support/scenario";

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

/** 削除が先に確定したリストへの書き込みは、Rules の拒否のほかに not-found になる。 */
const ACCEPT = [...SERVER_REJECTIONS, "not-found"];

/** 同時に送った操作の結果を返す（../../support/race.ts）。devices を渡すと、その端末の再試行を数える。 */
export function race<T>(
  label: string,
  operations: Promise<T>[],
  devices?: Firestore[],
): Promise<Outcome<T>> {
  return raceAccepting(label, operations, {
    accept: ACCEPT,
    ...(devices ? { devices } : {}),
  });
}
