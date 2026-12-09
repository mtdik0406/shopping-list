import type { RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { type Browser, expect, type Page, test } from "@playwright/test";
import {
  createEnv,
  deleteAsAdmin,
  mergeAsAdmin,
  readAsAdmin,
  setAsAdmin,
} from "../support/env";
import { stapleDoc } from "../support/firestore/documents";
import { paths, randomAutoId, userPath } from "../support/firestore/paths";
import { remainingUnder } from "../support/firestore/remaining";
import { cacheContains } from "./support/cache";
import { joinAsPartner, signUp } from "./support/groups";
import { seedList } from "./support/lists";
import { blockListenStream, blockWriteStream } from "./support/network";
import {
  inNewDevice,
  lookUpAccount,
  newAccount,
  openApp,
  signIn,
} from "./support/session";

let env: RulesTestEnvironment;

test.beforeAll(async () => {
  env = await createEnv();
});

test.afterAll(async () => {
  await env.cleanup();
});

/** グループの下には削除済みの印のほかに何も残らず、管理者の所属の印がない（ADR 0021）。 */
async function expectGroupGone(groupId: string, adminUid: string) {
  const group = paths(groupId).group;
  expect(await remainingUnder(group)).toEqual([group]);
  expect(await readAsAdmin(env, group)).toEqual({
    status: "deleted",
    memberUids: [],
  });
  expect(
    (await readAsAdmin(env, userPath(adminUid)))?.currentGroupId,
  ).toBeNull();
}

/** 管理者が削除を始めた直後と同じ状態にする：相手を外し、全員のメンバー文書を消す。 */
async function startDeletionAsAdmin(
  groupId: string,
  adminUid: string,
  partnerUid?: string,
) {
  await mergeAsAdmin(env, paths(groupId).group, {
    status: "deleting",
    memberUids: [adminUid],
  });
  for (const uid of [adminUid, partnerUid])
    if (uid !== undefined) await deleteAsAdmin(env, paths(groupId).member(uid));
}

async function openAccountDelete(page: Page) {
  await page.goto("/settings");
  await page.getByRole("button", { name: "アカウントを削除" }).click();
  await expect(page).toHaveURL(/\/settings\/account\/delete$/);
}

test("AC-05 管理者が削除されるものを確かめてグループを削除すると、共有データが残らず、はじめにへ戻る", async ({
  page,
}) => {
  const a = await signUp(env, page);
  await joinAsPartner(env, a.groupId, a.uid, randomAutoId(), "花子");
  const active = await seedList(env, a.groupId, [
    { name: "牛乳", assigneeUid: a.uid },
  ]);
  await seedList(env, a.groupId, [{ name: "卵", assigneeUid: a.uid }], {
    status: "closed",
    storeId: active.storeId,
  });
  await setAsAdmin(
    env,
    paths(a.groupId).staple(randomAutoId()),
    stapleDoc({
      storeId: active.storeId,
      name: "豆腐",
      nameKey: "豆腐",
      usualQty: 1,
    }),
  );

  // 管理者は、アカウントを削除する前にグループを削除する（FR-009）。
  await openAccountDelete(page);
  await expect(page.getByText("先にグループの削除が必要です")).toBeVisible();
  await page.getByRole("button", { name: "グループを削除" }).click();
  await expect(page).toHaveURL(/\/settings\/group\/delete$/);
  await expect(page.getByRole("listitem")).toHaveText([
    "リスト 2件（履歴を含む）",
    "定番 1件・購入先 1件",
    "メンバー・招待",
  ]);

  await page.getByLabel("元に戻せないことを確認").check();
  await page.getByRole("button", { name: "グループを削除" }).click();
  await expect(page).toHaveURL(/\/welcome$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("はじめに");
  await expectGroupGone(a.groupId, a.uid);

  // アプリから復元できない。
  await page.goto("/lists");
  await expect(page).toHaveURL(/\/welcome$/);
});

test("AC-05 一般メンバーはグループを削除できず、アカウントの削除の前に抜ける", async ({
  page,
  browser,
}) => {
  const a = await signUp(env, page);
  await inNewDevice(browser, async (other) => {
    const b = await signUp(env, other);
    await joinAsPartner(env, a.groupId, a.uid, b.uid, b.nickname);
    await openAccountDelete(other);
    await expect(
      other.getByText("先にグループから抜ける必要があります"),
    ).toBeVisible();
    await expect(
      other.getByRole("button", { name: "グループを削除" }),
    ).toHaveCount(0);
    const remove = other.getByRole("button", { name: "アカウントを削除" });
    await expect(remove).toHaveAttribute("aria-disabled", "true");
    // aria-disabled でも押下を受けて理由を出す（ui.md 第7章 AppButton）。
    await remove.click({ force: true });
    await expect(
      other.getByText("先にグループから抜けてください"),
    ).toBeVisible();

    await other.goto("/settings/group/delete");
    await expect(other).toHaveURL(/\/settings$/);
  });
  expect((await readAsAdmin(env, paths(a.groupId).group))?.status).toBe(
    "active",
  );
});

test("グループの削除中に相手が開くと、グループから外れましたを出し、はじめにへ戻れる", async ({
  page,
  browser,
}) => {
  const a = await signUp(env, page);
  await inNewDevice(browser, async (other) => {
    const b = await signUp(env, other);
    await joinAsPartner(env, a.groupId, a.uid, b.uid, b.nickname);
    await startDeletionAsAdmin(a.groupId, a.uid, b.uid);

    await other.goto("/lists");
    await expect(other).toHaveURL(/\/removed$/);
    await other.getByRole("button", { name: "はじめに戻る" }).click();
    await expect(other).toHaveURL(/\/welcome$/);
    expect(
      (await readAsAdmin(env, userPath(b.uid)))?.currentGroupId,
    ).toBeNull();
  });
});

test("止まったグループの削除は、管理者が開き直すと続きを消し終えてから、はじめにへ戻る", async ({
  page,
}) => {
  const a = await signUp(env, page);
  await seedList(env, a.groupId, [
    { name: "牛乳", assigneeUid: a.uid },
    { name: "卵", assigneeUid: a.uid },
  ]);
  await startDeletionAsAdmin(a.groupId, a.uid);

  await page.goto("/lists");
  await expect(page).toHaveURL(/\/welcome$/);
  await expectGroupGone(a.groupId, a.uid);
});

/** A のグループに B が所属し、B の端末が利用中のリストの商品をキャッシュに入れたところまで進める。 */
async function partnerHoldingCache(page: Page, browser: Browser) {
  const a = await signUp(env, page);
  await seedList(env, a.groupId, [{ name: "牛乳", assigneeUid: a.uid }]);
  const context = await browser.newContext();
  const other = await context.newPage();
  const b = newAccount();
  await openApp(other);
  await signIn(other, b);
  await expect(other).toHaveURL(/\/welcome$/);
  const bUid = await lookUpAccount(b);
  if (bUid === undefined) throw new Error("アカウントがない");
  await joinAsPartner(env, a.groupId, a.uid, bUid, "花子");
  await other.goto("/lists");
  await expect(other).toHaveURL(/\/lists$/);
  await expect.poll(async () => cacheContains(other, "牛乳")).toBe(true);
  return { context, other };
}

async function deleteGroup(page: Page) {
  await page.goto("/settings/group/delete");
  await page.getByLabel("元に戻せないことを確認").check();
  await page.getByRole("button", { name: "グループを削除" }).click();
  await expect(page).toHaveURL(/\/welcome$/);
}

test("FR-007 グループの削除の後、開いていた相手の端末は共有データを消してから外れた画面になる", async ({
  page,
  browser,
}) => {
  const { context, other } = await partnerHoldingCache(page, browser);
  try {
    await deleteGroup(page);
    await expect(
      other.getByRole("heading", { name: "グループから外れました" }),
    ).toBeVisible({ timeout: 30_000 });
    expect(await cacheContains(other, "牛乳")).toBe(false);
  } finally {
    await context.close();
  }
});

test("FR-007 閉じている間にグループを削除された相手は、次に開いたときに共有データを消してから外れた画面になる", async ({
  page,
  browser,
}) => {
  const { context, other } = await partnerHoldingCache(page, browser);
  try {
    await other.close();
    await deleteGroup(page);

    const reopened = await context.newPage();
    await openApp(reopened, "/lists");
    await expect(
      reopened.getByRole("heading", { name: "グループから外れました" }),
    ).toBeVisible();
    expect(await cacheContains(reopened, "牛乳")).toBe(false);
  } finally {
    await context.close();
  }
});

/** 利用中のリスト・履歴があるグループを作り、S-33 で確認するところまで進める。 */
async function prepareGroupDeletion(page: Page) {
  const a = await signUp(env, page);
  const active = await seedList(env, a.groupId, [
    { name: "牛乳", assigneeUid: a.uid },
    { name: "卵", assigneeUid: a.uid },
  ]);
  await seedList(env, a.groupId, [{ name: "豆腐", assigneeUid: a.uid }], {
    status: "closed",
    storeId: active.storeId,
  });
  await page.goto("/settings/group/delete");
  await expect(page.getByText("リスト 2件（履歴を含む）")).toBeVisible();
  await page.getByLabel("元に戻せないことを確認").check();
  return {
    ...a,
    activeItems: active.items,
    start: () => page.getByRole("button", { name: "グループを削除" }).click(),
    status: async () =>
      (await readAsAdmin(env, paths(a.groupId).group))?.status,
  };
}

test("PoC-04 削除を始めた後に通じなくなると、続きを削除できることを示し、通じると消し終える", async ({
  page,
  context,
}) => {
  test.setTimeout(90_000);
  const a = await prepareGroupDeletion(page);
  // 始まりのトランザクション（REST）は通し、配下を読む購読（Listen の stream）を止める。
  await blockListenStream(context);
  await a.start();

  await expect(page.getByText("削除を終えられませんでした")).toBeVisible({
    timeout: 30_000,
  });
  expect(await a.status()).toBe("deleting");

  await context.unrouteAll({ behavior: "ignoreErrors" });
  // SDK がつなぎ直す前に押すと、もう一度失敗する。そのときは押し直す。
  await expect(async () => {
    const retry = page.getByRole("button", { name: "続きを削除" });
    if (await retry.isVisible()) await retry.click();
    await expect(page).toHaveURL(/\/welcome$/, { timeout: 5_000 });
  }).toPass({ timeout: 60_000 });
  await expectGroupGone(a.groupId, a.uid);
});

test("PoC-04 削除の途中でページを閉じても、開き直すと続きを消し終える", async ({
  page,
  context,
}) => {
  test.setTimeout(90_000);
  const a = await prepareGroupDeletion(page);
  // 配下を消すまとめた書き込み（Write の stream）を止め、途中で止まった状態でページを閉じる。
  await blockWriteStream(context);
  await a.start();
  await expect(page.getByText("削除しています")).toBeVisible();
  await expect.poll(a.status).toBe("deleting");
  expect(await a.activeItems()).toHaveLength(2);
  await page.close();
  await context.unrouteAll({ behavior: "ignoreErrors" });

  const reopened = await context.newPage();
  await reopened.goto("/");
  await expect(reopened).toHaveURL(/\/welcome$/, { timeout: 30_000 });
  await expectGroupGone(a.groupId, a.uid);
});

test("AC-05 所属のない利用者は、ログインし直してアカウントを削除できる", async ({
  page,
}) => {
  const account = newAccount();
  await openApp(page);
  await signIn(page, account);
  await expect(page).toHaveURL(/\/welcome$/);
  const uid = await lookUpAccount(account);
  if (uid === undefined) throw new Error("アカウントがない");
  expect(await readAsAdmin(env, userPath(uid))).toBeDefined();

  await page.getByRole("button", { name: "アカウントを削除" }).click();
  await expect(page).toHaveURL(/\/settings\/account\/delete$/);
  await page.getByRole("button", { name: "アカウントを削除" }).click();
  await page
    .getByRole("dialog", { name: "アカウントを削除しますか" })
    .getByRole("button", { name: "削除する" })
    .click();
  await page.getByText(account.email).click();

  await expect(page).toHaveURL(/\/login$/);
  expect(await readAsAdmin(env, userPath(uid))).toBeUndefined();
  expect(await lookUpAccount(account)).toBeUndefined();
});
