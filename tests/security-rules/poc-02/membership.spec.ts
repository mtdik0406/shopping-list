import {
  assertFails,
  assertSucceeds,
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
  writeBatch,
  type Firestore,
} from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createEnv } from "../../support/env";
import { memberDoc } from "../../support/firestore/documents";
import {
  createGroup,
  joinByInvitation,
} from "../../support/operations/membership";
import { groupWithInvitation } from "../../support/scenario";
import { rawJoin } from "../support/raw";
import { seedSharedList, sharedWrites, type SharedSeed } from "./shared-writes";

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

/** 共有データへの読み書きをすべて拒否されることを確かめる。 */
async function expectNoSharedAccess(
  db: Firestore,
  uid: string,
  groupId: string,
  seed: SharedSeed,
) {
  await assertFails(getDoc(doc(db, `groups/${groupId}`)));
  await assertFails(getDocs(collection(db, `groups/${groupId}/members`)));
  await assertFails(getDoc(doc(db, `groups/${groupId}/members/A`)));
  await assertFails(getDocs(collection(db, `groups/${groupId}/invitations`)));
  await assertFails(getDoc(doc(db, `groups/${groupId}/lists/${seed.listId}`)));
  await assertFails(
    getDocs(collection(db, `groups/${groupId}/lists/${seed.listId}/items`)),
  );
  // メンバーなら成立する書き込み（対照は「メンバーは共有データを書ける」）。
  for (const write of Object.values(sharedWrites(db, uid, groupId, seed)))
    await assertFails(write());
}

describe("対照", () => {
  it("メンバーは、共有データを書ける", async () => {
    const s = await groupWithInvitation(env);
    const seed = await seedSharedList(env, s.groupId);
    for (const write of Object.values(
      sharedWrites(s.db("A"), "A", s.groupId, seed),
    )) {
      await assertSucceeds(write());
    }
  });
});

describe("P02-01 参加前の利用者", () => {
  it("参加前は、宛先の本人も宛先でない利用者も共有データにアクセスできない", async () => {
    const s = await groupWithInvitation(env);
    const seed = await seedSharedList(env, s.groupId);
    for (const uid of ["B", "C"]) {
      await expectNoSharedAccess(s.db(uid), uid, s.groupId, seed);
      await assertFails(
        getDocs(collection(s.db(uid), `groups/${s.groupId}/invitations`)),
      );
    }
    await assertSucceeds(
      getDoc(
        doc(s.db("B"), `groups/${s.groupId}/invitations/${s.invitationId}`),
      ),
    );
    await assertFails(
      getDoc(
        doc(s.db("C"), `groups/${s.groupId}/invitations/${s.invitationId}`),
      ),
    );
  });
});

describe("P02-06 所属と管理者の偽装", () => {
  it("別のグループに所属している利用者は参加できず、2つ目のグループも作れない", async () => {
    const s = await groupWithInvitation(env);
    await createGroup(s.db("B"), "B", "B");
    // 宛先の本人でも、ほかのグループに所属している間は招待（宛先）を読めない（FR-005）。
    await assertFails(
      getDoc(
        doc(s.db("B"), `groups/${s.groupId}/invitations/${s.invitationId}`),
      ),
    );
    await assertFails(rawJoin(s.db("B"), "B", s.groupId, s.invitationId));
    await assertFails(
      joinByInvitation(s.db("B"), "B", s.groupId, s.invitationId, "B", {
        clientChecks: false,
      }),
    );
    await assertFails(
      createGroup(s.db("B"), "B", "B", { clientChecks: false }),
    );
    await assertFails(
      updateDoc(doc(s.db("B"), "users/B"), { currentGroupId: s.groupId }),
    );
  });

  it("参加した利用者は、2つ目のグループを作れない", async () => {
    const s = await groupWithInvitation(env);
    await joinByInvitation(s.db("B"), "B", s.groupId, s.invitationId, "B");
    await assertFails(
      createGroup(s.db("B"), "B", "B", { clientChecks: false }),
    );
    await assertFails(
      updateDoc(doc(s.db("B"), "users/B"), { currentGroupId: null }),
    );
  });

  it("一般メンバーは管理者の操作をできない", async () => {
    const s = await groupWithInvitation(env);
    await joinByInvitation(s.db("B"), "B", s.groupId, s.invitationId, "B");
    const db = s.db("B");
    await assertFails(
      updateDoc(doc(db, `groups/${s.groupId}`), { adminUid: "B" }),
    );
    await assertFails(
      updateDoc(doc(db, `groups/${s.groupId}/members/B`), { role: "admin" }),
    );
    await assertFails(
      getDocs(collection(db, `groups/${s.groupId}/invitations`)),
    );
    // 管理者 A を除外し、B だけを残す書き込み。
    const removeAdmin = writeBatch(db);
    removeAdmin.update(doc(db, `groups/${s.groupId}`), { memberUids: ["B"] });
    removeAdmin.delete(doc(db, `groups/${s.groupId}/members/A`));
    await assertFails(removeAdmin.commit());
    await assertFails(deleteDoc(doc(db, `groups/${s.groupId}/members/A`)));
    await assertFails(
      updateDoc(doc(db, `groups/${s.groupId}`), { memberUids: ["B"] }),
    );
  });

  it("所属していない利用者は、SDK で直接読み書きできない", async () => {
    const s = await groupWithInvitation(env);
    const seed = await seedSharedList(env, s.groupId);
    const db = s.db("D");
    await expectNoSharedAccess(db, "D", s.groupId, seed);
    await assertFails(getDoc(doc(db, "users/A")));
    await assertFails(updateDoc(doc(db, "users/A"), { currentGroupId: null }));
    await assertFails(
      setDoc(doc(db, `groups/${s.groupId}/members/D`), {
        ...memberDoc("D", "D", s.invitationId),
        joinedAt: new Date(),
      }),
    );
    await assertFails(
      updateDoc(doc(db, `groups/${s.groupId}`), { memberUids: ["A", "D"] }),
    );
    await assertFails(
      updateDoc(doc(db, `groups/${s.groupId}/invitations/${s.invitationId}`), {
        status: "revoked",
      }),
    );
  });

  it("管理者は脱退できない（FR-008）", async () => {
    const s = await groupWithInvitation(env);
    await joinByInvitation(s.db("B"), "B", s.groupId, s.invitationId, "B");
    await assertFails(
      deleteDoc(doc(s.db("A"), `groups/${s.groupId}/members/A`)),
    );
  });
});

describe("P02-09 宛先と呼び名の参照範囲", () => {
  it("宛先は管理者と宛先の本人だけが読め、呼び名はメンバー同士だけが読める", async () => {
    const s = await groupWithInvitation(env);
    const path = `groups/${s.groupId}/invitations/${s.invitationId}`;
    for (const uid of ["C", "D"])
      await assertFails(getDoc(doc(s.db(uid), path)));
    await assertSucceeds(getDoc(doc(s.db("A"), path)));
    await assertSucceeds(getDoc(doc(s.db("B"), path)));
    for (const uid of ["B", "C", "D"]) {
      await assertFails(
        getDocs(collection(s.db(uid), `groups/${s.groupId}/members`)),
      );
    }

    await joinByInvitation(s.db("B"), "B", s.groupId, s.invitationId, "B");
    // 参加した B は一般メンバーなので、招待を読めない。
    await assertFails(getDoc(doc(s.db("B"), path)));
    await assertFails(
      getDocs(collection(s.db("B"), `groups/${s.groupId}/invitations`)),
    );
    const members = await getDocs(
      collection(s.db("B"), `groups/${s.groupId}/members`),
    );
    expect(members.docs.map((d) => d.get("nickname") as string).sort()).toEqual(
      ["B", "太郎"],
    );
    await assertSucceeds(
      getDoc(doc(s.db("A"), `groups/${s.groupId}/members/B`)),
    );
    for (const uid of ["C", "D"]) {
      await assertFails(
        getDocs(collection(s.db(uid), `groups/${s.groupId}/members`)),
      );
    }
  });
});
