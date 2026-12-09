// Rules の条件ごとに、その条件だけで拒否される書き込みと、条件を満たして成立する対照を並べる（Issue #60）。
// 対照が成立することで、拒否が別の条件によるものではないことを示す。
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  collection,
  doc,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
  type Firestore,
} from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import { createEnv, device } from "../../support/env";
import {
  groupDoc,
  memberDoc,
  userDoc,
} from "../../support/firestore/documents";
import {
  createGroup,
  createInvitation,
  joinByInvitation,
  registerUser,
  removeMember,
} from "../../support/operations/membership";
import { allowCreators, groupWithInvitation } from "../../support/scenario";
import { rawJoin } from "../support/raw";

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

describe("users の作成", () => {
  const valid = () => userDoc();

  it("本人の UID で、所属なし・サーバーの時刻なら作れる", async () => {
    await assertSucceeds(setDoc(doc(device(env, "E"), "users/E"), valid()));
  });

  it.each<[string, string, Record<string, unknown>]>([
    ["他人の UID", "users/F", {}],
    ["所属が null でない", "users/E", { currentGroupId: "g" }],
    ["項目の追加", "users/E", { email: "E@example.com" }],
    // 端末の時計を読むと request.time と同じミリ秒になりうるので、固定の時刻にする。
    [
      "端末の時刻",
      "users/E",
      { createdAt: Timestamp.fromDate(new Date("2000-01-01T00:00:00Z")) },
    ],
  ])("拒否する：%s", async (_label, path, overrides) => {
    await assertFails(
      setDoc(doc(device(env, "E"), path), { ...valid(), ...overrides }),
    );
  });
});

describe("グループの作成", () => {
  /** createGroup と同じ3つの書き込みを、グループの値だけ変えて直接書く。 */
  async function rawCreateGroup(
    uid: string,
    overrides: Record<string, unknown> = {},
  ) {
    const db = device(env, uid);
    await allowCreators(env, [uid]);
    await registerUser(db, uid);
    const groupRef = doc(collection(db, "groups"));
    const batch = writeBatch(db);
    batch.set(groupRef, { ...groupDoc(uid), ...overrides });
    batch.set(
      doc(db, `groups/${groupRef.id}/members/${uid}`),
      memberDoc(uid, uid, null),
    );
    batch.update(doc(db, `users/${uid}`), { currentGroupId: groupRef.id });
    return batch.commit();
  }

  it("作成者が管理者で唯一のメンバーなら作れる", async () => {
    await assertSucceeds(rawCreateGroup("E"));
  });

  it.each([
    ["管理者が他人", { adminUid: "F" }],
    ["memberUids に他人", { memberUids: ["E", "F"] }],
    ["状態が active 以外", { status: "closed" }],
    ["招待を持っている", { activeInvitationId: "x".repeat(20) }],
    ["項目の追加", { name: "家族" }],
  ])("拒否する：%s", async (_label, overrides) => {
    await assertFails(rawCreateGroup("E", overrides));
  });
});

describe("招待による参加", () => {
  it("対照：宛先の本人がメンバーとして2人目に加わる", async () => {
    const s = await groupWithInvitation(env);
    await assertSucceeds(rawJoin(s.db("B"), "B", s.groupId, s.invitationId));
  });

  it("管理者の役割では参加できない", async () => {
    const s = await groupWithInvitation(env);
    await assertFails(
      rawJoin(s.db("B"), "B", s.groupId, s.invitationId, {
        memberExtra: { role: "admin" },
      }),
    );
  });

  it("memberUids の先頭（管理者）を差し替えられない", async () => {
    const s = await groupWithInvitation(env);
    await assertFails(
      rawJoin(s.db("B"), "B", s.groupId, s.invitationId, {
        memberUids: ["C", "B"],
      }),
    );
  });
});

describe("脱退", () => {
  it("対照：メンバーが脱退すると memberUids は管理者だけになる", async () => {
    const s = await groupWithInvitation(env);
    await joinByInvitation(s.db("B"), "B", s.groupId, s.invitationId, "B");
    await assertSucceeds(removeMember(s.db("B"), "B", s.groupId, "B"));
  });

  it("memberUids を空にできない", async () => {
    const s = await groupWithInvitation(env);
    await joinByInvitation(s.db("B"), "B", s.groupId, s.invitationId, "B");
    const db = s.db("B");
    const batch = writeBatch(db);
    batch.update(doc(db, `groups/${s.groupId}`), { memberUids: [] });
    batch.delete(doc(db, `groups/${s.groupId}/members/B`));
    batch.update(doc(db, "users/B"), { currentGroupId: null });
    await assertFails(batch.commit());
  });
});

describe("呼び名の変更", () => {
  async function joined() {
    const s = await groupWithInvitation(env);
    await joinByInvitation(s.db("B"), "B", s.groupId, s.invitationId, "B");
    const nickname = (
      db: Firestore,
      uid: string,
      data: Record<string, unknown>,
    ) => updateDoc(doc(db, `groups/${s.groupId}/members/${uid}`), data);
    return { ...s, nickname };
  }

  it("本人は 1〜200 の大きさの呼び名に変えられる", async () => {
    const s = await joined();
    await assertSucceeds(s.nickname(s.db("B"), "B", { nickname: "花子" }));
    await assertSucceeds(s.nickname(s.db("B"), "B", { nickname: "x" }));
    await assertSucceeds(
      s.nickname(s.db("B"), "B", { nickname: "x".repeat(200) }),
    );
  });

  it.each([
    ["空", { nickname: "" }],
    ["201", { nickname: "x".repeat(201) }],
    ["文字列でない", { nickname: 1 }],
    ["役割も変える", { nickname: "花子", role: "admin" }],
  ])("拒否する：%s", async (_label, data) => {
    const s = await joined();
    await assertFails(s.nickname(s.db("B"), "B", data));
  });

  it("他人の呼び名は、管理者でも変えられない", async () => {
    const s = await joined();
    await assertFails(s.nickname(s.db("A"), "B", { nickname: "花子" }));
    await assertFails(s.nickname(s.db("B"), "A", { nickname: "花子" }));
  });
});

describe("招待の宛先の長さ", () => {
  // ローカル部を伸ばして全体の長さを決める。
  const email = (length: number) =>
    `${"a".repeat(length - "@example.com".length)}@example.com`;

  async function group() {
    const db = device(env, "A");
    await allowCreators(env, ["A"]);
    await registerUser(db, "A");
    return { db, groupId: await createGroup(db, "A", "A") };
  }

  it("254文字ちょうどは作れる", async () => {
    const { db, groupId } = await group();
    await assertSucceeds(createInvitation(db, groupId, email(254)));
  });

  it("255文字は作れない", async () => {
    const { db, groupId } = await group();
    await assertFails(createInvitation(db, groupId, email(255)));
  });
});
