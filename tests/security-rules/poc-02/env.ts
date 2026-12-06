import { appendFileSync } from "node:fs";
import {
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { takeRetries } from "./operations";
import {
  doc,
  getDoc,
  setDoc,
  Timestamp,
  type Firestore,
} from "firebase/firestore";

export async function createEnv(): Promise<RulesTestEnvironment> {
  // Rules は渡さず、Emulator が firebase.json から読み込んだものを検証する。
  const projectId = process.env.GCLOUD_PROJECT ?? "";
  if (!projectId.startsWith("demo-")) {
    throw new Error(`demo- で始まるプロジェクトで実行すること: ${projectId}`);
  }
  return initializeTestEnvironment({ projectId });
}

const devices = new WeakMap<RulesTestEnvironment, Map<string, Firestore>>();

export type Token = NonNullable<
  Parameters<RulesTestEnvironment["authenticatedContext"]>[1]
>;

/** 既定は Google でログインし、`<uid>@example.com` を確認済みの利用者。 */
export function token(uid: string): Token {
  return {
    email: `${uid}@example.com`,
    email_verified: true,
    firebase: { sign_in_provider: "google.com" },
  };
}

/**
 * 利用者の端末（Firestore のインスタンス）。slot を変えると、同じ利用者の別の端末になる。
 * 繰り返しの試験でインスタンスが増え続けないよう、同じ環境の中では使い回す。
 * トークンが違えば別の端末とし、既定のトークンの端末を返して試験が空振りしないようにする。
 */
export function device(
  env: RulesTestEnvironment,
  uid: string,
  slot = 0,
  claims = token(uid),
): Firestore {
  let byKey = devices.get(env);
  if (!byKey) {
    byKey = new Map();
    devices.set(env, byKey);
  }
  const key = `${uid}#${slot.toString()}#${JSON.stringify(claims)}`;
  let db = byKey.get(key);
  if (!db) {
    db = env
      .authenticatedContext(uid, claims)
      .firestore() as unknown as Firestore;
    byKey.set(key, db);
  }
  return db;
}

export async function readAsAdmin(env: RulesTestEnvironment, path: string) {
  let data: Record<string, unknown> | undefined;
  await env.withSecurityRulesDisabled(async (context) => {
    const snapshot = await getDoc(
      doc(context.firestore() as unknown as Firestore, path),
    );
    data = snapshot.data();
  });
  return data;
}

export async function writeAsAdmin(
  env: RulesTestEnvironment,
  path: string,
  data: Record<string, unknown>,
) {
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore() as unknown as Firestore, path), data, {
      merge: true,
    });
  });
}

/** Emulator の時刻を操作できないので、作成時刻を書き換えて期限の前後を作る。 */
export async function setInvitationAge(
  env: RulesTestEnvironment,
  groupId: string,
  invitationId: string,
  ageMs: number,
) {
  await writeAsAdmin(env, `groups/${groupId}/invitations/${invitationId}`, {
    createdAt: Timestamp.fromMillis(Date.now() - ageMs),
  });
}

export const HOUR = 60 * 60 * 1000;

/**
 * 同時に送った操作の成否を返す。成否の組み合わせは確定した順序を表すので、
 * POC_RECORD にファイルを指定すると、validation.md に記録する件数のために1行ずつ書き出す。
 */
export async function settle(
  label: string,
  operations: Promise<unknown>[],
): Promise<boolean[]> {
  takeRetries();
  const results = await Promise.allSettled(operations);
  for (const result of results) {
    // 拒否は、Rules か版の不一致によるものだけを認める。クライアント側の検査で止まった場合は、Rules を試していない。
    if (result.status === "rejected" && !isServerRejection(result.reason))
      throw result.reason;
  }
  const succeeded = results.map((result) => result.status === "fulfilled");
  const record = process.env.POC_RECORD;
  if (record) {
    appendFileSync(
      record,
      `${JSON.stringify({ label, succeeded: succeeded.map((ok) => (ok ? "成立" : "拒否")), retried: takeRetries() > 0 })}\n`,
    );
  }
  return succeeded;
}

function isServerRejection(reason: unknown): boolean {
  const code = (reason as { code?: unknown } | null)?.code;
  return (
    code === "permission-denied" ||
    code === "failed-precondition" ||
    code === "aborted"
  );
}
