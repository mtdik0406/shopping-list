import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  collection,
  disableNetwork,
  doc,
  enableNetwork,
  getDoc,
  getDocs,
  getDocsFromServer,
  updateDoc,
  writeBatch,
  type Firestore,
} from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { REPEAT } from "../../support/constants";
import { createEnv, device, readAsAdmin } from "../../support/env";
import {
  bumpList,
  groupDoc,
  itemDoc,
  memberDoc,
  storeDoc,
  storeNameDoc,
} from "../../support/firestore/documents";
import { sha256Hex } from "../../support/firestore/hash";
import { paths, randomAutoId, userPath } from "../../support/firestore/paths";
import {
  createList,
  createStore,
  newOpId,
} from "../../support/operations/lists";
import {
  clearMembership,
  joinByInvitation,
} from "../../support/operations/membership";
import {
  deleteGroup,
  finishGroupDeletion,
  resumeGroupDeletion,
  startGroupDeletion,
} from "../../support/operations/deletion";
import { race, SERVER_REJECTIONS } from "../../support/race";
import { groupWithInvitation, type Scenario } from "../../support/scenario";
import { rawJoin } from "../support/raw";
import {
  expectGroupGone,
  populatedGroup,
  type Populated,
} from "../support/deletion";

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

// 拒否を確かめる書き込みは読まずに書き、拒否が読み取りではなく書き込みの Rules によることを示す。

async function blindAdd(
  db: Firestore,
  uid: string,
  groupId: string,
  listId: string,
) {
  const p = paths(groupId);
  const batch = writeBatch(db);
  batch.set(
    doc(db, p.item(listId, await sha256Hex("egg"))),
    itemDoc(
      { name: "egg", nameKey: "egg", quantity: 1, assigneeUid: uid },
      newOpId(uid),
    ),
  );
  batch.update(doc(db, p.list(listId)), bumpList());
  await batch.commit();
}

async function blindCreateStore(db: Firestore, groupId: string) {
  const p = paths(groupId);
  const storeId = randomAutoId();
  const batch = writeBatch(db);
  batch.set(doc(db, p.store(storeId)), storeDoc("八百屋"));
  batch.set(
    doc(db, p.storeName(await sha256Hex("八百屋"))),
    storeNameDoc(storeId),
  );
  await batch.commit();
}

describe("グループの削除（FR-008）", () => {
  it.each([
    ["メンバーがいる", true],
    ["期限切れの招待に宛先が残っている", false],
  ])(
    "%s グループを管理者が削除すると、削除済みの印のほかに何も残らず、所属の印も残らない",
    async (_, member) => {
      const s = await populatedGroup(env, { member });
      await deleteGroup(s.db("A"), "A", s.groupId);
      await resumeGroupDeletion(s.db("B"), "B");
      await expectGroupGone(env, s.groupId, ["A", "B"]);
    },
  );

  it("削除を始めた後は、相手は何も読み書きできず、管理者も読むことと消すことしかできない", async () => {
    const s = await populatedGroup(env, { member: true });
    const p = paths(s.groupId);
    const [a, b] = [s.db("A"), s.db("B")];
    await startGroupDeletion(a, s.groupId);

    await assertFails(getDoc(doc(b, p.group)));
    await assertFails(getDocs(collection(b, p.lists)));
    await assertFails(getDocs(collection(b, p.stores)));
    for (const [db, uid] of [
      [a, "A"],
      [b, "B"],
    ] as const) {
      await assertFails(blindCreateStore(db, s.groupId));
      await assertFails(blindAdd(db, uid, s.groupId, s.activeListId));
    }
    await assertFails(
      updateDoc(doc(a, p.group), { status: "active", memberUids: ["A", "B"] }),
    );
    await assertSucceeds(getDoc(doc(a, p.group)));
    await assertSucceeds(getDocs(collection(a, p.items(s.activeListId))));
    // 相手は、外された後に所属の印を消せる（ui.md S-35）。
    await assertSucceeds(clearMembership(b, "B"));
  });

  it("削除を始めた後は、宛先の本人は招待を読めず、参加できない", async () => {
    const s = await groupWithInvitation(env);
    await startGroupDeletion(s.db("A"), s.groupId);
    const b = s.db("B");
    await assertFails(
      getDoc(doc(b, paths(s.groupId).invitation(s.invitationId))),
    );
    await assertFails(rawJoin(b, "B", s.groupId, s.invitationId));
  });

  it("削除済みのグループの ID では、元の管理者もほかの作成者もグループを作り直せない", async () => {
    const s = await groupWithInvitation(env);
    await deleteGroup(s.db("A"), "A", s.groupId);
    const p = paths(s.groupId);
    for (const uid of ["A", "C"]) {
      const db = s.db(uid);
      const batch = writeBatch(db);
      batch.set(doc(db, p.group), groupDoc(uid));
      batch.set(doc(db, p.member(uid)), memberDoc(uid, uid, null));
      batch.update(doc(db, userPath(uid)), { currentGroupId: s.groupId });
      await assertFails(batch.commit());
    }
  });
});

describe("削除の中断と再開", () => {
  it.each<[string, (s: Populated) => Promise<void>]>([
    ["始まりの直後", () => Promise.resolve()],
    [
      "リストの配下を消している途中",
      async (s) => {
        const a = s.db("A");
        const batch = writeBatch(a);
        const ops = await getDocsFromServer(
          collection(a, paths(s.groupId).ops(s.activeListId)),
        );
        for (const d of ops.docs) batch.delete(d.ref);
        await batch.commit();
      },
    ],
  ])(
    "%s で止まっても、管理者が別の端末で開くと削除を終える",
    async (_, interrupt) => {
      const s = await populatedGroup(env, { member: true });
      await startGroupDeletion(s.db("A"), s.groupId);
      await interrupt(s);
      await resumeGroupDeletion(device(env, "A", 1), "A");
      await resumeGroupDeletion(s.db("B"), "B");
      await expectGroupGone(env, s.groupId, ["A", "B"]);
    },
  );

  it("オフラインで開くと、再開は失敗し、所属の印を消しに行かない", async () => {
    const s = await groupWithInvitation(env);
    await startGroupDeletion(s.db("A"), s.groupId);
    const a = device(env, "A", 1);
    await getDoc(doc(a, userPath("A")));
    await disableNetwork(a);
    try {
      await expect(resumeGroupDeletion(a, "A")).rejects.toMatchObject({
        code: "unavailable",
      });
    } finally {
      await enableNetwork(a);
    }
    expect((await readAsAdmin(env, userPath("A")))?.currentGroupId).toBe(
      s.groupId,
    );
  }, 30_000);
});

describe("削除の始まりと同時の操作", () => {
  // 読んでから書く参加では削除の始まりが、読まずに書く参加では参加が先に確定しやすいので、両方で試す。
  it.each<[string, (s: Scenario) => Promise<unknown>]>([
    [
      "読んでから書く参加",
      (s) => joinByInvitation(s.db("B"), "B", s.groupId, s.invitationId, "B"),
    ],
    [
      "読まずに書く参加",
      (s) => rawJoin(s.db("B"), "B", s.groupId, s.invitationId),
    ],
  ])(
    `%s と同時に始めると、参加が成立しないか、参加者も外して削除を終える（${REPEAT.toString()}回）`,
    async (label, join) => {
      const tally = { joinedFirst: 0, rejected: 0 };
      for (let i = 0; i < REPEAT; i++) {
        await env.clearFirestore();
        const s = await groupWithInvitation(env);
        const outcome = await race<unknown>(
          `グループの削除の始まりと${label}`,
          [startGroupDeletion(s.db("A"), s.groupId), join(s)],
          { accept: SERVER_REJECTIONS },
        );
        expect(outcome.results[0]?.status).toBe("fulfilled");
        if (outcome.results[1]?.status === "fulfilled") tally.joinedFirst++;
        else tally.rejected++;
        await finishGroupDeletion(s.db("A"), "A", s.groupId);
        await resumeGroupDeletion(s.db("B"), "B");
        await expectGroupGone(env, s.groupId, ["A", "B"]);
      }
      console.info(`グループの削除の始まりと${label}`, JSON.stringify(tally));
    },
  );

  it(`相手の追加・購入先の作成と同時に削除しても、何も残らない（${REPEAT.toString()}回）`, async () => {
    const tally = { accepted: 0, rejected: 0 };
    for (let i = 0; i < REPEAT; i++) {
      await env.clearFirestore();
      const s = await groupWithInvitation(env);
      await joinByInvitation(s.db("B"), "B", s.groupId, s.invitationId, "B");
      const store = await createStore(s.db("A"), s.groupId, "スーパー");
      if (store.type !== "ok") throw new Error(store.type);
      const listId = await createList(s.db("A"), s.groupId, store.storeId, "L");
      const b = s.db("B");
      const outcome = await race<unknown>(
        "グループの削除と相手の書き込み",
        [
          deleteGroup(s.db("A"), "A", s.groupId),
          blindAdd(b, "B", s.groupId, listId),
          createStore(b, s.groupId, "八百屋"),
        ],
        { accept: SERVER_REJECTIONS },
      );
      expect(outcome.results[0]?.status).toBe("fulfilled");
      for (const result of outcome.results.slice(1)) {
        if (result.status === "fulfilled") tally.accepted++;
        else tally.rejected++;
      }
      await resumeGroupDeletion(b, "B");
      await expectGroupGone(env, s.groupId, ["A", "B"]);
    }
    console.info("グループの削除と相手の書き込み", JSON.stringify(tally));
  });
});
