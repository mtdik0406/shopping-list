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
} from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createEnv,
  deleteAsAdmin,
  device,
  listAsAdmin,
  readAsAdmin,
} from "../support/env";
import { groupDoc, memberDoc } from "../support/firestore/documents";
import { allowedCreatorPath, randomAutoId } from "../support/firestore/paths";
import {
  createGroup,
  joinByInvitation,
  registerUser,
} from "../support/operations/membership";
import { allowCreators, groupWithInvitation } from "../support/scenario";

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

describe("グループの作成は許可リストの利用者に限る", () => {
  it("対照：許可リストにいる利用者は作れる", async () => {
    await allowCreators(env, ["E"]);
    await registerUser(device(env, "E"), "E");
    await assertSucceeds(createGroup(device(env, "E"), "E", "E"));
  });

  it("許可リストにいない利用者は作れず、何も書かれない", async () => {
    await registerUser(device(env, "E"), "E");
    const db = device(env, "E");
    const groupId = randomAutoId();
    const batch = writeBatch(db);
    batch.set(doc(db, `groups/${groupId}`), groupDoc("E"));
    batch.set(
      doc(db, `groups/${groupId}/members/E`),
      memberDoc("E", "E", null),
    );
    batch.update(doc(db, "users/E"), { currentGroupId: groupId });
    await assertFails(batch.commit());
    await assertFails(createGroup(db, "E", "E"));
    expect(await listAsAdmin(env, "groups")).toEqual([]);
    expect(await listAsAdmin(env, `groups/${groupId}/members`)).toEqual([]);
    expect((await readAsAdmin(env, "users/E"))?.currentGroupId).toBeNull();
  });

  it("一覧に A だけがいると、同じく未所属の B は作れず、A は作れる", async () => {
    await allowCreators(env, ["A"]);
    for (const uid of ["A", "B"]) await registerUser(device(env, uid), uid);
    await assertFails(createGroup(device(env, "B"), "B", "B"));
    await assertSucceeds(createGroup(device(env, "A"), "A", "A"));
  });

  it("一覧にいても、グループを作らずに管理者のメンバー文書だけを作れない", async () => {
    await allowCreators(env, ["E"]);
    await registerUser(device(env, "E"), "E");
    await assertFails(
      setDoc(
        doc(device(env, "E"), `groups/${randomAutoId()}/members/E`),
        memberDoc("E", "E", null),
      ),
    );
  });

  it("許可リストにいない利用者も、招待で参加できる", async () => {
    const s = await groupWithInvitation(env);
    await deleteAsAdmin(env, allowedCreatorPath("B"));
    expect(
      await joinByInvitation(s.db("B"), "B", s.groupId, s.invitationId, "B"),
    ).toBe("joined");
  });

  it("作成した後に許可リストから外しても、グループを使い続けられる", async () => {
    const s = await groupWithInvitation(env);
    await deleteAsAdmin(env, allowedCreatorPath("A"));
    await assertSucceeds(getDoc(doc(s.db("A"), `groups/${s.groupId}`)));
    await assertSucceeds(
      updateDoc(doc(s.db("A"), `groups/${s.groupId}/members/A`), {
        nickname: "花子",
      }),
    );
  });
});

describe("許可リストはクライアントから読み書きできない", () => {
  it.each([
    ["載っている", true],
    ["載っていない", false],
  ])("%s本人も、読めず、書けない", async (_label, listed) => {
    if (listed) await allowCreators(env, ["E"]);
    const db = device(env, "E");
    await assertFails(getDoc(doc(db, allowedCreatorPath("E"))));
    await assertFails(getDocs(collection(db, "allowedCreators")));
    await assertFails(setDoc(doc(db, allowedCreatorPath("E")), {}));
    await assertFails(deleteDoc(doc(db, allowedCreatorPath("E"))));
  });
});
