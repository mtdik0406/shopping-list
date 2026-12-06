// Node で動く試験（Rules の試験・e2e）の Emulator の環境と、Rules を外した読み書き。
import {
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  setDoc,
  type Firestore,
} from "firebase/firestore";
import { assertDemoProject } from "./demo-project";

/** `firebase emulators:exec` が渡すプロジェクト。 */
export function demoProjectId(): string {
  const projectId = process.env.GCLOUD_PROJECT ?? "";
  assertDemoProject(projectId);
  return projectId;
}

export function createEnv(): Promise<RulesTestEnvironment> {
  // Rules は渡さず、Emulator が firebase.json から読み込んだものを検証する。
  return initializeTestEnvironment({ projectId: demoProjectId() });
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

async function asAdmin<T>(
  env: RulesTestEnvironment,
  body: (db: Firestore) => Promise<T>,
): Promise<T> {
  let result: T | undefined;
  await env.withSecurityRulesDisabled(async (context) => {
    result = await body(context.firestore() as unknown as Firestore);
  });
  return result as T;
}

export function readAsAdmin(
  env: RulesTestEnvironment,
  path: string,
): Promise<Record<string, unknown> | undefined> {
  return asAdmin(env, async (db) => (await getDoc(doc(db, path))).data());
}

/** コレクションの文書を、文書 ID を `id` に入れて返す。`id` という項目を持つ文書があれば、試験を失敗にする。 */
export function listAsAdmin(
  env: RulesTestEnvironment,
  collectionPath: string,
): Promise<Record<string, unknown>[]> {
  return asAdmin(env, async (db) =>
    (await getDocs(collection(db, collectionPath))).docs.map((d) => {
      const data = d.data();
      if ("id" in data) throw new Error(`id の項目がある: ${d.ref.path}`);
      return { ...data, id: d.id };
    }),
  );
}

/** 文書を置き換える。前提データを置くときに使う。 */
export function setAsAdmin(
  env: RulesTestEnvironment,
  path: string,
  data: Record<string, unknown>,
): Promise<void> {
  return asAdmin(env, (db) => setDoc(doc(db, path), data));
}

/** 既存の文書の一部を書き換える。Rules では作れない状態を作るときに使う。 */
export function mergeAsAdmin(
  env: RulesTestEnvironment,
  path: string,
  data: Record<string, unknown>,
): Promise<void> {
  return asAdmin(env, (db) => setDoc(doc(db, path), data, { merge: true }));
}

/** 文書を消す。Rules では作れない状態を作るときに使う。 */
export function deleteAsAdmin(
  env: RulesTestEnvironment,
  path: string,
): Promise<void> {
  return asAdmin(env, (db) => deleteDoc(doc(db, path)));
}
