// PoC-05：アプリの操作ごとの read・write・delete の回数を、Emulator で数える（validation.md PoC-05）。
// 回数の数え方は ./meter.ts。Rules の get()・exists() の読み取りは SDK から見えないので、ここでは数えない。
import type { RulesTestEnvironment } from "@firebase/rules-unit-testing";
import {
  collection,
  disableNetwork,
  doc,
  enableNetwork,
  getDocFromServer,
  onSnapshot,
  type Firestore,
  query,
  Timestamp,
  waitForPendingWrites,
  where,
} from "firebase/firestore";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { createEnv, device, setAsAdmin } from "../../support/env";
import { paths, randomAutoId } from "../../support/firestore/paths";
import { itemIdOf } from "../../support/operations/lists";
import { sharedList, type ListScenario } from "../support/lists";
import { Listeners, takeUsage } from "./meter";
import { firestoreUserRegistry } from "@/features/auth/infrastructure/firestore-user-registry";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { UserUid } from "@/features/groups/domain/user-uid";
import { firestoreGroupRepository } from "@/features/groups/infrastructure/firestore-group-repository";
import {
  type ItemId,
  parseNewItem,
} from "@/features/shopping-lists/domain/item";
import type { ListId } from "@/features/shopping-lists/domain/list";
import { newOpId } from "@/features/shopping-lists/domain/op-id";
import { firestoreShoppingListRepository } from "@/features/shopping-lists/infrastructure/firestore-shopping-list-repository";

vi.mock("firebase/firestore", async (importOriginal) => {
  const { instrument } = await import("./meter");
  return instrument(await importOriginal());
});

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await createEnv();
});

// 通信を切って戻した端末の購読を Emulator が残し、次のデータの消去がその購読への通知で1回失敗する
// （firestore-debug.log の Stream is already completed）。失敗した消去の後は消せるので、1回だけ消し直す。
async function clearFirestore() {
  try {
    await env.clearFirestore();
  } catch {
    await env.clearFirestore();
  }
}

beforeEach(clearFirestore);

afterAll(async () => {
  // 後に実行するほかのファイルの消去が失敗しないよう、残った購読をここで外す。
  await clearFirestore();
  await env.cleanup();
});

// 履歴（終了済みのリスト）と、購入先の定番の数。リストの一覧の購読は履歴も読む。
const HISTORY = 5;
const STAPLES = 10;

interface Fixture extends ListScenario {
  itemIds: ItemId[];
}

/** A（管理者）と B のグループに、購入先・商品が count 品の利用中のリスト・履歴・定番を置く。 */
async function fixture(count: number): Promise<Fixture> {
  const s = await sharedList(env);
  const p = paths(s.groupId);
  const now = Timestamp.now();
  const itemIds: ItemId[] = [];
  for (let i = 0; i < count; i++) {
    const name = `商品${String(i + 1)}`;
    const itemId = (await itemIdOf(name)) as ItemId;
    itemIds.push(itemId);
    await setAsAdmin(env, p.item(s.listId, itemId), {
      name,
      nameKey: name,
      quantity: 1,
      assigneeUid: i % 2 === 0 ? "A" : "B",
      purchased: false,
      createdAt: now,
      updatedAt: now,
      lastOpId: "A:seed",
    });
  }
  for (let i = 0; i < HISTORY; i++)
    await setAsAdmin(env, p.list(randomAutoId()), {
      name: `履歴${String(i + 1)}`,
      storeId: s.storeId,
      status: "closed",
      storeNameAtClose: "スーパー",
      closedAt: now,
      createdAt: now,
      updatedAt: now,
      revision: 1,
    });
  for (let i = 0; i < STAPLES; i++) {
    const name = `定番${String(i + 1)}`;
    await setAsAdmin(env, p.staple(randomAutoId()), {
      storeId: s.storeId,
      name,
      nameKey: name,
      usualQty: 1,
    });
  }
  return { ...s, itemIds };
}

/** 買い物画面を開いた端末の購読（src/app/providers/prefetch.ts と src/app/composables/shopping-list.ts）。 */
function shoppingScreen(db: Firestore, f: Fixture) {
  const group = `groups/${f.groupId}`;
  const list = `${group}/lists/${f.listId}`;
  return new Listeners([
    doc(db, group),
    collection(db, group, "members"),
    collection(db, group, "stores"),
    collection(db, group, "lists"),
    collection(db, list, "items"),
    doc(db, list),
    query(collection(db, group, "staples"), where("storeId", "==", f.storeId)),
  ]);
}

function opId() {
  return newOpId("A" as UserUid, crypto.randomUUID());
}

// 端末ごとに空のキャッシュから始めるため、計測ごとに別の端末にする。
let slot = 100;
function freshDevice(uid: string): Firestore {
  return device(env, uid, slot++);
}

describe.each([30, 100])("リストの商品が %i 品", (count) => {
  const opened = 1 + 2 + 1 + (1 + HISTORY) + count + 1 + STAPLES;

  it("買い物画面を開く・購入チェック・追加・同期の照合（1人・2人）", async () => {
    const f = await fixture(count);
    const a = freshDevice("A");
    const b = freshDevice("B");
    const groupId = f.groupId as GroupId;
    const listId = f.listId as ListId;
    const repoA = firestoreShoppingListRepository(a);
    takeUsage();

    // 起動：利用者の登録の確認と所属の読み取り（src/app/providers/session.ts）。
    await firestoreUserRegistry(b).register("B" as UserUid);
    await firestoreGroupRepository(b).findMembership("B" as UserUid);
    const launch = takeUsage();
    expect(launch).toEqual({ reads: 3, writes: 0, deletes: 0 });

    // 1人が開いている。
    const screenA = shoppingScreen(a, f);
    await screenA.settle();
    expect(screenA.take()).toBe(opened);

    await repoA.setPurchased(groupId, listId, f.itemIds[0], true, opId());
    await screenA.settle();
    const check1 = takeUsage();
    const check1Listeners = [screenA.take()];
    expect(check1).toEqual({ reads: 0, writes: 2, deletes: 0 });
    // 商品・リストの一覧・リストの文書の3つの購読に、変わった文書が1件ずつ届く。
    expect(check1Listeners).toEqual([3]);

    // 2人が開いている。
    const screenB = shoppingScreen(b, f);
    await screenB.settle();
    expect(screenB.take()).toBe(opened);
    takeUsage();

    await repoA.setPurchased(groupId, listId, f.itemIds[1], true, opId());
    await Promise.all([screenA.settle(), screenB.settle()]);
    const check2 = takeUsage();
    const check2Listeners = [screenA.take(), screenB.take()];
    expect(check2).toEqual({ reads: 0, writes: 2, deletes: 0 });
    expect(check2Listeners).toEqual([3, 3]);

    const item = parseNewItem(
      { name: "追加の商品", quantity: 1, assigneeUid: "A" as UserUid },
      ["A", "B"] as UserUid[],
    );
    if (!item.ok) throw new Error(item.error.code);
    await repoA.addOrMerge(groupId, listId, item.value, opId());
    await Promise.all([screenA.settle(), screenB.settle()]);
    const add = takeUsage();
    const addListeners = [screenA.take(), screenB.take()];
    // リスト・操作 ID・商品を読み、商品・操作 ID を作ってリストの版を進める。
    expect(add).toEqual({ reads: 3, writes: 3, deletes: 0 });
    expect(addListeners).toEqual([3, 3]);

    // 同期の照合（ADR 0016）：記録の結果が決まっていないときに、商品とリストを読み直す。
    await repoA.readCheckResult(groupId, listId, f.itemIds[0]);
    const reconcile = takeUsage();
    expect(reconcile).toEqual({ reads: 2, writes: 0, deletes: 0 });

    // 再接続：B が通信を切っている間に A が3品をチェックする。
    await disableNetwork(b);
    for (const itemId of f.itemIds.slice(2, 5))
      await repoA.setPurchased(groupId, listId, itemId, true, opId());
    await screenA.settle();
    screenA.take();
    takeUsage();
    await enableNetwork(b);
    await screenB.settle(1500);
    // 変わった商品3件と、リストの一覧・リストの文書の1件ずつ。
    expect(screenB.take()).toBe(5);

    // リストの一覧の画面が開くたびに、途中で止まった削除を探す（0件でも1回）。
    await firestoreShoppingListRepository(b).finishPendingDeletions(groupId);
    const pending = takeUsage();
    expect(pending).toEqual({ reads: 1, writes: 0, deletes: 0 });

    // 終了：送信待ちを待ってから、リストと購入先を読んでリストを書く。
    const closed = await repoA.close(groupId, listId);
    expect(closed.ok).toBe(true);
    await Promise.all([screenA.settle(), screenB.settle()]);
    const close = takeUsage();
    const closeListeners = [screenA.take(), screenB.take()];
    expect(close).toEqual({ reads: 2, writes: 1, deletes: 0 });
    // リストの一覧とリストの文書の1件ずつ。
    expect(closeListeners).toEqual([2, 2]);

    screenA.stop();
    screenB.stop();
  });

  it("リストを削除する", async () => {
    const f = await fixture(count);
    const a = freshDevice("A");
    const groupId = f.groupId as GroupId;
    const listId = f.listId as ListId;
    const listRef = doc(a, paths(f.groupId).list(f.listId));
    // 削除の続きは待たずに返るので、リストの文書がサーバーで消えるまで待つ。
    const gone = new Promise<void>((resolve) => {
      const stop = onSnapshot(
        listRef,
        { includeMetadataChanges: true },
        (snapshot) => {
          const { fromCache, hasPendingWrites } = snapshot.metadata;
          if (snapshot.exists() || fromCache || hasPendingWrites) return;
          stop();
          resolve();
        },
      );
    });
    await getDocFromServer(listRef);
    takeUsage();
    const started = await firestoreShoppingListRepository(a).delete(
      groupId,
      listId,
    );
    expect(started.ok).toBe(true);
    await gone;
    await waitForPendingWrites(a);
    const deleted = takeUsage();
    // 始まり：リストを読んで削除中にする。続き：商品と操作 ID（0件でも1回）を読んで消し、リストを消す。
    expect(deleted).toEqual({
      reads: 1 + count + 1,
      writes: 1,
      deletes: count + 1,
    });
  });
});
