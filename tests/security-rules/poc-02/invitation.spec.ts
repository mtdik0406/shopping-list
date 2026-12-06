import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  Timestamp,
  updateDoc,
  type Firestore,
} from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createEnv,
  device,
  HOUR,
  readAsAdmin,
  setInvitationAge,
  settle,
} from "./env";
import {
  createGroup,
  createInvitation,
  joinByInvitation,
  registerUser,
  revokeInvitation,
} from "./operations";
import { rawCreateInvitation, rawJoin } from "./raw";
import { expectGroupInvariants } from "./invariants";
import { groupWithInvitation } from "./scenario";

// validation.md「実施方法」：CI では10回。結果を記録するときは POC_REPEAT=100 で実行する。
const REPEAT = Number(process.env.POC_REPEAT ?? "10");
// Emulator の時刻を操作できないので、期限の前後は通信の遅れより十分に大きい幅で作る。
const MARGIN = 10_000;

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

/** 状態が active で期限内の招待（宛先の有無は問わない）。 */
async function activeInvitations(groupId: string) {
  let ids: string[] = [];
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore() as unknown as Firestore;
    const snapshot = await getDocs(
      collection(db, `groups/${groupId}/invitations`),
    );
    ids = snapshot.docs
      .filter((d) => {
        const createdAt = d.get("createdAt") as Timestamp;
        return (
          d.get("status") === "active" &&
          createdAt.toMillis() + 24 * HOUR > Date.now()
        );
      })
      .map((d) => d.id);
  });
  return ids;
}

async function invitation(groupId: string, invitationId: string) {
  return readAsAdmin(env, `groups/${groupId}/invitations/${invitationId}`);
}

describe("P02-03 期限（サーバーの時刻）", () => {
  it("期限の直前は、参加できる", async () => {
    const s = await groupWithInvitation(env);
    await setInvitationAge(env, s.groupId, s.invitationId, 24 * HOUR - MARGIN);
    await assertSucceeds(
      joinByInvitation(s.db("B"), "B", s.groupId, s.invitationId, "B"),
    );
  });

  it("期限の直前は、取り消せるが、新しい招待を作成できない", async () => {
    const s = await groupWithInvitation(env);
    await setInvitationAge(env, s.groupId, s.invitationId, 24 * HOUR - MARGIN);
    await assertFails(createInvitation(s.db("A"), s.groupId, "c@example.com"));
    await assertSucceeds(
      revokeInvitation(s.db("A"), s.groupId, s.invitationId),
    );
  });

  it("期限の直後は、参加と取消ができず、新しい招待を作成できる", async () => {
    const s = await groupWithInvitation(env);
    await setInvitationAge(env, s.groupId, s.invitationId, 24 * HOUR + MARGIN);
    await assertFails(rawJoin(s.db("B"), "B", s.groupId, s.invitationId));
    await assertFails(revokeInvitation(s.db("A"), s.groupId, s.invitationId));
    await assertSucceeds(
      createInvitation(s.db("A"), s.groupId, "c@example.com"),
    );
  });

  it("期限が切れた招待を、宛先の本人は読めて、期限切れを示せる", async () => {
    const s = await groupWithInvitation(env);
    await setInvitationAge(env, s.groupId, s.invitationId, 25 * HOUR);
    const snapshot = await assertSucceeds(
      getDoc(
        doc(s.db("B"), `groups/${s.groupId}/invitations/${s.invitationId}`),
      ),
    );
    expect(snapshot.get("status")).toBe("active");
  });

  it("端末の時計の値を作成時刻・使用時刻にできない", async () => {
    const s = await groupWithInvitation(env);
    const admin = s.db("A");
    const future = Timestamp.fromMillis(Date.now() + 24 * HOUR);
    await revokeInvitation(admin, s.groupId, s.invitationId);
    // 時刻のほかは成立する書き込みにして、時刻の検査だけで拒否されることを確かめる。
    const create = (createdAt: unknown) =>
      rawCreateInvitation(admin, s.groupId, {
        inviteeEmail: "b@example.com",
        createdAt,
        status: "active",
      });
    await assertFails(create(future));
    const id = await assertSucceeds(create(serverTimestamp()));
    await assertFails(
      rawJoin(s.db("B"), "B", s.groupId, id, { consumedAt: future }),
    );
    await assertSucceeds(rawJoin(s.db("B"), "B", s.groupId, id));
  });
});

describe("P02-04 取消", () => {
  it("取消の後は参加できず、招待に宛先が残らない", async () => {
    const s = await groupWithInvitation(env);
    await revokeInvitation(s.db("A"), s.groupId, s.invitationId);
    await assertFails(rawJoin(s.db("B"), "B", s.groupId, s.invitationId));
    await assertFails(
      joinByInvitation(s.db("B"), "B", s.groupId, s.invitationId, "B", {
        clientChecks: false,
      }),
    );
    expect(await invitation(s.groupId, s.invitationId)).not.toHaveProperty(
      "inviteeEmail",
    );
  });

  it("参加の後は取り消せない（順序を固定）", async () => {
    const s = await groupWithInvitation(env);
    await joinByInvitation(s.db("B"), "B", s.groupId, s.invitationId, "B");
    await assertFails(
      revokeInvitation(s.db("A"), s.groupId, s.invitationId, {
        clientChecks: false,
      }),
    );
    expect((await invitation(s.groupId, s.invitationId))?.status).toBe(
      "consumed",
    );
  });

  it("宛先を残したままの取消は拒否する", async () => {
    const s = await groupWithInvitation(env);
    const ref = doc(
      s.db("A"),
      `groups/${s.groupId}/invitations/${s.invitationId}`,
    );
    await assertFails(updateDoc(ref, { status: "revoked" }));
  });

  it(`取消と参加を同時に行うと、どちらか一方だけが成立し、宛先は残らない（${REPEAT.toString()}回）`, async () => {
    for (let i = 0; i < REPEAT; i++) {
      await env.clearFirestore();
      const s = await groupWithInvitation(env);
      const [revoked, joined] = await settle("取消と参加を同時に行う", [
        revokeInvitation(s.db("A"), s.groupId, s.invitationId, {
          clientChecks: false,
        }),
        joinByInvitation(s.db("B"), "B", s.groupId, s.invitationId, "B", {
          clientChecks: false,
        }),
      ]);
      expect([revoked, joined].filter(Boolean)).toHaveLength(1);
      const after = await invitation(s.groupId, s.invitationId);
      expect(after?.status).toBe(joined ? "consumed" : "revoked");
      expect(after).not.toHaveProperty("inviteeEmail");
      const members = (await readAsAdmin(env, `groups/${s.groupId}`))
        ?.memberUids as string[];
      expect(members).toEqual(joined ? ["A", "B"] : ["A"]);
      await expectGroupInvariants(env, s.groupId);
    }
  });
});

describe("P02-04 取消（読まずに直接書き込む参加）", () => {
  it(`取消と、読まずに直接書き込む参加を同時に送っても、どちらか一方だけが成立する（${REPEAT.toString()}回）`, async () => {
    for (let i = 0; i < REPEAT; i++) {
      await env.clearFirestore();
      const s = await groupWithInvitation(env);
      const [revoked, joined] = await settle(
        "取消と、読まずに直接書き込む参加",
        [
          revokeInvitation(s.db("A"), s.groupId, s.invitationId, {
            clientChecks: false,
          }),
          rawJoin(s.db("B"), "B", s.groupId, s.invitationId),
        ],
      );
      expect([revoked, joined].filter(Boolean)).toHaveLength(1);
      const after = await invitation(s.groupId, s.invitationId);
      expect(after?.status).toBe(joined ? "consumed" : "revoked");
      expect(after).not.toHaveProperty("inviteeEmail");
      await expectGroupInvariants(env, s.groupId);
    }
  });
});

describe("P02-10 有効な招待は1件", () => {
  it("有効な招待がある間は、画面を通さない直接の書き込みでも作成できない", async () => {
    const s = await groupWithInvitation(env);
    await assertFails(createInvitation(s.db("A"), s.groupId, "c@example.com"));
    await assertFails(
      rawCreateInvitation(s.db("A"), s.groupId, {
        inviteeEmail: "c@example.com",
        createdAt: serverTimestamp(),
        status: "active",
      }),
    );
    expect(await activeInvitations(s.groupId)).toEqual([s.invitationId]);
  });

  it("取消の後と期限切れの後は、作成できる", async () => {
    const s = await groupWithInvitation(env);
    await revokeInvitation(s.db("A"), s.groupId, s.invitationId);
    const next = await assertSucceeds(
      createInvitation(s.db("A"), s.groupId, "c@example.com"),
    );
    await setInvitationAge(env, s.groupId, next, 25 * HOUR);
    const last = await assertSucceeds(
      createInvitation(s.db("A"), s.groupId, "c@example.com"),
    );
    expect(await activeInvitations(s.groupId)).toEqual([last]);
    await expectGroupInvariants(env, s.groupId);
  });

  it(`有効な招待がないときに2台から同時に作成すると、有効な招待は1件（${REPEAT.toString()}回）`, async () => {
    for (let i = 0; i < REPEAT; i++) {
      await env.clearFirestore();
      await registerUser(device(env, "A"), "A");
      const groupId = await createGroup(device(env, "A"), "A", "太郎");
      const results = await settle("2台から同時に作成する", [
        createInvitation(device(env, "A"), groupId, "b@example.com"),
        createInvitation(device(env, "A", 1), groupId, "c@example.com"),
      ]);
      expect(results.filter(Boolean)).toHaveLength(1);
      expect(await activeInvitations(groupId)).toHaveLength(1);
      await expectGroupInvariants(env, groupId);
    }
  });

  it("作成が確定した後の2台目の作成は拒否する（順序を固定）", async () => {
    await registerUser(device(env, "A"), "A");
    const groupId = await createGroup(device(env, "A"), "A", "太郎");
    await createInvitation(device(env, "A"), groupId, "b@example.com");
    await assertFails(
      createInvitation(device(env, "A", 1), groupId, "c@example.com"),
    );
    expect(await activeInvitations(groupId)).toHaveLength(1);
  });

  it("確認中に元の招待の期限が切れた：新しい招待を作成した後の元の招待の取消は拒否し、新しい招待は変わらない", async () => {
    const s = await groupWithInvitation(env);
    await setInvitationAge(env, s.groupId, s.invitationId, 25 * HOUR);
    const fresh = await createInvitation(
      s.db("A", 1),
      s.groupId,
      "c@example.com",
    );
    await assertFails(
      revokeInvitation(s.db("A"), s.groupId, s.invitationId, {
        clientChecks: false,
      }),
    );
    expect((await invitation(s.groupId, fresh))?.status).toBe("active");
    expect(await activeInvitations(s.groupId)).toEqual([fresh]);
  });

  it("期限内に別の操作で取り消された：新しい招待を作成した後の元の招待の取消は拒否し、新しい招待は変わらない", async () => {
    const s = await groupWithInvitation(env);
    await revokeInvitation(s.db("A", 1), s.groupId, s.invitationId);
    const fresh = await createInvitation(
      s.db("A", 1),
      s.groupId,
      "c@example.com",
    );
    await assertFails(
      revokeInvitation(s.db("A"), s.groupId, s.invitationId, {
        clientChecks: false,
      }),
    );
    expect((await invitation(s.groupId, fresh))?.status).toBe("active");
    expect(await invitation(s.groupId, fresh)).toHaveProperty(
      "inviteeEmail",
      "c@example.com",
    );
  });
});
