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
  onTestFinished,
  vi,
} from "vitest";
import { createEnv, device, setAsAdmin } from "../../support/env";
import { paths, randomAutoId } from "../../support/firestore/paths";
import { itemIdOf } from "../../support/operations/lists";
import { sharedList, type ListScenario } from "../support/lists";
import { Listeners, takeRetries, takeUsage } from "./meter";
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

// 履歴（終了済みのリスト）と、購入先の定番の数。リストの一覧の購読は履歴を読まない（Issue #217）。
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
    query(collection(db, group, "lists"), where("status", "==", "active")),
    collection(db, list, "items"),
    doc(db, list),
    query(collection(db, group, "staples"), where("storeId", "==", f.storeId)),
  ]);
}

function opId() {
  return newOpId("A" as UserUid, crypto.randomUUID());
}

// 端末ごとに空のキャッシュから始めるため、計測ごとに別の端末にする。試験が終われば、失敗しても閉じる。
let slot = 100;
function freshDevice(uid: string): Firestore {
  const db = device(env, uid, slot++);
  onTestFinished(async () => {
    // device は compat の Firestore を返すので、モジュールの terminate ではなく compat のメソッドで閉じる。
    await (db as unknown as { terminate(): Promise<void> }).terminate();
  });
  return db;
}

/** 試験が終われば、失敗しても購読をやめる。 */
function opened(listeners: Listeners): Listeners {
  onTestFinished(() => {
    listeners.stop();
  });
  return listeners;
}

interface Opened extends Fixture {
  groupId: GroupId;
  listId: ListId;
  devices: Firestore[];
  repoA: ReturnType<typeof firestoreShoppingListRepository>;
  screens: Listeners[];
}

/** 買い物画面を、A だけ（1人）か A と B（2人）が空のキャッシュから開き、読み終えるまで待つ。 */
async function openScreens(count: number, people: 1 | 2): Promise<Opened> {
  const f = await fixture(count);
  const devices = [
    freshDevice("A"),
    ...(people === 2 ? [freshDevice("B")] : []),
  ];
  const screens = devices.map((db) => opened(shoppingScreen(db, f)));
  await screenReads(screens);
  takeUsage();
  return {
    ...f,
    groupId: f.groupId as GroupId,
    listId: f.listId as ListId,
    devices,
    repoA: firestoreShoppingListRepository(devices[0]),
    screens,
  };
}

async function settle(screens: readonly Listeners[], quietMs?: number) {
  await Promise.all(screens.map((screen) => screen.settle(quietMs)));
}

/** 操作の後、開いている端末ごとの購読の読み取りの数。 */
async function screenReads(screens: readonly Listeners[]) {
  await settle(screens);
  return screens.map((screen) => screen.take());
}

function newItem(name: string) {
  const item = parseNewItem(
    { name, quantity: 1, assigneeUid: "A" as UserUid },
    ["A", "B"] as UserUid[],
  );
  if (!item.ok) throw new Error(item.error.code);
  return item.value;
}

describe.each([30, 100])("リストの商品が %i 品", (count) => {
  const openReads = 1 + 2 + 1 + 1 + count + 1 + STAPLES;

  it("起動：利用者の登録の確認と所属の読み取り（src/app/providers/session.ts）", async () => {
    await fixture(count);
    const b = freshDevice("B");
    takeUsage();
    await firestoreUserRegistry(b).register("B" as UserUid);
    await firestoreGroupRepository(b).findMembership("B" as UserUid);
    expect(takeUsage()).toEqual({ reads: 3, writes: 0, deletes: 0 });
  });

  it("買い物画面を開く：7つの購読が、結果の文書を1回ずつ読む", async () => {
    const f = await fixture(count);
    const screen = opened(shoppingScreen(freshDevice("A"), f));
    await screen.settle();
    expect(screen.take()).toBe(openReads);
  });

  it("履歴を開く：終了済みのリストを1件ずつ読む", async () => {
    const f = await fixture(count);
    const history = opened(
      new Listeners([
        query(
          collection(freshDevice("A"), "groups", f.groupId, "lists"),
          where("status", "==", "closed"),
        ),
      ]),
    );
    await history.settle();
    expect(history.take()).toBe(HISTORY);
  });

  it.each([1, 2] as const)(
    "購入チェック（%i人が開いている）：商品・リストの一覧・リストの購読に1件ずつ届く",
    async (people) => {
      const o = await openScreens(count, people);
      await o.repoA.setPurchased(
        o.groupId,
        o.listId,
        o.itemIds[0],
        true,
        opId(),
      );
      const reads = await screenReads(o.screens);
      expect(takeUsage()).toEqual({ reads: 0, writes: 2, deletes: 0 });
      expect(reads).toEqual(Array(people).fill(3));
    },
  );

  it("追加：リスト・操作 ID・商品を読み、商品・操作 ID を作ってリストの版を進める", async () => {
    const o = await openScreens(count, 2);
    await o.repoA.addOrMerge(
      o.groupId,
      o.listId,
      newItem("追加の商品"),
      opId(),
    );
    const reads = await screenReads(o.screens);
    expect(takeUsage()).toEqual({ reads: 3, writes: 3, deletes: 0 });
    expect(reads).toEqual([3, 3]);
  });

  it("同時の追加：トランザクションの試し直しは、試みごとに3回読み直す", async () => {
    const o = await openScreens(count, 2);
    const repoB = firestoreShoppingListRepository(o.devices[1]);
    takeRetries();
    await Promise.all([
      o.repoA.addOrMerge(o.groupId, o.listId, newItem("同時の商品A"), opId()),
      repoB.addOrMerge(
        o.groupId,
        o.listId,
        newItem("同時の商品B"),
        newOpId("B" as UserUid, crypto.randomUUID()),
      ),
    ]);
    const retried = takeRetries();
    await settle(o.screens);
    expect(takeUsage()).toEqual({
      reads: 6 + 3 * retried,
      writes: 6,
      deletes: 0,
    });
  });

  it("同期の照合1件（ADR 0016）：商品とリストを読み直す。照合の再試行も1回ごとに同じ", async () => {
    const o = await openScreens(count, 1);
    await o.repoA.readCheckResult(o.groupId, o.listId, o.itemIds[0]);
    expect(takeUsage()).toEqual({ reads: 2, writes: 0, deletes: 0 });
  });

  it("再接続：切れている間に変わった文書だけを読む（3品のチェック）", async () => {
    const o = await openScreens(count, 2);
    const b = o.devices[1];
    const [screenA, screenB] = o.screens as [Listeners, Listeners];
    await disableNetwork(b);
    for (const itemId of o.itemIds.slice(0, 3))
      await o.repoA.setPurchased(o.groupId, o.listId, itemId, true, opId());
    await screenA.settle();
    screenA.take();
    takeUsage();
    await enableNetwork(b);
    await screenB.settle(1500);
    // 変わった商品3件と、リストの一覧・リストの1件ずつ。
    expect(screenB.take()).toBe(5);
    expect(takeUsage()).toEqual({ reads: 0, writes: 0, deletes: 0 });
  });

  it("一覧を開いたときの止まった削除の確認：0件でも1回読む", async () => {
    const f = await fixture(count);
    const b = freshDevice("B");
    takeUsage();
    await firestoreShoppingListRepository(b).finishPendingDeletions(
      f.groupId as GroupId,
    );
    expect(takeUsage()).toEqual({ reads: 1, writes: 0, deletes: 0 });
  });

  it("終了：リストと購入先を読んでリストを書く。リストの購読に1件届き、利用中の一覧からは外れる", async () => {
    const o = await openScreens(count, 2);
    const closed = await o.repoA.close(o.groupId, o.listId);
    expect(closed.ok).toBe(true);
    const reads = await screenReads(o.screens);
    expect(takeUsage()).toEqual({ reads: 2, writes: 1, deletes: 0 });
    expect(reads).toEqual([1, 1]);
  });

  it("リストの削除：商品と操作 ID（0件でも1回）を読んで消し、リストを消す", async () => {
    const f = await fixture(count);
    const a = freshDevice("A");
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
      onTestFinished(stop);
    });
    await getDocFromServer(listRef);
    takeUsage();
    const started = await firestoreShoppingListRepository(a).delete(
      f.groupId as GroupId,
      f.listId as ListId,
    );
    expect(started.ok).toBe(true);
    await gone;
    await waitForPendingWrites(a);
    expect(takeUsage()).toEqual({
      reads: 1 + count + 1,
      writes: 1,
      deletes: count + 1,
    });
  });
});
