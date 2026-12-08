import type { RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { expect, type Page, test } from "@playwright/test";
import { createEnv, listAsAdmin, readAsAdmin } from "../support/env";
import { paths } from "../support/firestore/paths";
import { signUp } from "./support/groups";
import { LIST_NAME, seedList, type SeedItem } from "./support/lists";
import {
  enlargeText,
  expectNoHorizontalScroll,
  openMore,
} from "./support/screens";

let env: RulesTestEnvironment;

test.beforeAll(async () => {
  env = await createEnv();
});

test.afterAll(async () => {
  await env.cleanup();
});

/** リスト名の初期値の購入予定日（ui.md 第4章）。 */
const DATE_NAME = /^\d{1,2}月\d{1,2}日（[日月火水木金土]）$/;

async function seed(
  groupId: string,
  items: SeedItem[],
  status: "active" | "closed" = "active",
) {
  const seeded = await seedList(env, groupId, items, { status });
  /** 元のリストと商品。引き継いだ後に変わっていないことを確かめる。 */
  const snapshot = async () => ({
    list: await seeded.list(),
    items: await seeded.items(),
  });
  return { ...seeded, snapshot };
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

const row = (page: Page, name: string) =>
  page.getByRole("button", { name: new RegExp(`^${name}`) });

const createButton = (page: Page) =>
  page.getByRole("button", { name: /品で新しいリストを作成$/ });

test("AC-18 履歴から選んだ未購入だけを、同じ購入先の新しいリストへ写し、元のリストは変えない", async ({
  page,
}) => {
  const a = await signUp(env, page);
  const seeded = await seed(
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
  await (
    await openMore(page)
  )
    .getByRole("button", { name: "未購入を新しいリストへ" })
    .click();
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
  const dateName = await page
    .getByRole("main")
    .getByText(DATE_NAME)
    .textContent();

  // 1品も選ばなければ作らない。
  await row(page, "牛乳").click();
  await row(page, "豆腐").click();
  await expect(page.getByText("未購入 0/2")).toBeVisible();
  await createButton(page).click({ force: true });
  await expect(page.getByText("1品以上選んでください")).toBeVisible();

  await row(page, "牛乳").click();
  await createButton(page).click();

  const created = await createdList(page, a.groupId, seeded.listId);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    dateName ?? "",
  );
  expect(created.list).toMatchObject({
    name: dateName,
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
  const a = await signUp(env, page);
  const seeded = await seed(a.groupId, [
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
  const a = await signUp(env, page);
  const seeded = await seed(a.groupId, [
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
  const a = await signUp(env, page);
  const done = await seed(a.groupId, [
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

  const seeded = await seed(a.groupId, [{ name: "牛乳", assigneeUid: a.uid }]);
  await page.goto(`/lists/${seeded.listId}/carry-over`);
  await expect(row(page, "牛乳")).toBeVisible();
  await context.setOffline(true);
  await createButton(page).click({ force: true });
  await expect(page.getByText("オフラインのため使えません")).toBeVisible();
  await expect(page).toHaveURL(/\/carry-over$/);
  await context.setOffline(false);
  expect((await listAsAdmin(env, `groups/${a.groupId}/lists`)).length).toBe(2);
});

test("画面幅 320px・文字200%で、引き継ぎの画面に横スクロールがない", async ({
  page,
}) => {
  const a = await signUp(env, page);
  const seeded = await seed(a.groupId, [
    { name: "あ".repeat(30), assigneeUid: a.uid, quantity: 9 },
  ]);
  await page.goto(`/lists/${seeded.listId}/carry-over`);
  await enlargeText(page, 320);
  await expect(createButton(page)).toBeVisible();
  await expectNoHorizontalScroll(page);
});
