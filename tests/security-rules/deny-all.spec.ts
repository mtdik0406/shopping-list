import {
  assertFails,
  initializeTestEnvironment,
  type RulesTestContext,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  type Firestore,
} from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";

const PATHS = [
  "groups/g1",
  "groups/g1/lists/l1",
  "users/u1",
  "anything/x/nested/y",
];

// Rules で定めていない場所。ログインしていても拒否する。参加の申請は ADR 0009 でなくした。
const UNDEFINED_PATHS = [
  "anything/x/nested/y",
  "groups/g1/unknown/x",
  "groups/g1/invitations/i1/requests/u1",
];

let env: RulesTestEnvironment;

beforeAll(async () => {
  // Rules は渡さず、Emulator が firebase.json から読み込んだものを検証する。
  const projectId = process.env.GCLOUD_PROJECT ?? "";
  if (!projectId.startsWith("demo-")) {
    throw new Error(`demo- で始まるプロジェクトで実行すること: ${projectId}`);
  }
  env = await initializeTestEnvironment({ projectId });
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore() as unknown as Firestore;
    for (const path of [...PATHS, ...UNDEFINED_PATHS]) {
      await setDoc(doc(db, path), { value: 1 });
    }
  });
});

afterAll(async () => {
  await env.cleanup();
});

const contexts: [string, () => RulesTestContext, string[]][] = [
  ["認証なし", () => env.unauthenticatedContext(), PATHS],
  [
    "認証あり・定めていない場所",
    () => env.authenticatedContext("u1"),
    UNDEFINED_PATHS,
  ],
];

describe.each(contexts)("%s", (_, context, paths) => {
  const db = () => context().firestore() as unknown as Firestore;

  it.each(paths)("%s の読み取りを拒否する", async (path) => {
    await assertFails(getDoc(doc(db(), path)));
  });

  it.each(paths)("%s を含むコレクションの一覧を拒否する", async (path) => {
    const collectionPath = path.slice(0, path.lastIndexOf("/"));
    await assertFails(getDocs(collection(db(), collectionPath)));
  });

  it.each(paths)("%s の作成・更新・削除を拒否する", async (path) => {
    await assertFails(setDoc(doc(db(), `${path}-new`), { value: 1 }));
    await assertFails(updateDoc(doc(db(), path), { value: 2 }));
    await assertFails(deleteDoc(doc(db(), path)));
  });
});
