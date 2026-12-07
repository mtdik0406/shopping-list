// Rules の条件ごとに、その条件だけで拒否される書き込みと、条件を満たして成立する対照を並べる（poc-02/conditions.spec.ts と同じ形）。
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  deleteDoc,
  deleteField,
  doc,
  writeBatch,
  type Firestore,
} from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import { createEnv } from "../../support/env";
import { paths, userPath } from "../../support/firestore/paths";
import { joinByInvitation } from "../../support/poc-02/operations";
import { startGroupDeletion } from "../../support/poc-04/operations";
import { groupWithInvitation, type Scenario } from "../../support/scenario";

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

interface RawStart {
  memberUids?: string[];
  deleteMember?: boolean;
  eraseInvitee?: boolean;
}

/** 読まずに書く削除の始まり。既定は、B を外してメンバー文書を消し、招待には触れない。 */
function rawStart(
  db: Firestore,
  s: Scenario,
  {
    memberUids = ["A"],
    deleteMember = true,
    eraseInvitee = false,
  }: RawStart = {},
) {
  const p = paths(s.groupId);
  const batch = writeBatch(db);
  batch.update(doc(db, p.group), { status: "deleting", memberUids });
  if (deleteMember) batch.delete(doc(db, p.member("B")));
  if (eraseInvitee)
    batch.update(doc(db, p.invitation(s.invitationId)), {
      status: "revoked",
      inviteeEmail: deleteField(),
    });
  return batch.commit();
}

describe("グループの削除の始まり（2人）", () => {
  async function twoMembers() {
    const s = await groupWithInvitation(env);
    await joinByInvitation(s.db("B"), "B", s.groupId, s.invitationId, "B");
    return s;
  }

  it("対照：管理者が相手を外し、相手のメンバー文書を消して始める", async () => {
    const s = await twoMembers();
    await assertSucceeds(rawStart(s.db("A"), s));
  });

  it("管理者でないメンバーは始められない", async () => {
    const s = await twoMembers();
    await assertFails(rawStart(s.db("B"), s));
  });

  it("memberUids を管理者だけにしなければ始められない", async () => {
    const s = await twoMembers();
    await assertFails(rawStart(s.db("A"), s, { memberUids: ["A", "C"] }));
  });

  it("相手のメンバー文書（呼び名）を残せない", async () => {
    const s = await twoMembers();
    await assertFails(rawStart(s.db("A"), s, { deleteMember: false }));
  });
});

describe("グループの削除の始まり（有効な招待がある）", () => {
  it("対照：同じ書き込みで招待を取り消し、宛先を消す", async () => {
    const s = await groupWithInvitation(env);
    await assertSucceeds(
      rawStart(s.db("A"), s, { deleteMember: false, eraseInvitee: true }),
    );
  });

  it("招待の宛先を残せない", async () => {
    const s = await groupWithInvitation(env);
    await assertFails(rawStart(s.db("A"), s, { deleteMember: false }));
  });
});

describe("グループの文書の削除", () => {
  it("削除を始める前は、管理者でも消せない", async () => {
    const s = await groupWithInvitation(env);
    await assertFails(deleteDoc(doc(s.db("A"), paths(s.groupId).group)));
  });

  it("削除中は、管理者だけが配下とグループの文書を消せる", async () => {
    const s = await groupWithInvitation(env);
    await joinByInvitation(s.db("B"), "B", s.groupId, s.invitationId, "B");
    await startGroupDeletion(s.db("A"), s.groupId);
    const p = paths(s.groupId);
    for (const path of [p.member("A"), p.group]) {
      await assertFails(deleteDoc(doc(s.db("B"), path)));
      await assertSucceeds(deleteDoc(doc(s.db("A"), path)));
    }
  });
});

describe("users の削除（FR-009）", () => {
  it("所属の印があれば、本人でも消せない", async () => {
    const s = await groupWithInvitation(env);
    await assertFails(deleteDoc(doc(s.db("A"), userPath("A"))));
  });

  it("他人の users は消せない", async () => {
    const s = await groupWithInvitation(env);
    await assertFails(deleteDoc(doc(s.db("A"), userPath("C"))));
  });

  it("対照：所属がない本人は消せる", async () => {
    const s = await groupWithInvitation(env);
    await assertSucceeds(deleteDoc(doc(s.db("C"), userPath("C"))));
  });
});
