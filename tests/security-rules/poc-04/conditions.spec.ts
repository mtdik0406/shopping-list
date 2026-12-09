// Rules の条件ごとに、その条件だけで拒否される書き込みと、条件を満たして成立する対照を並べる（poc-02/conditions.spec.ts と同じ形）。
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  deleteDoc,
  doc,
  getDoc,
  setDoc,
  writeBatch,
  type Firestore,
} from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import { createEnv, deleteAsAdmin, setAsAdmin } from "../../support/env";
import { paths, userPath } from "../../support/firestore/paths";
import {
  clearMembership,
  joinByInvitation,
} from "../../support/operations/membership";
import {
  deleteUserData,
  startGroupDeletion,
} from "../../support/operations/deletion";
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
  /** 消さずに残す文書。 */
  keep?: "A" | "B" | "invitation";
  /** グループに足す変更。 */
  extra?: Record<string, unknown>;
}

/** 読まずに書く削除の始まり。既定は、memberUids を管理者だけにし、A・B のメンバー文書と招待を消す。 */
function rawStart(
  db: Firestore,
  s: Scenario,
  { memberUids = ["A"], keep, extra = {} }: RawStart = {},
) {
  const p = paths(s.groupId);
  const batch = writeBatch(db);
  batch.update(doc(db, p.group), { status: "deleting", memberUids, ...extra });
  if (keep !== "A") batch.delete(doc(db, p.member("A")));
  if (keep !== "B") batch.delete(doc(db, p.member("B")));
  if (keep !== "invitation")
    batch.delete(doc(db, p.invitation(s.invitationId)));
  return batch.commit();
}

async function twoMembers() {
  const s = await groupWithInvitation(env);
  await joinByInvitation(s.db("B"), "B", s.groupId, s.invitationId, "B");
  return s;
}

describe("グループの削除の始まり（2人）", () => {
  // 参加で招待は使用済みになり、activeInvitationId は null。使用済みの招待は残してよい。
  it("対照：管理者が相手を外し、全員のメンバー文書を消して始める", async () => {
    const s = await twoMembers();
    await assertSucceeds(rawStart(s.db("A"), s, { keep: "invitation" }));
  });

  it("管理者でないメンバーは始められない", async () => {
    const s = await twoMembers();
    await assertFails(rawStart(s.db("B"), s, { keep: "invitation" }));
  });

  // 管理者のメンバー文書を消せるのは管理者だけなので、その文書がない状態で、始める人の条件だけを試す。
  it("管理者のメンバー文書がなくても、管理者でないメンバーは始められない", async () => {
    const s = await twoMembers();
    await deleteAsAdmin(env, paths(s.groupId).member("A"));
    const db = s.db("B");
    const p = paths(s.groupId);
    const batch = writeBatch(db);
    batch.update(doc(db, p.group), { status: "deleting", memberUids: ["A"] });
    batch.delete(doc(db, p.member("B")));
    await assertFails(batch.commit());
  });

  it("memberUids を管理者だけにしなければ始められない", async () => {
    const s = await twoMembers();
    await assertFails(
      rawStart(s.db("A"), s, { keep: "invitation", memberUids: ["A", "C"] }),
    );
  });

  it.each(["A", "B"] as const)(
    "%s のメンバー文書（呼び名）を残せない",
    async (uid) => {
      const s = await twoMembers();
      const p = paths(s.groupId);
      const db = s.db("A");
      const batch = writeBatch(db);
      batch.update(doc(db, p.group), { status: "deleting", memberUids: ["A"] });
      batch.delete(doc(db, p.member(uid === "A" ? "B" : "A")));
      await assertFails(batch.commit());
    },
  );

  it("ほかの項目を同時に変えられない", async () => {
    const s = await twoMembers();
    await assertFails(
      rawStart(s.db("A"), s, { keep: "invitation", extra: { adminUid: "B" } }),
    );
  });
});

describe("グループの削除の始まり（有効な招待がある）", () => {
  it("対照：同じ書き込みで、期限に関係なく招待を消す", async () => {
    const s = await groupWithInvitation(env);
    await assertSucceeds(rawStart(s.db("A"), s, { keep: "B" }));
  });

  it("招待を残せない", async () => {
    const s = await groupWithInvitation(env);
    const p = paths(s.groupId);
    const db = s.db("A");
    const batch = writeBatch(db);
    batch.update(doc(db, p.group), { status: "deleting", memberUids: ["A"] });
    batch.delete(doc(db, p.member("A")));
    await assertFails(batch.commit());
  });

  it("削除を始めずに、招待や自分のメンバー文書だけを消せない", async () => {
    const s = await groupWithInvitation(env);
    const p = paths(s.groupId);
    await assertFails(deleteDoc(doc(s.db("A"), p.invitation(s.invitationId))));
    await assertFails(deleteDoc(doc(s.db("A"), p.member("A"))));
  });
});

describe("宛先の本人による招待の読み取り", () => {
  it("対照：グループが active なら読める", async () => {
    const s = await groupWithInvitation(env);
    await assertSucceeds(
      getDoc(doc(s.db("B"), paths(s.groupId).invitation(s.invitationId))),
    );
  });

  it.each([
    ["deleting", { status: "deleting", memberUids: ["A"] }],
    ["deleted", { status: "deleted", memberUids: [] }],
  ] as const)(
    "宛先が残っていても、グループが %s なら読めない",
    async (_, group) => {
      const s = await groupWithInvitation(env);
      await setAsAdmin(env, paths(s.groupId).group, { ...group });
      await assertFails(
        getDoc(doc(s.db("B"), paths(s.groupId).invitation(s.invitationId))),
      );
    },
  );
});

describe("削除中のグループ", () => {
  async function deleting() {
    const s = await twoMembers();
    await startGroupDeletion(s.db("A"), s.groupId);
    return s;
  }

  it("管理者でも、グループの文書は消せない", async () => {
    const s = await deleting();
    await assertFails(deleteDoc(doc(s.db("A"), paths(s.groupId).group)));
  });

  it("配下は管理者だけが読んで消せる。相手と未認証の利用者はできない", async () => {
    const s = await deleting();
    const path = paths(s.groupId).invitation(s.invitationId);
    const anonymous = env
      .unauthenticatedContext()
      .firestore() as unknown as Firestore;
    for (const db of [s.db("B"), anonymous]) {
      await assertFails(getDoc(doc(db, path)));
      await assertFails(deleteDoc(doc(db, path)));
    }
    await assertSucceeds(getDoc(doc(s.db("A"), path)));
    await assertSucceeds(deleteDoc(doc(s.db("A"), path)));
  });

  it("対照：管理者は、項目を状態と空の memberUids だけにした削除済みの印にできる", async () => {
    const s = await deleting();
    await assertSucceeds(
      setDoc(doc(s.db("A"), paths(s.groupId).group), {
        status: "deleted",
        memberUids: [],
      }),
    );
  });

  it.each<[string, string, Record<string, unknown>]>([
    ["相手", "B", { status: "deleted", memberUids: [] }],
    [
      "管理者が項目を残す",
      "A",
      { status: "deleted", memberUids: [], adminUid: "A" },
    ],
    [
      "管理者が memberUids に残る",
      "A",
      { status: "deleted", memberUids: ["A"] },
    ],
  ])("%s の削除済みの印は拒否する", async (_, uid, data) => {
    const s = await deleting();
    await assertFails(setDoc(doc(s.db(uid), paths(s.groupId).group), data));
  });

  it("管理者は、削除済みの印にする前に所属の印と users を消せない", async () => {
    const s = await deleting();
    await assertFails(clearMembership(s.db("A"), "A"));
    await assertFails(deleteUserData(s.db("A"), "A"));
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
