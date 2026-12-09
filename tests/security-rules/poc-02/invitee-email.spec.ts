import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  deleteField,
  doc,
  serverTimestamp,
  updateDoc,
} from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { EXPIRED_AGE } from "../../support/constants";
import { createEnv, readAsAdmin } from "../../support/env";
import { invitationDoc } from "../../support/firestore/documents";
import {
  createInvitation,
  eraseExpiredInvitee,
  joinByInvitation,
  revokeInvitation,
} from "../../support/operations/membership";
import { groupWithInvitation } from "../../support/scenario";
import { rawCreateInvitation, rawJoin } from "../support/raw";
import { setInvitationAge } from "../support/invitations";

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

async function keys(path: string) {
  return Object.keys((await readAsAdmin(env, path)) ?? {}).sort();
}

describe("P02-12 宛先のメールアドレスの削除", () => {
  it("参加の後、招待に宛先が残らず、メンバーの情報にもメールアドレスがない", async () => {
    const s = await groupWithInvitation(env);
    await joinByInvitation(s.db("B"), "B", s.groupId, s.invitationId, "B");
    expect(
      await keys(`groups/${s.groupId}/invitations/${s.invitationId}`),
    ).toEqual(["consumedAt", "createdAt", "status"]);
    expect(await keys(`groups/${s.groupId}/members/B`)).toEqual([
      "invitationId",
      "joinedAt",
      "nickname",
      "role",
      "uid",
    ]);
  });

  it("取消の後、招待に宛先が残らない", async () => {
    const s = await groupWithInvitation(env);
    await revokeInvitation(s.db("A"), s.groupId, s.invitationId);
    expect(
      await keys(`groups/${s.groupId}/invitations/${s.invitationId}`),
    ).toEqual(["createdAt", "status"]);
  });

  it("期限切れの後、管理者がメンバーの画面を開くと宛先を消せる。期限内は消せない", async () => {
    const s = await groupWithInvitation(env);
    await assertFails(
      eraseExpiredInvitee(s.db("A"), s.groupId, s.invitationId),
    );
    await setInvitationAge(env, s.groupId, s.invitationId, EXPIRED_AGE);
    // 一般の利用者は消せない。
    await assertFails(
      eraseExpiredInvitee(s.db("B"), s.groupId, s.invitationId),
    );
    await assertSucceeds(
      eraseExpiredInvitee(s.db("A"), s.groupId, s.invitationId),
    );
    expect(
      await keys(`groups/${s.groupId}/invitations/${s.invitationId}`),
    ).toEqual(["createdAt", "status"]);
  });

  it("期限切れの後に作成すると、前の招待の宛先は同じ書き込みで消える。消さない作成は拒否する", async () => {
    const s = await groupWithInvitation(env);
    await setInvitationAge(env, s.groupId, s.invitationId, EXPIRED_AGE);
    await assertFails(
      rawCreateInvitation(s.db("A"), s.groupId, invitationDoc("c@example.com")),
    );
    await createInvitation(s.db("A"), s.groupId, "c@example.com");
    expect(
      await keys(`groups/${s.groupId}/invitations/${s.invitationId}`),
    ).toEqual(["createdAt", "status"]);
  });

  it("宛先を残す書き込みと、メールアドレスを含むメンバーの文書は拒否する", async () => {
    const s = await groupWithInvitation(env);
    await assertFails(
      rawJoin(s.db("B"), "B", s.groupId, s.invitationId, { keepEmail: true }),
    );
    await assertFails(
      rawJoin(s.db("B"), "B", s.groupId, s.invitationId, {
        memberExtra: { email: "b@example.com" },
      }),
    );
    const ref = doc(
      s.db("A"),
      `groups/${s.groupId}/invitations/${s.invitationId}`,
    );
    await assertFails(updateDoc(ref, { status: "revoked" }));
    await assertFails(updateDoc(ref, { inviteeEmail: "c@example.com" }));
    await assertFails(updateDoc(ref, { createdAt: serverTimestamp() }));
    await assertFails(updateDoc(ref, { inviteeEmail: deleteField() }));
    expect(
      await keys(`groups/${s.groupId}/invitations/${s.invitationId}`),
    ).toEqual(["createdAt", "inviteeEmail", "status"]);
  });
});
