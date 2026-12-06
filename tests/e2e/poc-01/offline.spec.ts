import { appendFileSync } from "node:fs";
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type TestInfo,
} from "@playwright/test";
import type { RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { Timestamp } from "firebase/firestore";
import {
  listAsAdmin,
  readAsAdmin as readWith,
  setAsAdmin,
} from "../../support/env";
import {
  groupDoc,
  memberDoc,
  userDoc,
} from "../../support/firestore/documents";
import { paths, randomAutoId, userPath } from "../../support/firestore/paths";
import type { ClientEvent } from "./client/protocol";
import { Device, testEnv } from "./emulator";

interface Shared {
  groupId: string;
  listId: string;
  itemId: string;
  list: string;
  item: string;
  b: Device;
}

const contexts: BrowserContext[] = [];
let env: RulesTestEnvironment;

test.beforeAll(async () => {
  env = await testEnv();
});

function readAsAdmin(path: string) {
  return readWith(env, path);
}

async function openDevice(browser: Browser, uid: string, persistent: boolean) {
  const context = await browser.newContext();
  contexts.push(context);
  return Device.open(context, uid, persistent);
}

test.afterEach(async () => {
  await Promise.all(contexts.splice(0).map((context) => context.close()));
});

/**
 * 管理者 B とメンバー A のグループに、A が担当する未購入の商品を1つ持つ利用中のリストを作る。
 * 購入先・リスト・商品は、B の端末から PoC-01 の操作で作る。
 */
async function sharedList(
  browser: Browser,
  testInfo: TestInfo,
): Promise<Shared> {
  const groupId = `g-${testInfo.project.name}-${String(testInfo.workerIndex)}-${String(Date.now())}`;
  const now = Timestamp.now();
  const p = paths(groupId);
  // A は、B の招待で参加した後の形にする。
  const invitationId = randomAutoId();
  await setAsAdmin(env, p.group, {
    ...groupDoc("B", now),
    memberUids: ["B", "A"],
  });
  await setAsAdmin(env, p.invitation(invitationId), {
    createdAt: now,
    status: "consumed",
    consumedAt: now,
  });
  await setAsAdmin(env, p.member("B"), memberDoc("B", "B", null, now));
  await setAsAdmin(env, p.member("A"), memberDoc("A", "A", invitationId, now));
  for (const uid of ["A", "B"]) {
    await setAsAdmin(env, userPath(uid), {
      ...userDoc(now),
      currentGroupId: groupId,
    });
  }
  const b = await openDevice(browser, "B", false);
  await b.run("購入先", {
    name: "createStore",
    groupId,
    storeName: "スーパー",
  });
  const { storeId } = (await b.settled("購入先")).value as { storeId: string };
  await b.run("リスト", {
    name: "createList",
    groupId,
    storeId,
    listName: "12/5",
  });
  const listId = (await b.settled("リスト")).value as string;
  await b.run("商品", {
    name: "addItem",
    groupId,
    listId,
    item: { name: "牛乳", quantity: 1, assigneeUid: "A" },
  });
  const { itemId } = (await b.settled("商品")).value as { itemId: string };
  const list = `groups/${groupId}/lists/${listId}`;
  return { groupId, listId, itemId, list, item: `${list}/items/${itemId}`, b };
}

function lastSnapshot(events: ClientEvent[], path: string) {
  return events.findLast(
    (event): event is Extract<ClientEvent, { kind: "snapshot" }> =>
      event.kind === "snapshot" && event.path === path,
  );
}

async function record(
  testInfo: TestInfo,
  observation: Record<string, unknown>,
) {
  const body = {
    id: testInfo.title,
    browser: testInfo.project.name,
    ...observation,
  };
  await testInfo.attach("observation", {
    body: JSON.stringify(body, null, 2),
    contentType: "application/json",
  });
  const file = process.env.POC_RECORD;
  if (file) appendFileSync(file, `${JSON.stringify(body)}\n`);
}

const partners = {
  相手は何もしない: {
    reason: null,
    act: () => Promise.resolve(),
  },
  "P01-04 相手がリストを終える": {
    reason: "list-closed",
    act: (s: Shared) =>
      s.b.run("相手の操作", {
        name: "closeList",
        groupId: s.groupId,
        listId: s.listId,
      }),
  },
  "P01-08 相手が利用中のリストを削除する": {
    reason: "list-deleted",
    act: (s: Shared) =>
      s.b.run("相手の操作", {
        name: "deleteList",
        groupId: s.groupId,
        listId: s.listId,
      }),
  },
  "相手が A をメンバーから外す": {
    reason: "no-access",
    act: (s: Shared) =>
      s.b.commit("相手の操作", [
        {
          type: "update",
          path: `groups/${s.groupId}`,
          data: { memberUids: ["B"] },
        },
        { type: "delete", path: `groups/${s.groupId}/members/A` },
      ]),
  },
} as const;

for (const [scenario, partner] of Object.entries(partners)) {
  for (const persistent of [true, false]) {
    for (const reload of [true, false]) {
      const name = `${scenario}（永続化${persistent ? "あり" : "なし"}・再読み込み${reload ? "あり" : "なし"}）`;

      test(`A のオフラインのチェックの結果が操作記録に残る：${name}`, async ({
        browser,
      }, testInfo) => {
        const s = await sharedList(browser, testInfo);
        const a = await openDevice(browser, "A", persistent);
        await a.watch(s.item);
        await expect
          .poll(async () => lastSnapshot(await a.events(), s.item)?.fromCache)
          .toBe(false);

        await a.goOffline();
        await a.check(s.groupId, s.listId, s.itemId, true);
        await expect
          .poll(
            async () => lastSnapshot(await a.events(), s.item)?.data?.purchased,
          )
          .toBe(true);

        expect(await readAsAdmin(s.item)).toMatchObject({ purchased: false });
        await partner.act(s);
        if (partner.reason)
          expect(await s.b.settled("相手の操作")).toMatchObject({ ok: true });
        const listAfterPartner = await readAsAdmin(s.list);

        const sdkBeforeReload = await a.events();
        if (reload) {
          await a.restorePageNetwork();
          await a.reload();
          await a.watch(s.item);
        }
        await a.goOnline();
        const records = await a.reconcile();
        const sdk = (reload ? [] : sdkBeforeReload).concat(
          (await a.events()).slice(reload ? 0 : sdkBeforeReload.length),
        );

        const item = await readAsAdmin(s.item);
        if (!partner.reason) {
          // 永続化なしで再読み込みすると、SDK の送信待ちは消え、記録だけが残る。
          const lost = !persistent && reload;
          expect(records).toEqual([
            expect.objectContaining({
              state: lost ? "unknown" : "confirmed",
              reason: null,
            }),
          ]);
          expect(item).toMatchObject({ purchased: !lost });
          // 同じ操作が2回届くと、版が2つ以上進む。
          expect(await readAsAdmin(s.list)).toMatchObject({
            revision: (listAfterPartner?.revision as number) + (lost ? 0 : 1),
          });
        } else {
          // 再読み込みしなければ、SDK の Promise でサーバーの拒否が分かる。
          // 再読み込みすると分からないので、今のサーバーの状態から決める。
          const inferred =
            partner.reason === "no-access" ? "unknown" : "not-applied";
          expect(records).toEqual([
            expect.objectContaining({
              state: reload ? inferred : "rejected",
              reason: partner.reason,
              purchased: true,
            }),
          ]);
          if (!reload) {
            expect(sdk).toContainEqual(
              expect.objectContaining({
                kind: "settled",
                label: "チェック",
                code: "permission-denied",
              }),
            );
          }
          if (partner.reason === "list-deleted") {
            expect(await readAsAdmin(s.list)).toBeUndefined();
            expect(await listAsAdmin(env, `${s.list}/items`)).toHaveLength(0);
            expect(await listAsAdmin(env, `${s.list}/ops`)).toHaveLength(0);
          } else {
            expect(item).toMatchObject({ purchased: false });
            expect(await readAsAdmin(s.list)).toEqual(listAfterPartner);
          }
        }

        await a.reload();
        expect(await a.records()).toEqual(records);

        await record(testInfo, {
          persistent,
          reload,
          records,
          sdk,
        });
      });
    }
  }
}

for (const persistent of [true, false]) {
  test(`P01-07 オフラインでは終了できない（永続化${persistent ? "あり" : "なし"}）`, async ({
    browser,
  }, testInfo) => {
    const s = await sharedList(browser, testInfo);
    const a = await openDevice(browser, "A", persistent);
    await a.watch(s.list);
    await expect
      .poll(async () => lastSnapshot(await a.events(), s.list)?.fromCache)
      .toBe(false);

    await a.goOffline();
    const startedAt = Date.now();
    await a.run("終了", {
      name: "closeList",
      groupId: s.groupId,
      listId: s.listId,
    });
    const offline = await a.settled("終了", 60_000);
    const elapsedMs = Date.now() - startedAt;

    await a.goOnline();
    await a.waitForPendingWrites();
    await expect
      .poll(async () =>
        (await a.events()).find((e) => e.kind === "pending-writes-settled"),
      )
      .toMatchObject({ ok: true });
    await expect
      .poll(async () => lastSnapshot(await a.events(), s.list)?.fromCache)
      .toBe(false);
    const list = await readAsAdmin(s.list);

    expect(offline).toMatchObject({ ok: false, code: "unavailable" });
    expect(list).toMatchObject({ status: "active" });

    // 同じ端末で、オンラインなら終了できる。
    await a.run("オンラインの終了", {
      name: "closeList",
      groupId: s.groupId,
      listId: s.listId,
    });
    expect(await a.settled("オンラインの終了")).toMatchObject({ ok: true });
    expect(await readAsAdmin(s.list)).toMatchObject({ status: "closed" });

    await record(testInfo, {
      persistent,
      offline,
      elapsedMs,
      status: list?.status,
    });
  });
}
