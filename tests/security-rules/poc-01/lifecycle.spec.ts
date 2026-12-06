import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  increment,
  serverTimestamp,
  Timestamp,
  updateDoc,
  writeBatch,
  type Firestore,
} from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createEnv, readAsAdmin } from "../poc-02/env";
import {
  addItem,
  changeListStore,
  closeList,
  createList,
  createStore,
  deleteList,
  finishDeletingList,
  newOpId,
  renameStore,
  setPurchased,
  setPurchasedBlind,
  sha256Hex,
  updateItem,
} from "./operations";
import {
  race,
  repeatConcurrently,
  REPEAT,
  sharedList,
  type ListScenario,
} from "./scenario";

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

async function withItem(s: ListScenario, listId = s.listId) {
  const added = await addItem(
    s.a,
    s.groupId,
    listId,
    { name: "牛乳", quantity: 1, assigneeUid: "A" },
    newOpId("A"),
  );
  if (added.type !== "added") throw new Error(added.type);
  return added.itemId;
}

function listDoc(s: ListScenario, listId = s.listId) {
  return readAsAdmin(env, `groups/${s.groupId}/lists/${listId}`);
}

/** 商品の書き込みのうち、リストの版を進めるもの。利用中のリストなら成立する。 */
function itemWrites(
  s: ListScenario,
  db: Firestore,
  uid: string,
  itemId: string,
) {
  const list = doc(db, `groups/${s.groupId}/lists/${s.listId}`);
  const touch = { revision: increment(1), updatedAt: serverTimestamp() };
  const newKey = `new-${uid}`;
  return [
    () =>
      setPurchasedBlind(db, s.groupId, s.listId, itemId, true, newOpId(uid)),
    async () => {
      const batch = writeBatch(db);
      batch.set(
        doc(
          db,
          `groups/${s.groupId}/lists/${s.listId}/items/${await sha256Hex(newKey)}`,
        ),
        {
          name: newKey,
          nameKey: newKey,
          quantity: 1,
          assigneeUid: "A",
          purchased: false,
          updatedAt: serverTimestamp(),
          lastOpId: `${uid}:c`,
        },
      );
      batch.update(list, touch);
      return batch.commit();
    },
    () => {
      const batch = writeBatch(db);
      batch.delete(
        doc(db, `groups/${s.groupId}/lists/${s.listId}/items/${itemId}`),
      );
      batch.update(list, touch);
      return batch.commit();
    },
  ];
}

async function expectItemWritesRejected(
  s: ListScenario,
  db: Firestore,
  itemId: string,
) {
  for (const write of itemWrites(s, db, "B", itemId))
    await assertFails(write());
}

describe("リストの版と商品の書き込み", () => {
  it("リストの版を進めない商品の書き込みは拒否する", async () => {
    const s = await sharedList(env);
    const itemId = await withItem(s);
    await assertFails(
      updateDoc(
        doc(s.b, `groups/${s.groupId}/lists/${s.listId}/items/${itemId}`),
        {
          purchased: true,
          updatedAt: serverTimestamp(),
          lastOpId: "B:x",
        },
      ),
    );
    await assertSucceeds(
      setPurchasedBlind(s.b, s.groupId, s.listId, itemId, true, newOpId("B")),
    );
  });

  it("商品の書き込みでリストの版を2つ進めることはできない", async () => {
    const s = await sharedList(env);
    const itemId = await withItem(s);
    const batch = writeBatch(s.b);
    batch.update(
      doc(s.b, `groups/${s.groupId}/lists/${s.listId}/items/${itemId}`),
      {
        purchased: true,
        updatedAt: serverTimestamp(),
        lastOpId: "B:x",
      },
    );
    batch.update(doc(s.b, `groups/${s.groupId}/lists/${s.listId}`), {
      revision: increment(2),
      updatedAt: serverTimestamp(),
    });
    await assertFails(batch.commit());
  });
  it("対照：利用中のリストなら、同じ書き込みはすべて成立する", async () => {
    const s = await sharedList(env);
    const itemId = await withItem(s);
    for (const write of itemWrites(s, s.b, "B", itemId))
      await assertSucceeds(write());
  });
});

describe("P01-05 終了（FR-025・026・033・034）", () => {
  it("終了の後は、商品の追加・変更・削除・購入チェックと、リストの変更・再開を拒否する", async () => {
    const s = await sharedList(env);
    const itemId = await withItem(s);
    expect(await closeList(s.a, s.groupId, s.listId)).toMatchObject({
      type: "ok",
    });

    await expectItemWritesRejected(s, s.b, itemId);
    expect(
      await setPurchased(s.b, s.groupId, s.listId, itemId, true, newOpId("B")),
    ).toEqual({
      type: "list-not-active",
    });
    const other = await createStore(s.a, s.groupId, "薬局");
    if (other.type !== "ok") throw new Error(other.type);
    expect(
      await changeListStore(s.b, s.groupId, s.listId, other.storeId),
    ).toEqual({
      type: "list-not-active",
    });
    const list = doc(s.b, `groups/${s.groupId}/lists/${s.listId}`);
    const touch = { revision: increment(1), updatedAt: serverTimestamp() };
    await assertFails(updateDoc(list, { ...touch, storeId: other.storeId }));
    await assertFails(updateDoc(list, { ...touch, name: "別の名前" }));
    await assertFails(
      updateDoc(list, { ...touch, status: "active", closedAt: null }),
    );
    await assertFails(
      updateDoc(list, { ...touch, storeNameAtClose: "書き換え" }),
    );
    expect(await listDoc(s)).toMatchObject({
      status: "closed",
      storeNameAtClose: "スーパー",
    });
  });

  it("終了の前に確定した編集は、終了の後も残る", async () => {
    const s = await sharedList(env);
    const itemId = await withItem(s);
    await setPurchasedBlind(
      s.b,
      s.groupId,
      s.listId,
      itemId,
      true,
      newOpId("B"),
    );
    await updateItem(
      s.b,
      s.groupId,
      s.listId,
      itemId,
      { quantity: 4 },
      newOpId("B"),
    );
    expect(await closeList(s.a, s.groupId, s.listId)).toMatchObject({
      type: "ok",
      revision: 4,
    });
    expect(
      await readAsAdmin(
        env,
        `groups/${s.groupId}/lists/${s.listId}/items/${itemId}`,
      ),
    ).toMatchObject({
      purchased: true,
      quantity: 4,
    });
  });

  it("終了時の購入先の名前は固定され、後で購入先の名前を変えても変わらない", async () => {
    const s = await sharedList(env);
    await closeList(s.a, s.groupId, s.listId);
    expect(
      await renameStore(s.a, s.groupId, s.storeId, "まちのスーパー"),
    ).toMatchObject({
      type: "ok",
    });
    expect((await listDoc(s))?.storeNameAtClose).toBe("スーパー");
  });

  it("空のリストも終了できる。購入先の名前や時刻を偽った終了は拒否する", async () => {
    const s = await sharedList(env);
    const list = doc(s.a, `groups/${s.groupId}/lists/${s.listId}`);
    const close = {
      status: "closed",
      revision: 1,
      updatedAt: serverTimestamp(),
    };
    await assertFails(
      updateDoc(list, {
        ...close,
        storeNameAtClose: "偽",
        closedAt: serverTimestamp(),
      }),
    );
    await assertFails(
      updateDoc(list, {
        ...close,
        storeNameAtClose: "スーパー",
        closedAt: Timestamp.now(),
      }),
    );
    await assertSucceeds(
      updateDoc(list, {
        ...close,
        storeNameAtClose: "スーパー",
        closedAt: serverTimestamp(),
      }),
    );
  });

  it(`終了と、読まずに書く購入チェック・トランザクションの変更を同時に送ると、終了の後に確定した商品の書き込みは0件（${REPEAT.toString()}回）`, async () => {
    const s = await sharedList(env);
    const tally = { beforeClose: 0, rejected: 0, retried: 0 };
    await repeatConcurrently(
      env,
      s,
      async (i) => {
        const listId = await createList(
          s.a,
          s.groupId,
          s.storeId,
          `L${i.toString()}`,
        );
        return { listId, itemId: await withItem(s, listId) };
      },
      async (t, { listId, itemId }) => {
        const outcome = await race<unknown>(
          "P01-05 終了と変更",
          [
            closeList(t.a, t.groupId, listId),
            setPurchasedBlind(
              t.b,
              t.groupId,
              listId,
              itemId,
              true,
              newOpId("B"),
            ),
            setPurchasedBlind(
              t.b,
              t.groupId,
              listId,
              itemId,
              false,
              newOpId("B"),
            ),
            updateItem(
              t.b,
              t.groupId,
              listId,
              itemId,
              { quantity: 2 },
              newOpId("B"),
            ),
          ],
          [t.a, t.b],
        );
        if (outcome.retried) tally.retried++;
        const [close, ...edits] = outcome.results;
        expect(close).toMatchObject({
          status: "fulfilled",
          value: { type: "ok" },
        });
        const confirmed = edits.filter(
          (r) =>
            r.status === "fulfilled" &&
            (r.value === undefined ||
              (r.value as { type: string }).type === "ok"),
        ).length;
        tally.beforeClose += confirmed;
        tally.rejected += edits.length - confirmed;

        const list = await listDoc(t, listId);
        const closedAt = (list?.closedAt as Timestamp).toMillis();
        expect(list?.status).toBe("closed");
        // 作成0 → 追加1 → 確定した変更 → 終了。
        expect(list?.revision).toBe(1 + confirmed + 1);
        const item = await readAsAdmin(
          env,
          `groups/${t.groupId}/lists/${listId}/items/${itemId}`,
        );
        expect((item?.updatedAt as Timestamp).toMillis()).toBeLessThanOrEqual(
          closedAt,
        );
      },
    );
    console.info("P01-05", JSON.stringify(tally));
  });
});

describe("P01-08 の前提：削除（FR-026・037）", () => {
  it("削除を始めた後は商品の書き込みを拒否し、終えると商品・操作 ID・リストが残らない", async () => {
    const s = await sharedList(env);
    const itemId = await withItem(s);
    await deleteList(s.a, s.groupId, s.listId);
    await expectItemWritesRejected(s, s.b, itemId);
    expect(await listDoc(s)).toBeUndefined();
    await env.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore() as unknown as Firestore;
      for (const sub of ["items", "ops"]) {
        const rest = await getDocs(
          collection(db, `groups/${s.groupId}/lists/${s.listId}/${sub}`),
        );
        expect(rest.size).toBe(0);
      }
    });
  });

  it("削除の途中で止まっても、別の端末が続きを消せる。途中の状態では商品を書けない", async () => {
    const s = await sharedList(env);
    const itemId = await withItem(s);
    await updateDoc(doc(s.a, `groups/${s.groupId}/lists/${s.listId}`), {
      status: "deleting",
      revision: increment(1),
      updatedAt: serverTimestamp(),
    });
    await expectItemWritesRejected(s, s.b, itemId);
    await finishDeletingList(s.b, s.groupId, s.listId);
    expect(await listDoc(s)).toBeUndefined();
  });

  it("終了済みのリストも削除できる。削除を始めずにリストの文書だけを消すことはできない", async () => {
    const s = await sharedList(env);
    await withItem(s);
    await assertFails(
      deleteDoc(doc(s.a, `groups/${s.groupId}/lists/${s.listId}`)),
    );
    await closeList(s.a, s.groupId, s.listId);
    await assertFails(
      deleteDoc(doc(s.a, `groups/${s.groupId}/lists/${s.listId}`)),
    );
    await deleteList(s.b, s.groupId, s.listId);
    expect(await listDoc(s)).toBeUndefined();
  });

  it("削除の始まりは、削除中のリストを active・closed に戻せない", async () => {
    const s = await sharedList(env);
    const list = doc(s.a, `groups/${s.groupId}/lists/${s.listId}`);
    const touch = { revision: increment(1), updatedAt: serverTimestamp() };
    await assertSucceeds(updateDoc(list, { ...touch, status: "deleting" }));
    await assertFails(updateDoc(list, { ...touch, status: "active" }));
    await assertFails(updateDoc(list, { ...touch, status: "closed" }));
  });

  it(`削除と、読まずに書く購入チェックを同時に送ると、商品は残らない（${REPEAT.toString()}回）`, async () => {
    const s = await sharedList(env);
    const tally = { beforeDelete: 0, rejected: 0 };
    await repeatConcurrently(
      env,
      s,
      async (i) => {
        const listId = await createList(
          s.a,
          s.groupId,
          s.storeId,
          `L${i.toString()}`,
        );
        return { listId, itemId: await withItem(s, listId) };
      },
      async (t, { listId, itemId }) => {
        const outcome = await race(
          "削除と購入チェック",
          [
            deleteList(t.a, t.groupId, listId),
            setPurchasedBlind(
              t.b,
              t.groupId,
              listId,
              itemId,
              true,
              newOpId("B"),
            ),
          ],
          [t.a, t.b],
        );
        if (outcome.results[1]?.status === "fulfilled") tally.beforeDelete++;
        else tally.rejected++;
        expect(outcome.results[0]?.status).toBe("fulfilled");
        expect(await listDoc(t, listId)).toBeUndefined();
        expect(
          await readAsAdmin(
            env,
            `groups/${t.groupId}/lists/${listId}/items/${itemId}`,
          ),
        ).toBeUndefined();
      },
    );
    console.info("削除と購入チェック", JSON.stringify(tally));
  });
});
