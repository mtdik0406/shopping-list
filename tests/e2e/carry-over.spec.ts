import type { RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { Timestamp } from "firebase/firestore";
import {
  createEnv,
  listAsAdmin,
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

/** 端末の時刻での明日を「11月24日（火）」の形で返す（ui.md 第4章）。 */
function tomorrowName() {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  const weekday = "日月火水木金土".charAt(date.getDay());
  return `${String(date.getMonth() + 1)}月${String(date.getDate())}日（${weekday}）`;
}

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

interface SeedItem {
  name: string;
  assigneeUid: string;
  quantity?: number;
  purchased?: boolean;
}

/** 入力欄からの追加を通さずに、Rules を外してリストと商品を置く。 */
async function seedList(
  groupId: string,
  items: SeedItem[],
  status: "active" | "closed" = "active",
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
          quantity: item.quantity ?? 1,
          assigneeUid: item.assigneeUid,
        },
        `${item.assigneeUid}:seed`,
        now,
      ),
      purchased: item.purchased ?? false,
    });
  /** 元のリストと商品。引き継いだ後に変わっていないことを確かめる。 */
  const snapshot = async () => ({
    list: await readAsAdmin(env, p.list(listId)),
    items: await listAsAdmin(env, `${p.list(listId)}/items`),
  });
  return { listId, storeId, snapshot };
}

/** 新しいリストを開いた URL から、そのリストと商品を読む。 */
async function createdList(page: Page, groupId: string, sourceId: string) {
  await expect(page).toHaveURL(/\/lists\/[A-Za-z0-9]{20}$/);
  const listId = new URL(page.url()).pathname.split("/").at(-1) ?? "";
  expect(listId).not.toBe(sourceId);
  const p = paths(groupId);
  return {
    list: await readAsAdmin(env, p.list(listId)),
    items: await listAsAdmin(env, `${p.list(listId)}/items`),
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

async function openMore(page: Page) {
  await page.getByRole("button", { name: "その他" }).click();
  return page.getByRole("dialog", { name: "その他" });
}

const row = (page: Page, name: string) =>
  page.getByRole("button", { name: new RegExp(`^${name}`) });

const createButton = (page: Page) =>
  page.getByRole("button", { name: /品で新しいリストを作成$/ });

test("AC-18 履歴から選んだ未購入だけを、同じ購入先の新しいリストへ写し、元のリストは変えない", async ({
  page,
  browser,
}) => {
  const a = await signUp(page);
  await inNewDevice(browser, async (other) => {
    const b = await signUp(other);
    await joinAsPartner(env, a.groupId, a.uid, b.uid, b.nickname);
  });
  const seeded = await seedList(
    a.groupId,
    [
      { name: "牛乳", assigneeUid: a.uid, quantity: 2 },
      { name: "豆腐", assigneeUid: a.uid },
      { name: "卵", assigneeUid: a.uid, purchased: true },
    ],
    "closed",
  );
  const before = await seeded.snapshot();

  await page.goto(`/lists/${seeded.listId}`);
  const more = await openMore(page);
  await expect(more.locator("button.action")).toHaveText([
    "未購入を新しいリストへ",
    "履歴を削除",
  ]);
  await more.getByRole("button", { name: "未購入を新しいリストへ" }).click();
  await expect(page).toHaveURL(
    new RegExp(`/lists/${seeded.listId}/carry-over$`),
  );

  // 購入済みは候補にせず、初期は全選択。購入先は変えられない（ui.md S-18）。
  await expect(page.getByText(`${LIST_NAME} から`)).toBeVisible();
  await expect(page.getByText("未購入 2/2")).toBeVisible();
  await expect(row(page, "牛乳")).toHaveAttribute("aria-pressed", "true");
  await expect(row(page, "豆腐")).toHaveAttribute("aria-pressed", "true");
  await expect(row(page, "卵")).toHaveCount(0);
  await expect(page.getByLabel("購入先 スーパー（変更不可）")).toBeVisible();
  await expect(page.getByText(tomorrowName())).toBeVisible();

  // 1品も選ばなければ作らない。
  await row(page, "牛乳").click();
  await row(page, "豆腐").click();
  await expect(page.getByText("未購入 0/2")).toBeVisible();
  await createButton(page).click({ force: true });
  await expect(page.getByText("1品以上選んでください")).toBeVisible();

  await row(page, "牛乳").click();
  await createButton(page).click();

  const created = await createdList(page, a.groupId, seeded.listId);
  expect(created.list).toMatchObject({
    name: tomorrowName(),
    storeId: seeded.storeId,
    status: "active",
  });
  expect(created.items).toEqual([
    expect.objectContaining({
      name: "牛乳",
      quantity: 2,
      assigneeUid: a.uid,
      purchased: false,
    }),
  ]);
  expect(await seeded.snapshot()).toEqual(before);
  await expect(
    page.getByRole("button", { name: /^牛乳、2つ、未購入/ }),
  ).toBeVisible();
});

test("AC-18 終えた直後に残りを次のリストへ写し、以前のメンバーの担当は自分にする", async ({
  page,
}) => {
  const a = await signUp(page);
  const seeded = await seedList(a.groupId, [
    { name: "牛乳", assigneeUid: a.uid, purchased: true },
    { name: "納豆", assigneeUid: "former-member", quantity: 3 },
  ]);
  await page.goto(`/lists/${seeded.listId}`);
  await page
    .getByRole("button", { name: "買い物を終える", exact: true })
    .click();
  await page
    .getByRole("dialog", { name: "買い物を終えますか" })
    .getByRole("button", { name: "買い物を終える" })
    .click();
  await page
    .getByRole("dialog", { name: "おつかれさまでした" })
    .getByRole("button", { name: "残り1品を次のリストへ" })
    .click();
  await expect(page).toHaveURL(
    new RegExp(`/lists/${seeded.listId}/carry-over$`),
  );
  const before = await seeded.snapshot();
  expect(before.list).toMatchObject({ status: "closed" });

  await expect(row(page, "納豆")).toContainText("以前のメンバー");
  await page.getByRole("button", { name: "変更" }).click();
  await page.getByLabel("名前").fill("週末");
  await createButton(page).click();

  const created = await createdList(page, a.groupId, seeded.listId);
  expect(created.list).toMatchObject({ name: "週末", storeId: seeded.storeId });
  expect(created.items).toEqual([
    expect.objectContaining({
      name: "納豆",
      quantity: 3,
      assigneeUid: a.uid,
      purchased: false,
    }),
  ]);
  expect(await seeded.snapshot()).toEqual(before);
});

test("AC-18 利用中のリストからも引き継げ、元のリストは利用中のまま変えない", async ({
  page,
}) => {
  const a = await signUp(page);
  const seeded = await seedList(a.groupId, [
    { name: "牛乳", assigneeUid: a.uid, quantity: 2 },
    { name: "豆腐", assigneeUid: a.uid },
    { name: "卵", assigneeUid: a.uid, purchased: true },
  ]);
  const before = await seeded.snapshot();
  expect(before.list).toMatchObject({ status: "active" });

  await page.goto(`/lists/${seeded.listId}`);
  await (
    await openMore(page)
  )
    .getByRole("button", { name: "未購入を新しいリストへ" })
    .click();
  await expect(page.getByText("未購入 2/2")).toBeVisible();
  await createButton(page).click();

  const created = await createdList(page, a.groupId, seeded.listId);
  expect(created.list).toMatchObject({ storeId: seeded.storeId });
  expect(
    created.items.map(({ name, quantity, assigneeUid, purchased }) => ({
      name,
      quantity,
      assigneeUid,
      purchased,
    })),
  ).toEqual(
    expect.arrayContaining([
      { name: "牛乳", quantity: 2, assigneeUid: a.uid, purchased: false },
      { name: "豆腐", quantity: 1, assigneeUid: a.uid, purchased: false },
    ]),
  );
  expect(created.items).toHaveLength(2);
  expect(await seeded.snapshot()).toEqual(before);
});

test("未購入がなければ引き継ぎの画面を開かない。オフラインでは作成しない", async ({
  page,
  context,
}) => {
  const a = await signUp(page);
  const done = await seedList(a.groupId, [
    { name: "牛乳", assigneeUid: a.uid, purchased: true },
  ]);
  await page.goto(`/lists/${done.listId}`);
  await (
    await openMore(page)
  )
    .getByRole("button", { name: "未購入を新しいリストへ" })
    .click();
  await expect(page.getByText("未購入の商品がありません")).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/lists/${done.listId}$`));

  const seeded = await seedList(a.groupId, [
    { name: "牛乳", assigneeUid: a.uid },
  ]);
  await page.goto(`/lists/${seeded.listId}/carry-over`);
  await expect(row(page, "牛乳")).toBeVisible();
  await context.setOffline(true);
  await createButton(page).click({ force: true });
  await expect(page.getByText("オフラインのため使えません")).toBeVisible();
  await expect(page).toHaveURL(/\/carry-over$/);
  await context.setOffline(false);
  expect((await listAsAdmin(env, `groups/${a.groupId}/lists`)).length).toBe(2);
});

// AC-N04：ブラウザの文字サイズを200%にした状態は、ルートの文字の大きさを200%にして再現する（rem が追従する）。
test("画面幅 320px・文字200%で、引き継ぎの画面に横スクロールがない", async ({
  page,
}) => {
  const a = await signUp(page);
  const seeded = await seedList(a.groupId, [
    { name: "あ".repeat(30), assigneeUid: a.uid, quantity: 9 },
  ]);
  await page.goto(`/lists/${seeded.listId}/carry-over`);
  await page.setViewportSize({ width: 320, height: 700 });
  await page.addStyleTag({ content: "html { font-size: 200%; }" });
  await expect(createButton(page)).toBeVisible();
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth,
    ),
  ).toBe(false);
});
