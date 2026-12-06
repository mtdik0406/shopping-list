import type { RulesTestEnvironment } from "@firebase/rules-unit-testing";
import {
  type Browser,
  type BrowserContext,
  expect,
  type Page,
  test,
} from "@playwright/test";
import { Timestamp } from "firebase/firestore";
import {
  createEnv,
  deleteAsAdmin,
  listAsAdmin,
  mergeAsAdmin,
  readAsAdmin,
  setAsAdmin,
} from "../support/env";
import { itemDoc, listDoc, storeDoc } from "../support/firestore/documents";
import { sha256Hex } from "../support/firestore/hash";
import { paths, randomAutoId } from "../support/firestore/paths";
import { findGroupByAdminNickname, joinAsPartner } from "./support/groups";
import { createGroup, newAccount, openApp, signIn } from "./support/session";

let env: RulesTestEnvironment;

test.beforeAll(async () => {
  env = await createEnv();
});

test.afterAll(async () => {
  await env.cleanup();
});

const LIST_NAME = "11月23日（月）";
const OFFLINE = "オフラインのため使えません";

async function signUp(page: Page) {
  const account = newAccount();
  await openApp(page);
  await signIn(page, account);
  await createGroup(page, account.displayName);
  const { group, adminUid } = await findGroupByAdminNickname(
    env,
    account.displayName,
  );
  return {
    uid: adminUid,
    nickname: account.displayName,
    groupId: group.id as string,
  };
}

/** 商品の作成は #102 の画面で行うので、ここでは Rules を外してリストと商品を置く。 */
async function seedList(
  groupId: string,
  items: { name: string; assigneeUid: string; purchased?: boolean }[],
  status: "active" | "closed" | "deleting" = "active",
) {
  const p = paths(groupId);
  const storeId = randomAutoId();
  const listId = randomAutoId();
  const now = Timestamp.now();
  await setAsAdmin(env, p.store(storeId), storeDoc("スーパー", "fish"));
  await setAsAdmin(env, p.list(listId), {
    ...listDoc(LIST_NAME, storeId, now),
    status,
    ...(status === "closed"
      ? { storeNameAtClose: "スーパー", closedAt: now }
      : {}),
  });
  for (const item of items)
    await setAsAdmin(env, p.item(listId, await sha256Hex(item.name)), {
      ...itemDoc(
        {
          name: item.name,
          nameKey: item.name,
          quantity: 1,
          assigneeUid: item.assigneeUid,
        },
        `${item.assigneeUid}:seed`,
        now,
      ),
      purchased: item.purchased ?? false,
    });
  const itemPath = async (name: string) =>
    p.item(listId, await sha256Hex(name));
  return {
    listId,
    storeId,
    list: () => readAsAdmin(env, p.list(listId)),
    item: async (name: string) => readAsAdmin(env, await itemPath(name)),
    items: () => listAsAdmin(env, `${p.list(listId)}/items`),
    /** 相手の端末が終了した後と同じ状態にする。 */
    closeAsPartner: () =>
      mergeAsAdmin(env, p.list(listId), {
        status: "closed",
        storeNameAtClose: "スーパー",
        closedAt: Timestamp.now(),
        revision: 1,
        updatedAt: Timestamp.now(),
      }),
    /** 相手の端末が削除し終えた後と同じ状態にする。 */
    deleteAsPartner: async () => {
      for (const item of items)
        await deleteAsAdmin(env, await itemPath(item.name));
      await deleteAsAdmin(env, p.list(listId));
    },
  };
}

async function inNewDevice(
  browser: Browser,
  body: (page: Page) => Promise<void>,
) {
  const context = await browser.newContext();
  try {
    await body(await context.newPage());
  } finally {
    await context.close();
  }
}

/** Emulator への接続だけを断つ。ブラウザはオンラインと判定したまま（ADR 0016）。 */
async function blockEmulator(context: BrowserContext) {
  await context.route(
    `http://${process.env.FIRESTORE_EMULATOR_HOST ?? ""}/**`,
    (route) => route.abort("internetdisconnected"),
  );
}

async function goOffline(context: BrowserContext) {
  await blockEmulator(context);
  await context.setOffline(true);
}

async function goOnline(context: BrowserContext) {
  await context.setOffline(false);
  await context.unrouteAll({ behavior: "ignoreErrors" });
}

const check = (page: Page, name: string) =>
  page.getByRole("button", { name: new RegExp(`^${name}、`) });

const finishButton = (page: Page) =>
  page.getByRole("button", { name: "買い物を終える", exact: true });

async function openMore(page: Page) {
  await page.getByRole("button", { name: "その他" }).click();
  return page.getByRole("dialog", { name: "その他" });
}

test("AC-16 チェックした後にリストの最後から終え、相手の端末も閲覧のみになり、履歴に残る", async ({
  page,
  browser,
}) => {
  const a = await signUp(page);
  await inNewDevice(browser, async (other) => {
    const b = await signUp(other);
    await joinAsPartner(env, a.groupId, a.uid, b.uid, b.nickname);
    const seeded = await seedList(a.groupId, [
      { name: "牛乳", assigneeUid: a.uid },
      { name: "卵", assigneeUid: b.uid },
    ]);

    await page.goto(`/lists/${seeded.listId}`);
    await other.goto(`/lists/${seeded.listId}`);
    await expect(check(page, "牛乳")).toBeVisible();
    // 何もチェックしていない間は出さない（ui.md S-12）。
    await expect(finishButton(page)).toHaveCount(0);

    await check(page, "牛乳").click();
    await finishButton(page).click();
    const confirm = page.getByRole("dialog", { name: "買い物を終えますか" });
    await expect(confirm).toContainText(
      `『${LIST_NAME}』は履歴に移り、変更できなくなります。${b.nickname}の未送信のチェックも反映されません。`,
    );
    await confirm.getByRole("button", { name: "買い物を終える" }).click();

    const summary = page.getByRole("dialog", { name: "おつかれさまでした" });
    await expect(summary).toContainText("1 品");
    expect(await seeded.list()).toMatchObject({
      status: "closed",
      storeNameAtClose: "スーパー",
    });

    // 相手の端末は閲覧のみになり、終えたことを知らせる（ui.md 6.1）。
    await expect(other.getByText("このリストは終了しました")).toBeVisible();
    await expect(other.getByText(/^\d+月\d+日（.）\s*終了$/)).toBeVisible();
    await expect(check(other, "卵")).toBeDisabled();

    await summary.getByRole("button", { name: "閉じる" }).click();
    await expect(page).toHaveURL(/\/lists$/);

    // 終了時の購入先名は、後で購入先の名前を変えても変わらない（FR-026）。
    await mergeAsAdmin(env, paths(a.groupId).store(seeded.storeId), {
      name: "新しい店",
    });
    await page.getByRole("button", { name: "履歴 1" }).click();
    await expect(page).toHaveURL(/\?tab=closed$/);
    const now = new Date();
    await expect(
      page.getByRole("heading", {
        name: `${String(now.getFullYear())}年${String(now.getMonth() + 1)}月`,
      }),
    ).toBeVisible();
    const card = page.getByRole("button", { name: new RegExp(LIST_NAME) });
    await expect(card).toContainText("スーパー · 1/2 品");

    // 履歴は閲覧のみで、「…」には削除だけがある（FR-025・026）。
    await card.click();
    await expect(check(page, "牛乳")).toBeDisabled();
    await expect(finishButton(page)).toHaveCount(0);
    const more = await openMore(page);
    await expect(
      more.getByRole("button", { name: "履歴を削除" }),
    ).toBeVisible();
    await expect(
      more.getByRole("button", { name: /買い物を終える|購入先を変更/ }),
    ).toHaveCount(0);
  });
});

test("AC-16 全部そろうと下のボタンから、空のリストは「…」から終えられる", async ({
  page,
}) => {
  const a = await signUp(page);
  const done = await seedList(a.groupId, [
    { name: "牛乳", assigneeUid: a.uid, purchased: true },
  ]);
  await page.goto(`/lists/${done.listId}`);
  await expect(page.getByText("全部そろいました")).toBeVisible();
  await expect(finishButton(page)).toHaveCount(1);
  await finishButton(page).click();
  const confirm = page.getByRole("dialog", { name: "買い物を終えますか" });
  // 相手がいなければ、相手の未送信の文は出さない。
  await expect(confirm).toContainText(
    `『${LIST_NAME}』は履歴に移り、変更できなくなります。`,
  );
  await expect(confirm).not.toContainText("未送信");
  await confirm.getByRole("button", { name: "買い物を終える" }).click();
  await expect(
    page.getByRole("dialog", { name: "おつかれさまでした" }),
  ).toContainText("1 品");
  expect(await done.list()).toMatchObject({ status: "closed" });

  const empty = await seedList(a.groupId, []);
  await page.goto(`/lists/${empty.listId}`);
  await expect(page.getByText("商品なし")).toBeVisible();
  await expect(finishButton(page)).toHaveCount(0);
  await (
    await openMore(page)
  )
    .getByRole("button", { name: "買い物を終える" })
    .click();
  await page
    .getByRole("dialog", { name: "買い物を終えますか" })
    .getByRole("button", { name: "買い物を終える" })
    .click();
  await expect(
    page.getByRole("dialog", { name: "おつかれさまでした" }),
  ).toContainText("0 品");
  expect(await empty.list()).toMatchObject({ status: "closed" });
});

test("AC-17・FR-037 利用中のリストと履歴を確認して削除し、相手の端末は一覧へ戻る", async ({
  page,
  browser,
}) => {
  const a = await signUp(page);
  await inNewDevice(browser, async (other) => {
    const b = await signUp(other);
    await joinAsPartner(env, a.groupId, a.uid, b.uid, b.nickname);
    const active = await seedList(a.groupId, [
      { name: "牛乳", assigneeUid: a.uid },
      { name: "卵", assigneeUid: b.uid },
    ]);

    await page.goto(`/lists/${active.listId}`);
    await other.goto(`/lists/${active.listId}`);
    await expect(check(other, "卵")).toBeVisible();

    await (
      await openMore(page)
    )
      .getByRole("button", { name: "リストを削除" })
      .click();
    const confirm = page.getByRole("dialog", {
      name: `『${LIST_NAME}』を削除しますか`,
    });
    await expect(confirm).toContainText(
      `商品2品も消えます。${b.nickname}の画面からも消えます。元に戻せません。`,
    );
    await confirm.getByRole("button", { name: "リストを削除" }).click();
    await expect(page).toHaveURL(/\/lists$/);
    await expect(page.getByText("リストを削除しました")).toBeVisible();
    expect(await active.list()).toBeUndefined();
    expect(await active.items()).toEqual([]);

    await expect(other).toHaveURL(/\/lists$/);
    await expect(other.getByText("このリストは削除されました")).toBeVisible();
    await other.goto(`/lists/${active.listId}`);
    await expect(other.getByText("リストがありません")).toBeVisible();
  });

  const closed = await seedList(
    a.groupId,
    [{ name: "パン", assigneeUid: a.uid }],
    "closed",
  );
  await page.goto(`/lists/${closed.listId}`);
  await (
    await openMore(page)
  )
    .getByRole("button", { name: "履歴を削除" })
    .click();
  await page
    .getByRole("dialog", { name: `『${LIST_NAME}』を削除しますか` })
    .getByRole("button", { name: "履歴を削除" })
    .click();
  await expect(page).toHaveURL(/\/lists$/);
  expect(await closed.list()).toBeUndefined();
  expect(await closed.items()).toEqual([]);
  await page.getByRole("button", { name: /^履歴/ }).click();
  await expect(page.getByText("履歴なし")).toBeVisible();
});

test("途中で止まった削除は、一覧を開いた端末が消し終える（ADR 0011）", async ({
  page,
}) => {
  const a = await signUp(page);
  const stuck = await seedList(
    a.groupId,
    [{ name: "牛乳", assigneeUid: a.uid }],
    "deleting",
  );
  await page.goto("/lists");
  await expect.poll(() => stuck.list()).toBeUndefined();
  expect(await stuck.items()).toEqual([]);
  await expect(page.getByText(LIST_NAME)).toHaveCount(0);
});

test("P01-07 オフラインでは終了・削除せず、オンラインが要ることを示す", async ({
  page,
  context,
}) => {
  test.setTimeout(90_000);
  const a = await signUp(page);
  const seeded = await seedList(a.groupId, [
    { name: "牛乳", assigneeUid: a.uid, purchased: true },
  ]);
  await page.goto(`/lists/${seeded.listId}`);
  await expect(finishButton(page)).toBeVisible();

  // ブラウザがオフラインと判定している間は、灰色にして試みない。
  await goOffline(context);
  await expect(finishButton(page)).toHaveAttribute("aria-disabled", "true");
  // aria-disabled でも押下を受けて理由を出す（ui.md 第7章 AppButton）。
  await finishButton(page).click({ force: true });
  await expect(page.getByText(OFFLINE)).toBeVisible();
  await expect(
    page.getByRole("dialog", { name: "買い物を終えますか" }),
  ).toHaveCount(0);
  const more = await openMore(page);
  await more
    .getByRole("button", { name: "リストを削除" })
    .click({ force: true });
  await expect(more.getByText(OFFLINE)).toBeVisible();
  await more.getByRole("button", { name: "閉じる" }).click();

  // オンラインと判定していても通じないときは、試みて失敗した後に同じ表示にする。
  await goOnline(context);
  await blockEmulator(context);
  await finishButton(page).click();
  await page
    .getByRole("dialog", { name: "買い物を終えますか" })
    .getByRole("button", { name: "買い物を終える" })
    .click();
  await expect(page.getByText(OFFLINE)).toBeVisible({ timeout: 30_000 });
  await expect(
    page.getByRole("dialog", { name: "おつかれさまでした" }),
  ).toHaveCount(0);
  expect(await seeded.list()).toMatchObject({ status: "active" });

  // 通じるようになれば終えられる。
  await goOnline(context);
  await finishButton(page).click();
  await page
    .getByRole("dialog", { name: "買い物を終えますか" })
    .getByRole("button", { name: "買い物を終える" })
    .click();
  await expect(
    page.getByRole("dialog", { name: "おつかれさまでした" }),
  ).toBeVisible({ timeout: 30_000 });
  expect(await seeded.list()).toMatchObject({ status: "closed" });
});

test("P01-04 オフラインのチェックが相手の終了の後に届くと、反映されていないことを確認するまで示す", async ({
  page,
  context,
}) => {
  const a = await signUp(page);
  const seeded = await seedList(a.groupId, [
    { name: "牛乳", assigneeUid: a.uid },
    { name: "卵", assigneeUid: a.uid },
  ]);
  await page.goto(`/lists/${seeded.listId}`);
  await expect(check(page, "牛乳")).toBeVisible();

  await goOffline(context);
  await check(page, "牛乳").click();
  await expect(check(page, "牛乳")).toHaveAttribute("aria-pressed", "true");
  await seeded.closeAsPartner();
  await goOnline(context);

  await expect(page.getByText("1件 反映されていません")).toBeVisible();
  await expect(page.getByText(/^\d+月\d+日（.）\s*終了$/)).toBeVisible();
  // 表示はサーバーの状態に戻り、終了済みのリストは変わらない。
  await expect(check(page, "牛乳")).toHaveAttribute("aria-pressed", "false");
  expect(await seeded.item("牛乳")).toMatchObject({ purchased: false });
  expect(await seeded.list()).toMatchObject({ status: "closed", revision: 1 });

  await page.getByRole("button", { name: "確認" }).click();
  const sheet = page.getByRole("dialog", { name: "反映されていません" });
  await expect(sheet).toContainText("牛乳");
  await expect(sheet).toContainText(`『${LIST_NAME}』は終了済み`);
  await sheet.getByRole("button", { name: "閉じる" }).click();
  await expect(page.getByText("1件 反映されていません")).toHaveCount(0);
});

test("P01-08 オフラインのチェックが相手の削除の後に届くと、一覧へ戻し、反映されていないことを示す", async ({
  page,
  context,
}) => {
  const a = await signUp(page);
  const seeded = await seedList(a.groupId, [
    { name: "牛乳", assigneeUid: a.uid },
  ]);
  await page.goto(`/lists/${seeded.listId}`);
  await expect(check(page, "牛乳")).toBeVisible();

  await goOffline(context);
  await check(page, "牛乳").click();
  await seeded.deleteAsPartner();
  await goOnline(context);

  await expect(page).toHaveURL(/\/lists$/);
  await expect(page.getByText("1件 反映されていません")).toBeVisible();
  expect(await seeded.list()).toBeUndefined();
  expect(await seeded.items()).toEqual([]);

  await page.getByRole("button", { name: "確認" }).click();
  const sheet = page.getByRole("dialog", { name: "反映されていません" });
  await expect(sheet).toContainText("牛乳");
  await expect(sheet).toContainText(`『${LIST_NAME}』は削除済み`);
});
