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
  updateDoc,
  writeBatch,
  type Firestore,
} from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createEnv,
  device,
  mergeAsAdmin,
  readAsAdmin,
} from "../../support/env";
import {
  bumpList,
  groupDoc,
  itemDoc,
  memberDoc,
} from "../../support/firestore/documents";
import { sha256Hex } from "../../support/firestore/hash";
import { randomAutoId } from "../../support/firestore/paths";
import {
  clearMembership,
  createGroup,
  createInvitation,
  joinByInvitation,
  registerUser,
  removeMember,
} from "../../support/operations/membership";
import {
  allowCreators,
  groupWithInvitation,
  type Scenario,
} from "../../support/scenario";
import {
  closeSeededList,
  seedItem,
  seedList,
  seedStore,
} from "./shared-writes";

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

interface Lists extends Scenario {
  /** 利用中のリスト。 */
  l1: string;
  /** 終了済みのリスト。 */
  l2: string;
  items: { a: string; b1: string; b2: string; h: string };
}

/** A と B のグループ。利用中のリスト L1 に A・B の担当の商品、終了済みのリスト L2 に B の担当の商品がある。 */
async function twoMembersWithLists(): Promise<Lists> {
  const s = await groupWithInvitation(env);
  await joinByInvitation(s.db("B"), "B", s.groupId, s.invitationId, "B");
  const storeId = await seedStore(env, s.groupId, "S");
  const l1 = await seedList(env, s.groupId, storeId);
  const l2 = await seedList(env, s.groupId, storeId);
  const items = {
    a: await seedItem(env, s.groupId, l1, "a", "A"),
    b1: await seedItem(env, s.groupId, l1, "b1", "B"),
    b2: await seedItem(env, s.groupId, l1, "b2", "B"),
    h: await seedItem(env, s.groupId, l2, "h", "B"),
  };
  await closeSeededList(env, s.groupId, l2, "S");
  return { ...s, l1, l2, items };
}

async function expectReassigned(s: Lists) {
  for (const id of [s.items.a, s.items.b1, s.items.b2]) {
    expect(
      (await readAsAdmin(env, `groups/${s.groupId}/lists/${s.l1}/items/${id}`))
        ?.assigneeUid,
    ).toBe("A");
  }
  expect(
    (
      await readAsAdmin(
        env,
        `groups/${s.groupId}/lists/${s.l2}/items/${s.items.h}`,
      )
    )?.assigneeUid,
  ).toBe("B");
  expect((await readAsAdmin(env, `groups/${s.groupId}`))?.memberUids).toEqual([
    "A",
  ]);
  expect(
    await readAsAdmin(env, `groups/${s.groupId}/members/B`),
  ).toBeUndefined();
}

function updateItemA(db: Firestore, uid: string, s: Lists) {
  const batch = writeBatch(db);
  batch.update(
    doc(db, `groups/${s.groupId}/lists/${s.l1}/items/${s.items.a}`),
    {
      purchased: true,
      updatedAt: serverTimestamp(),
      lastOpId: `${uid}:u`,
    },
  );
  batch.update(doc(db, `groups/${s.groupId}/lists/${s.l1}`), bumpList());
  return batch.commit();
}

async function expectNoAccess(s: Lists) {
  const db = s.db("B");
  await assertFails(getDoc(doc(db, `groups/${s.groupId}`)));
  await assertFails(getDocs(collection(db, `groups/${s.groupId}/members`)));
  await assertFails(
    getDocs(collection(db, `groups/${s.groupId}/lists/${s.l1}/items`)),
  );
  // メンバーなら成立する書き込み（対照は A）。
  await assertFails(updateItemA(db, "B", s));
  await assertSucceeds(updateItemA(s.db("A"), "A", s));
}

describe("P02-07 脱退・除外", () => {
  it("B が脱退すると、B はアクセスできず、利用中の商品の担当は A、履歴の担当は B のまま", async () => {
    const s = await twoMembersWithLists();
    await removeMember(s.db("B"), "B", s.groupId, "B");
    await expectReassigned(s);
    await expectNoAccess(s);
    expect((await readAsAdmin(env, "users/B"))?.currentGroupId).toBeNull();
  });

  it("A が B を除外すると、B はアクセスできず、B が所属を消した後は新しいグループを作れる", async () => {
    const s = await twoMembersWithLists();
    await removeMember(s.db("A"), "A", s.groupId, "B");
    await expectReassigned(s);
    await expectNoAccess(s);
    await assertSucceeds(clearMembership(s.db("B"), "B"));
    await assertSucceeds(createGroup(s.db("B"), "B", "B"));
  });

  it("除外の直後に同じグループへ招待し直されたら、残った所属の印を消して参加できる", async () => {
    const s = await twoMembersWithLists();
    await removeMember(s.db("A"), "A", s.groupId, "B");
    const fresh = await createInvitation(s.db("A"), s.groupId, "b@example.com");
    expect(await joinByInvitation(s.db("B"), "B", s.groupId, fresh, "B")).toBe(
      "joined",
    );
    expect((await readAsAdmin(env, `groups/${s.groupId}`))?.memberUids).toEqual(
      ["A", "B"],
    );
  });

  it("所属しているうちは、本人が所属を消せない", async () => {
    const s = await twoMembersWithLists();
    await assertFails(clearMembership(s.db("B"), "B"));
  });

  it("脱退した利用者を担当にした商品は書けない", async () => {
    const s = await twoMembersWithLists();
    await removeMember(s.db("A"), "A", s.groupId, "B");
    const db = s.db("A");
    const list = doc(db, `groups/${s.groupId}/lists/${s.l1}`);
    const write = async (assigneeUid: string) => {
      const name = `n${assigneeUid}`;
      const nameKey = name.toLowerCase();
      const batch = writeBatch(db);
      batch.set(
        doc(
          db,
          `groups/${s.groupId}/lists/${s.l1}/items/${await sha256Hex(nameKey)}`,
        ),
        itemDoc({ name, nameKey, quantity: 1, assigneeUid }, "A:w"),
      );
      batch.update(list, bumpList());
      return batch.commit();
    };
    await assertSucceeds(write("A"));
    await assertFails(write("B"));
    const update = (assigneeUid: string) => {
      const batch = writeBatch(db);
      batch.update(
        doc(db, `groups/${s.groupId}/lists/${s.l1}/items/${s.items.a}`),
        { assigneeUid, updatedAt: serverTimestamp(), lastOpId: "A:x" },
      );
      batch.update(list, bumpList());
      return batch.commit();
    };
    await assertFails(update("B"));
    await assertSucceeds(update("A"));
  });

  it("メンバーの文書を消さずに、グループのメンバーの一覧だけを減らせない", async () => {
    const s = await twoMembersWithLists();
    const db = s.db("A");
    await assertFails(
      updateDoc(doc(db, `groups/${s.groupId}`), { memberUids: ["A"] }),
    );
    expect((await readAsAdmin(env, `groups/${s.groupId}`))?.memberUids).toEqual(
      ["A", "B"],
    );
  });
});

describe("所属の印が指すグループがない（Issue #116）", () => {
  /** B の印が、存在しないグループを指す。グループの削除が終わった後と同じ。 */
  async function lostMark(mark: unknown = randomAutoId()) {
    const db = (uid: string) => device(env, uid);
    await allowCreators(env, ["B", "D"]);
    for (const uid of ["B", "D"]) await registerUser(db(uid), uid);
    await mergeAsAdmin(env, "users/B", { currentGroupId: mark });
    return db;
  }

  /** B が groupId のグループを作る書き込み。印を書き換えるかを選べる。 */
  function rawCreateGroup(db: Firestore, groupId: string, writeMark: boolean) {
    const batch = writeBatch(db);
    batch.set(doc(db, `groups/${groupId}`), groupDoc("B"));
    batch.set(
      doc(db, `groups/${groupId}/members/B`),
      memberDoc("B", "B", null),
    );
    if (writeMark)
      batch.update(doc(db, "users/B"), { currentGroupId: groupId });
    return batch.commit();
  }

  it("対照：本人は印を消せ、新しいグループを作れる", async () => {
    const db = await lostMark();
    await assertSucceeds(clearMembership(db("B"), "B"));
    expect((await readAsAdmin(env, "users/B"))?.currentGroupId).toBeNull();
    await assertSucceeds(createGroup(db("B"), "B", "B"));
  });

  it("対照：印が null なら、指定した ID のグループを作れる", async () => {
    const db = (uid: string) => device(env, uid);
    await allowCreators(env, ["B"]);
    await registerUser(db("B"), "B");
    await assertSucceeds(rawCreateGroup(db("B"), randomAutoId(), true));
  });

  it("印が null でも、印を書かずにグループだけを作れない", async () => {
    const db = (uid: string) => device(env, uid);
    await allowCreators(env, ["B"]);
    await registerUser(db("B"), "B");
    await assertFails(rawCreateGroup(db("B"), randomAutoId(), false));
  });

  it("古い印が指すグループを、印を消さずに作り直せない", async () => {
    const groupId = randomAutoId();
    const db = await lostMark(groupId);
    await assertFails(rawCreateGroup(db("B"), groupId, false));
    await assertFails(rawCreateGroup(db("B"), groupId, true));
  });

  it("認証なしでは消せない", async () => {
    await lostMark();
    const db = env.unauthenticatedContext().firestore() as unknown as Firestore;
    await assertFails(updateDoc(doc(db, "users/B"), { currentGroupId: null }));
  });

  it("他人の印は消せない", async () => {
    const db = await lostMark();
    await assertFails(
      updateDoc(doc(db("D"), "users/B"), { currentGroupId: null }),
    );
  });

  it("文字列でない印は消せない", async () => {
    const db = await lostMark(1);
    await assertFails(clearMembership(db("B"), "B"));
  });

  it.each([
    [
      "ほかの項目も変える",
      { currentGroupId: null, createdAt: serverTimestamp() },
    ],
    ["別のグループに付け替える", { currentGroupId: randomAutoId() }],
  ])("拒否する：%s", async (_label, data) => {
    const db = await lostMark();
    await assertFails(updateDoc(doc(db("B"), "users/B"), data));
  });
});
