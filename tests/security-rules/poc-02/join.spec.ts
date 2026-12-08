import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { doc, getDoc, Timestamp, updateDoc } from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { MAX_GROUP_MEMBERS } from "@/features/groups/domain/group-roster";
import { EXPIRED_AGE, REPEAT } from "../../support/constants";
import {
  createEnv,
  mergeAsAdmin,
  readAsAdmin,
  setAsAdmin,
  token,
  type Token,
} from "../../support/env";
import { invitationDoc } from "../../support/firestore/documents";
import {
  clearMembership,
  createGroup,
  createInvitation,
  joinByInvitation,
  removeMember,
  revokeInvitation,
} from "../../support/poc-02/operations";
import { groupWithInvitation } from "../../support/scenario";
import { expectGroupInvariants } from "./invariants";
import { rawCreateInvitation, rawJoin } from "./raw";
import { setInvitationAge, settle } from "./scenario";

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

async function memberUids(groupId: string) {
  return (await readAsAdmin(env, `groups/${groupId}`))?.memberUids as string[];
}

async function currentGroupId(uid: string) {
  return (await readAsAdmin(env, `users/${uid}`))?.currentGroupId as
    string | null;
}

describe("P02-05 宛先の偽装", () => {
  it("宛先の本人は、招待を読まずに直接書き込んでも参加できる（対照）", async () => {
    const s = await groupWithInvitation(env);
    await assertSucceeds(rawJoin(s.db("B"), "B", s.groupId, s.invitationId));
    expect(await memberUids(s.groupId)).toEqual(["A", "B"]);
  });

  it("宛先と異なるメールアドレスの利用者は、招待を読めず、直接書き込んでも参加できない", async () => {
    const s = await groupWithInvitation(env);
    const db = s.db("C");
    await assertFails(
      getDoc(doc(db, `groups/${s.groupId}/invitations/${s.invitationId}`)),
    );
    await assertFails(rawJoin(db, "C", s.groupId, s.invitationId));
    await assertFails(
      joinByInvitation(db, "C", s.groupId, s.invitationId, "C"),
    );
  });

  it("確認済みでないメールアドレスと、Google 以外のログインでは参加できない", async () => {
    const s = await groupWithInvitation(env);
    const unverified: Token = { ...token("B"), email_verified: false };
    const password: Token = {
      ...token("B"),
      firebase: { sign_in_provider: "password" },
    };
    for (const claims of [unverified, password]) {
      const db = s.db("B", 0, claims);
      await assertFails(
        getDoc(doc(db, `groups/${s.groupId}/invitations/${s.invitationId}`)),
      );
      await assertFails(rawJoin(db, "B", s.groupId, s.invitationId));
    }
  });

  it("宛先のメールアドレスを名乗る別の UID でも、宛先の本人の UID を加えることはできない", async () => {
    const s = await groupWithInvitation(env);
    // C が B のメールアドレスのトークンを持っていても、グループに加えられるのは書き込む本人だけ。
    const db = s.db("C", 0, token("B"));
    await assertFails(
      rawJoin(db, "B", s.groupId, s.invitationId, { joiningUid: "B" }),
    );
  });

  it("宛先の本人も、自分以外の UID をグループに加えられない", async () => {
    const s = await groupWithInvitation(env);
    await assertFails(
      rawJoin(s.db("B"), "B", s.groupId, s.invitationId, { joiningUid: "X" }),
    );
    expect(await memberUids(s.groupId)).toEqual(["A"]);
  });

  it("宛先は前後の空白がなく小文字でなければ保存できない", async () => {
    const s = await groupWithInvitation(env);
    await revokeInvitation(s.db("A"), s.groupId, s.invitationId);
    const write = (inviteeEmail: string, id?: string) =>
      rawCreateInvitation(
        s.db("A"),
        s.groupId,
        invitationDoc(inviteeEmail),
        id,
      );
    for (const bad of [
      "C@example.com",
      " c@example.com",
      "c@example.com ",
      "not-an-email",
      "",
      "a@example.com",
      `${"c".repeat(243)}@example.com`,
    ]) {
      await assertFails(write(bad));
    }
    // 文書 ID は取消・参加の後も残るので、宛先を ID に入れる書き込みも拒否する（FR-006）。
    await assertFails(write("c@example.com", "c@example.com"));
    await assertSucceeds(write("c@example.com"));
  });
});

describe("P02-02 同時の参加", () => {
  it(`B が2台の端末から同時に参加しても、参加は1回だけ（${REPEAT.toString()}回）`, async () => {
    for (let i = 0; i < REPEAT; i++) {
      await env.clearFirestore();
      const s = await groupWithInvitation(env);
      const results = await settle("B が2台の端末から同時に参加する", [
        joinByInvitation(s.db("B"), "B", s.groupId, s.invitationId, "B", {
          clientChecks: false,
        }),
        joinByInvitation(s.db("B", 1), "B", s.groupId, s.invitationId, "B", {
          clientChecks: false,
        }),
      ]);
      expect(results.filter(Boolean)).toHaveLength(1);
      expect(await memberUids(s.groupId)).toEqual(["A", "B"]);
      await expectGroupInvariants(env, s.groupId);
    }
  });

  it(`読まずに直接書き込む参加を2台から同時に送っても、参加は1回だけ（${REPEAT.toString()}回）`, async () => {
    for (let i = 0; i < REPEAT; i++) {
      await env.clearFirestore();
      const s = await groupWithInvitation(env);
      const results = await settle(
        "読まずに直接書き込む参加を2台から同時に送る",
        [
          rawJoin(s.db("B"), "B", s.groupId, s.invitationId),
          rawJoin(s.db("B", 1), "B", s.groupId, s.invitationId),
        ],
      );
      expect(results.filter(Boolean)).toHaveLength(1);
      expect(await memberUids(s.groupId)).toEqual(["A", "B"]);
      await expectGroupInvariants(env, s.groupId);
    }
  });

  it("参加が確定した後の2台目の参加は拒否する（順序を固定）", async () => {
    const s = await groupWithInvitation(env);
    await joinByInvitation(s.db("B"), "B", s.groupId, s.invitationId, "B");
    await assertFails(
      joinByInvitation(s.db("B", 1), "B", s.groupId, s.invitationId, "B", {
        clientChecks: false,
      }),
    );
    await assertFails(rawJoin(s.db("B", 1), "B", s.groupId, s.invitationId));
    expect(await memberUids(s.groupId)).toEqual(["A", "B"]);
  });

  it("参加の応答を受け取れずに開き直しても、所属を読んでグループを開ける", async () => {
    const s = await groupWithInvitation(env);
    await joinByInvitation(s.db("B"), "B", s.groupId, s.invitationId, "B");
    expect(
      await joinByInvitation(s.db("B", 1), "B", s.groupId, s.invitationId, "B"),
    ).toBe("already-member");
    const user = await getDoc(doc(s.db("B", 1), "users/B"));
    expect(user.get("currentGroupId")).toBe(s.groupId);
  });

  it(`B の参加と、B 自身のグループの作成を同時に行っても、所属は1つだけ（${REPEAT.toString()}回）`, async () => {
    for (let i = 0; i < REPEAT; i++) {
      await env.clearFirestore();
      const s = await groupWithInvitation(env);
      const [joined, created] = await settle(
        "B の参加と、B 自身のグループの作成",
        [
          joinByInvitation(s.db("B"), "B", s.groupId, s.invitationId, "B", {
            clientChecks: false,
          }),
          createGroup(s.db("B", 1), "B", "B", { clientChecks: false }),
        ],
      );
      expect([joined, created].filter(Boolean)).toHaveLength(1);
      const group = await currentGroupId("B");
      if (joined) expect(group).toBe(s.groupId);
      else expect(group).not.toBe(s.groupId);
      expect((await memberUids(s.groupId)).includes("B")).toBe(joined);
      await expectGroupInvariants(env, s.groupId);
      if (group !== null && group !== s.groupId)
        await expectGroupInvariants(env, group);
    }
  });

  it("参加の後はグループを作れず、グループを作った後は参加できない（順序を固定）", async () => {
    const s = await groupWithInvitation(env);
    await joinByInvitation(s.db("B"), "B", s.groupId, s.invitationId, "B");
    await assertFails(
      createGroup(s.db("B"), "B", "B", { clientChecks: false }),
    );

    await env.clearFirestore();
    const t = await groupWithInvitation(env);
    await createGroup(t.db("B"), "B", "B");
    await assertFails(
      joinByInvitation(t.db("B"), "B", t.groupId, t.invitationId, "B", {
        clientChecks: false,
      }),
    );
    await assertFails(rawJoin(t.db("B"), "B", t.groupId, t.invitationId));
    expect(await memberUids(t.groupId)).toEqual(["A"]);
  });
});

describe("P02-11 参加成立後の招待", () => {
  it("参加の4つの書き込みのどれかを省くと拒否する", async () => {
    const s = await groupWithInvitation(env);
    for (const skip of ["group", "member", "user", "invitation"] as const) {
      await assertFails(
        rawJoin(s.db("B"), "B", s.groupId, s.invitationId, { skip }),
      );
    }
    await assertSucceeds(rawJoin(s.db("B"), "B", s.groupId, s.invitationId));
  });

  it("管理者は、招待を使わずに他人をメンバーに加えられない", async () => {
    const s = await groupWithInvitation(env);
    await assertFails(
      rawJoin(s.db("A"), "B", s.groupId, s.invitationId, { joiningUid: "B" }),
    );
    await assertFails(
      updateDoc(doc(s.db("A"), `groups/${s.groupId}`), {
        memberUids: ["A", "B"],
      }),
    );
  });

  it(`グループが${MAX_GROUP_MEMBERS.toString()}人の間は、招待の作成も参加もできない`, async () => {
    const s = await groupWithInvitation(env);
    await joinByInvitation(s.db("B"), "B", s.groupId, s.invitationId, "B");
    expect(await memberUids(s.groupId)).toHaveLength(MAX_GROUP_MEMBERS);
    await assertFails(createInvitation(s.db("A"), s.groupId, "c@example.com"));
    // 使用済みの招待で、宛先と同じメールアドレスを名乗る別の利用者も参加できない。
    await assertFails(
      rawJoin(s.db("D", 0, token("B")), "D", s.groupId, s.invitationId),
    );
    // 人数の条件だけで拒否されることを確かめるため、上限の人数のまま有効な招待を置く（通常の操作では作れない状態）。
    await setAsAdmin(
      env,
      `groups/${s.groupId}/invitations/${"d".repeat(20)}`,
      invitationDoc("d@example.com", Timestamp.now()),
    );
    await mergeAsAdmin(env, `groups/${s.groupId}`, {
      activeInvitationId: "d".repeat(20),
    });
    await assertFails(rawJoin(s.db("D"), "D", s.groupId, "d".repeat(20)));
    expect(await memberUids(s.groupId)).toEqual(["A", "B"]);
  });

  it("1人に戻った後も、使用済み・取り消した・期限切れの招待では参加できず、新しい招待では参加できる", async () => {
    const s = await groupWithInvitation(env);
    const admin = s.db("A");
    await joinByInvitation(s.db("B"), "B", s.groupId, s.invitationId, "B");
    await removeMember(admin, "A", s.groupId, "B");
    await clearMembership(s.db("B"), "B");
    await assertFails(rawJoin(s.db("B"), "B", s.groupId, s.invitationId));

    const revoked = await createInvitation(admin, s.groupId, "c@example.com");
    await revokeInvitation(admin, s.groupId, revoked);
    await assertFails(rawJoin(s.db("C"), "C", s.groupId, revoked));

    const expired = await createInvitation(admin, s.groupId, "c@example.com");
    await setInvitationAge(env, s.groupId, expired, EXPIRED_AGE);
    await assertFails(rawJoin(s.db("C"), "C", s.groupId, expired));

    const fresh = await createInvitation(admin, s.groupId, "c@example.com");
    // 期限切れの招待は、作成と同じ書き込みで宛先を消された。
    expect(
      (await readAsAdmin(env, `groups/${s.groupId}/invitations/${expired}`))
        ?.inviteeEmail,
    ).toBeUndefined();
    await assertFails(rawJoin(s.db("C"), "C", s.groupId, expired));
    await assertSucceeds(
      joinByInvitation(s.db("C"), "C", s.groupId, fresh, "C"),
    );
    expect(await memberUids(s.groupId)).toEqual(["A", "C"]);
  });
});
