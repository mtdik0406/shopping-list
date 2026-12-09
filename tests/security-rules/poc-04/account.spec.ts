import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { deleteApp, initializeApp } from "firebase/app";
import {
  connectAuthEmulator,
  deleteUser,
  getAuth,
  GoogleAuthProvider,
  signInWithCredential,
} from "firebase/auth";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createEnv, demoProjectId, readAsAdmin } from "../../support/env";
import { paths, userPath } from "../../support/firestore/paths";
import {
  removeMember,
  joinByInvitation,
} from "../../support/operations/membership";
import { deleteGroup, deleteUserData } from "../../support/operations/deletion";
import { groupWithInvitation } from "../../support/scenario";

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await createEnv();
});

beforeEach(async () => {
  await env.clearFirestore();
});

afterAll(async () => {
  await env.cleanup();
});

async function expectNoPersonalData(groupId: string, uid: string) {
  expect(await readAsAdmin(env, userPath(uid))).toBeUndefined();
  expect(await readAsAdmin(env, paths(groupId).member(uid))).toBeUndefined();
}

describe("アカウントの削除のうち Firestore の部分（FR-009）", () => {
  it("一般メンバーは、脱退した後に自分のデータを消せる。脱退の前は消せない", async () => {
    const s = await groupWithInvitation(env);
    const b = s.db("B");
    await joinByInvitation(b, "B", s.groupId, s.invitationId, "B");
    await assertFails(deleteUserData(b, "B"));
    await removeMember(b, "B", s.groupId, "B");
    await assertSucceeds(deleteUserData(b, "B"));
    await expectNoPersonalData(s.groupId, "B");
  });

  it("管理者は、グループを削除した後に自分のデータを消せる。削除の前は消せない", async () => {
    const s = await groupWithInvitation(env);
    const a = s.db("A");
    await assertFails(deleteUserData(a, "A"));
    await deleteGroup(a, "A", s.groupId);
    await assertSucceeds(deleteUserData(a, "A"));
    await expectNoPersonalData(s.groupId, "A");
  });
});

describe("アカウントの削除のうち Authentication の部分（Auth Emulator）", () => {
  it("削除すると Authentication から消え、同じ端末はトークンを更新できない", async () => {
    const host = process.env.FIREBASE_AUTH_EMULATOR_HOST;
    if (!host) throw new Error("FIREBASE_AUTH_EMULATOR_HOST がない");
    const app = initializeApp(
      { apiKey: "demo-key", projectId: demoProjectId() },
      `account-${crypto.randomUUID()}`,
    );
    try {
      const auth = getAuth(app);
      connectAuthEmulator(auth, `http://${host}`, { disableWarnings: true });
      const email = `${crypto.randomUUID()}@example.com`;
      const { user } = await signInWithCredential(
        auth,
        GoogleAuthProvider.credential(
          JSON.stringify({
            sub: crypto.randomUUID(),
            email,
            email_verified: true,
          }),
        ),
      );
      await deleteUser(user);
      expect(auth.currentUser).toBeNull();
      await expect(user.getIdToken(true)).rejects.toThrow();
      const response = await fetch(
        `http://${host}/identitytoolkit.googleapis.com/v1/projects/${demoProjectId()}/accounts:lookup`,
        {
          method: "POST",
          headers: {
            Authorization: "Bearer owner",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ localId: [user.uid] }),
        },
      );
      expect(response.ok).toBe(true);
      expect(
        ((await response.json()) as { users?: unknown[] }).users,
      ).toBeUndefined();
    } finally {
      await deleteApp(app);
    }
  });
});
