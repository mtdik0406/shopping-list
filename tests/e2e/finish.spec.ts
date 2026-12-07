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
  await createGroup(page, account);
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

/** 入力欄からの追加を通さずに、Rules を外してリストと商品を置く。 */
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
    ops: () => listAsAdmin(env, p.ops(listId)),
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

const input = (page: Page) => page.getByRole("textbox", { name: "商品を追加" });

async function addByInput(page: Page, name: string) {
  await input(page).fill(name);
  await input(page).press("Enter");
  await expect(page.getByText(`${name} を追加`)).toBeVisible();
}

const editRow = (page: Page, name: string) =>
  page.getByRole("button", { name: new RegExp(`^${name}( |$)`) });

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
    // 削除中にした後は待たずに一覧へ戻り、消し終えるのはその後（ADR 0011）。
    await expect.poll(() => active.list()).toBeUndefined();
    await expect.poll(() => active.items()).toEqual([]);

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
  // 履歴から開いたリストは、戻ると履歴のタブに戻る。
  await page.goto("/lists?tab=closed");
  await page.getByRole("button", { name: new RegExp(LIST_NAME) }).click();
  await page.getByRole("button", { name: "リスト一覧へ戻る" }).click();
  await expect(page).toHaveURL(/\/lists\?tab=closed$/);
  await page.getByRole("button", { name: new RegExp(LIST_NAME) }).click();
  await (
    await openMore(page)
  )
    .getByRole("button", { name: "履歴を削除" })
    .click();
  await page
    .getByRole("dialog", { name: `『${LIST_NAME}』を削除しますか` })
    .getByRole("button", { name: "履歴を削除" })
    .click();
  await expect(page).toHaveURL(/\/lists\?tab=closed$/);
  await expect(page.getByText("履歴なし")).toBeVisible();
  await expect.poll(() => closed.list()).toBeUndefined();
  await expect.poll(() => closed.items()).toEqual([]);
});

test("削除中にした後に通じなくなっても、待たずに一覧へ戻り、相手の削除として知らせない", async ({
  page,
  context,
}) => {
  const a = await signUp(page);
  const seeded = await seedList(a.groupId, [
    { name: "牛乳", assigneeUid: a.uid },
  ]);
  await page.goto(`/lists/${seeded.listId}`);
  await expect(check(page, "牛乳")).toBeVisible();

  // 削除中にするトランザクションは通し、商品を消すまとめた書き込み（Write の stream）だけを止める。
  await context.route("**/Write/channel**", (route) =>
    route.abort("internetdisconnected"),
  );
  await (
    await openMore(page)
  )
    .getByRole("button", { name: "リストを削除" })
    .click();
  await page
    .getByRole("dialog", { name: `『${LIST_NAME}』を削除しますか` })
    .getByRole("button", { name: "リストを削除" })
    .click();
  await expect(page).toHaveURL(/\/lists$/);
  await expect(page.getByText("リストを削除しました")).toBeVisible();
  await expect(page.getByText("このリストは削除されました")).toHaveCount(0);
  expect(await seeded.list()).toMatchObject({ status: "deleting" });

  await context.unrouteAll({ behavior: "ignoreErrors" });
  await page.reload();
  await expect.poll(() => seeded.list()).toBeUndefined();
  expect(await seeded.items()).toEqual([]);
});

test("終了を待つ間に画面を離れたら、終えた直後の表示を出さない", async ({
  page,
  context,
}) => {
  const a = await signUp(page);
  const seeded = await seedList(a.groupId, [
    { name: "牛乳", assigneeUid: a.uid, purchased: true },
  ]);
  await page.goto(`/lists/${seeded.listId}`);
  await expect(finishButton(page)).toBeVisible();

  // トランザクションのコミットを止めておき、一覧へ戻った後に通す。
  let release: (() => void) | undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await context.route("**/documents:commit**", async (route) => {
    await held;
    await route.continue();
  });
  await finishButton(page).click();
  await page
    .getByRole("dialog", { name: "買い物を終えますか" })
    .getByRole("button", { name: "買い物を終える" })
    .click();
  await page.getByRole("button", { name: "リスト一覧へ戻る" }).click();
  await expect(page).toHaveURL(/\/lists$/);
  release?.();
  await expect.poll(async () => (await seeded.list())?.status).toBe("closed");
  await page.waitForTimeout(500);
  await expect(
    page.getByRole("dialog", { name: "おつかれさまでした" }),
  ).toHaveCount(0);
  await expect(page).toHaveURL(/\/lists$/);
});

test("送信待ちのチェックを送り終えてから終える", async ({ page, context }) => {
  const a = await signUp(page);
  const seeded = await seedList(a.groupId, [
    { name: "牛乳", assigneeUid: a.uid, purchased: true },
    { name: "卵", assigneeUid: a.uid },
  ]);
  await page.goto(`/lists/${seeded.listId}`);
  await expect(check(page, "卵")).toBeVisible();

  // ブラウザはオンラインと判定したまま、チェックを送信待ちにする。
  await blockEmulator(context);
  await check(page, "卵").click();
  await finishButton(page).click();
  await page
    .getByRole("dialog", { name: "買い物を終えますか" })
    .getByRole("button", { name: "買い物を終える" })
    .click();
  await context.unrouteAll({ behavior: "ignoreErrors" });

  await expect(
    page.getByRole("dialog", { name: "おつかれさまでした" }),
  ).toContainText("2 品", { timeout: 30_000 });
  expect(await seeded.item("卵")).toMatchObject({ purchased: true });
  expect(await seeded.list()).toMatchObject({ status: "closed" });
  await expect(page.getByText(/件 反映されていません/)).toHaveCount(0);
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

test("全部そろったときの「買い物を終える」は、スクロールしても入力欄の上に出る（ui.md S-12）", async ({
  page,
}) => {
  const a = await signUp(page);
  const seeded = await seedList(
    a.groupId,
    Array.from({ length: 20 }, (_, i) => ({
      name: `商品${String(i + 1)}`,
      assigneeUid: a.uid,
      purchased: true,
    })),
  );
  await page.goto(`/lists/${seeded.listId}`);
  await expect(page.getByText("全部そろいました")).toBeVisible();

  for (const top of [0, 10_000]) {
    await page.evaluate((y) => {
      window.scrollTo(0, y);
    }, top);
    await expect(finishButton(page)).toBeInViewport();
    await expect(input(page)).toBeInViewport();
    const button = await finishButton(page).boundingBox();
    const bar = await input(page).boundingBox();
    if (!button || !bar) throw new Error("ボタンか入力欄が表示されていない");
    expect(button.y + button.height).toBeLessThanOrEqual(bar.y);
  }
  // 入力欄などに隠れていなければ押せる。
  await finishButton(page).click();
  await expect(
    page.getByRole("dialog", { name: "買い物を終えますか" }),
  ).toBeVisible();
});

test("相手が終えたら、入力欄・編集シート・取り消しを出さない（ui.md 6.1）", async ({
  page,
}) => {
  const a = await signUp(page);
  const seeded = await seedList(a.groupId, [
    { name: "牛乳", assigneeUid: a.uid },
  ]);
  await page.goto(`/lists/${seeded.listId}`);
  await addByInput(page, "納豆");
  await editRow(page, "牛乳").click();
  const sheet = page.getByRole("dialog", { name: "商品を編集" });
  await expect(sheet.getByRole("button", { name: "取り消す" })).toBeVisible();

  await seeded.closeAsPartner();
  await expect(page.getByText("このリストは終了しました")).toBeVisible();
  await expect(sheet).toHaveCount(0);
  await expect(input(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "取り消す" })).toHaveCount(0);
  await expect(check(page, "牛乳")).toBeDisabled();
  // 閲覧のみの行を押すと、編集ではなく、定番への登録だけを出すシートを開く（ui.md S-14）。
  await page.getByRole("button", { name: "牛乳", exact: true }).click();
  const readonly = page.getByRole("dialog", { name: "牛乳" });
  await expect(
    readonly.getByRole("button", { name: "定番に登録" }),
  ).toBeVisible();
  await expect(readonly.getByRole("textbox")).toHaveCount(0);
  await expect(sheet).toHaveCount(0);
  expect(await seeded.item("納豆")).toMatchObject({ quantity: 1 });
});

test("入力欄から追加した商品のあるリストを削除すると、相手の編集シートを閉じて一覧へ戻し、操作 ID も消す", async ({
  page,
  browser,
}) => {
  const a = await signUp(page);
  await inNewDevice(browser, async (other) => {
    const b = await signUp(other);
    await joinAsPartner(env, a.groupId, a.uid, b.uid, b.nickname);
    const seeded = await seedList(a.groupId, []);
    await page.goto(`/lists/${seeded.listId}`);
    await addByInput(page, "納豆");
    expect(await seeded.ops()).toHaveLength(1);

    await other.goto(`/lists/${seeded.listId}`);
    await other.getByRole("button", { name: /^すべて/ }).click();
    await editRow(other, "納豆").click();
    const sheet = other.getByRole("dialog", { name: "商品を編集" });
    await expect(sheet).toBeVisible();

    await (
      await openMore(page)
    )
      .getByRole("button", { name: "リストを削除" })
      .click();
    await page
      .getByRole("dialog", { name: `『${LIST_NAME}』を削除しますか` })
      .getByRole("button", { name: "リストを削除" })
      .click();
    await expect(page).toHaveURL(/\/lists$/);

    await expect(other).toHaveURL(/\/lists$/);
    await expect(other.getByText("このリストは削除されました")).toBeVisible();
    await expect(sheet).toHaveCount(0);
    await expect.poll(() => seeded.list()).toBeUndefined();
    await expect.poll(() => seeded.items()).toEqual([]);
    await expect.poll(() => seeded.ops()).toEqual([]);
  });
});

test("追加の直後に終えると、取り消しのトーストを閉じる", async ({ page }) => {
  const a = await signUp(page);
  const seeded = await seedList(a.groupId, [
    { name: "牛乳", assigneeUid: a.uid, purchased: true },
  ]);
  await page.goto(`/lists/${seeded.listId}`);
  await addByInput(page, "納豆");
  await finishButton(page).click();
  await page
    .getByRole("dialog", { name: "買い物を終えますか" })
    .getByRole("button", { name: "買い物を終える" })
    .click();
  await expect(
    page.getByRole("dialog", { name: "おつかれさまでした" }),
  ).toBeVisible();
  await expect(page.getByText("納豆 を追加")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "取り消す" })).toHaveCount(0);
});
