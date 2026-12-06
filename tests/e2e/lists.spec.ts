import type { RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { expect, type Page, test } from "@playwright/test";
import {
  createEnv,
  mergeAsAdmin,
  readAsAdmin,
  setAsAdmin,
} from "../support/env";
import {
  itemDoc,
  storeDoc,
  storeNameDoc,
} from "../support/firestore/documents";
import { sha256Hex } from "../support/firestore/hash";
import { paths, randomAutoId } from "../support/firestore/paths";
import { findGroupByAdminNickname } from "./support/groups";
import { signInAsMember } from "./support/session";

let env: RulesTestEnvironment;

test.beforeAll(async () => {
  env = await createEnv();
});

test.afterAll(async () => {
  await env.cleanup();
});

/** 端末の時刻での明日を「11月24日（火）」の形で返す（ui.md 第4章）。 */
function tomorrowName() {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  const weekday = "日月火水木金土".charAt(date.getDay());
  return `${String(date.getMonth() + 1)}月${String(date.getDate())}日（${weekday}）`;
}

/** AC-11 の前提：G にスーパーとドラッグストアが登録されている。 */
async function signInWithStores(page: Page) {
  const account = await signInAsMember(page);
  const { group } = await findGroupByAdminNickname(env, account.displayName);
  const p = paths(group.id as string);
  const stores = { super: randomAutoId(), drug: randomAutoId() };
  for (const [id, name, iconKey] of [
    [stores.super, "スーパー", "cart"],
    [stores.drug, "ドラッグストア", "pill"],
  ] as const) {
    await setAsAdmin(env, p.store(id), storeDoc(name, iconKey));
    await setAsAdmin(env, p.storeName(await sha256Hex(name)), storeNameDoc(id));
  }
  return { p, stores };
}

function createButton(page: Page) {
  return page.getByRole("button", { name: "リスト", exact: true });
}

async function createList(page: Page, store: string, name?: string) {
  await createButton(page).click();
  const sheet = page.getByRole("dialog", { name: "リストを作成" });
  await sheet.getByRole("button", { name: store }).click();
  if (name !== undefined) {
    await sheet.getByRole("button", { name: "変更" }).click();
    await sheet.getByLabel("名前").fill(name);
  }
  await sheet.getByRole("button", { name: "リストを作成" }).click();
  await expect(page).toHaveURL(/\/lists\/[A-Za-z0-9]{20}$/);
  return new URL(page.url()).pathname.split("/").at(-1) ?? "";
}

function cards(page: Page) {
  return page.getByRole("main").getByRole("listitem");
}

test("AC-11 購入先ごとにリストを作成し、利用中のリストを切り替えられる", async ({
  page,
}) => {
  const { p, stores } = await signInWithStores(page);
  await expect(page.getByText("利用中のリストなし")).toBeVisible();

  const first = await createList(page, "スーパー");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    tomorrowName(),
  );
  await page.getByRole("button", { name: "リスト一覧へ戻る" }).click();

  const second = await createList(page, "ドラッグストア", " 週末の薬 ");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("週末の薬");
  await page.getByRole("button", { name: "リスト一覧へ戻る" }).click();

  // 新しく作った順に並ぶ。
  await expect(cards(page)).toHaveCount(2);
  await expect(cards(page).nth(0)).toContainText("週末の薬");
  await expect(cards(page).nth(0)).toContainText("ドラッグストア · 0/0 品");
  await expect(cards(page).nth(1)).toContainText(tomorrowName());
  await expect(cards(page).nth(1)).toContainText("スーパー · 0/0 品");

  await cards(page).nth(1).getByRole("button").click();
  await expect(page).toHaveURL(new RegExp(`/lists/${first}$`));
  await page.getByRole("button", { name: "リスト一覧へ戻る" }).click();
  await cards(page).nth(0).getByRole("button").click();
  await expect(page).toHaveURL(new RegExp(`/lists/${second}$`));

  expect(await readAsAdmin(env, p.list(first))).toMatchObject({
    name: tomorrowName(),
    storeId: stores.super,
    status: "active",
    revision: 0,
  });
  expect(await readAsAdmin(env, p.list(second))).toMatchObject({
    name: "週末の薬",
    storeId: stores.drug,
    status: "active",
    revision: 0,
  });
  // リストを作るたびに購入先の版を進める（ADR 0013）。
  for (const id of [stores.super, stores.drug])
    expect(await readAsAdmin(env, p.store(id))).toMatchObject({ revision: 1 });
});

test("AC-11 リスト名は50文字まで。空に戻すと購入予定日にする", async ({
  page,
}) => {
  await signInWithStores(page);
  await createButton(page).click();
  const sheet = page.getByRole("dialog", { name: "リストを作成" });
  await sheet.getByRole("button", { name: "変更" }).click();
  await sheet.getByLabel("名前").fill("あ".repeat(51));
  await expect(sheet.getByText("名前は50文字以内")).toBeVisible();
  await expect(
    sheet.getByRole("button", { name: "リストを作成" }),
  ).toHaveAttribute("aria-disabled", "true");

  await sheet.getByLabel("名前").fill("　");
  await sheet.getByRole("button", { name: "リストを作成" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    tomorrowName(),
  );
});

test("AC-11 利用中のリストの購入先を変えても、商品は変わらない（FR-017）", async ({
  page,
}) => {
  const { p, stores } = await signInWithStores(page);
  const listId = await createList(page, "スーパー");
  const itemPath = p.item(listId, await sha256Hex("牛乳"));
  await setAsAdmin(env, itemPath, {
    ...itemDoc(
      { name: "牛乳", nameKey: "牛乳", quantity: 2, assigneeUid: "partner" },
      "partner:op1",
    ),
    purchased: true,
  });
  const item = await readAsAdmin(env, itemPath);

  await page.getByRole("button", { name: "その他" }).click();
  await page.getByRole("button", { name: "購入先を変更" }).click();
  const sheet = page.getByRole("dialog", { name: "購入先を変更" });
  await expect(sheet.getByRole("button", { name: "スーパー" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await sheet.getByRole("button", { name: "ドラッグストア" }).click();
  await sheet.getByRole("button", { name: "変更する" }).click();

  await expect(page.getByText("購入先を変更しました")).toBeVisible();
  await expect(page.getByRole("main")).toContainText("ドラッグストア");
  expect(await readAsAdmin(env, p.list(listId))).toMatchObject({
    storeId: stores.drug,
    status: "active",
    revision: 1,
  });
  expect(await readAsAdmin(env, itemPath)).toEqual(item);
  // 作成で元の購入先、変更で変更先の版を1つずつ進める（ADR 0013）。
  for (const id of [stores.super, stores.drug])
    expect(await readAsAdmin(env, p.store(id))).toMatchObject({ revision: 1 });

  await page.getByRole("button", { name: "リスト一覧へ戻る" }).click();
  await expect(cards(page)).toContainText("ドラッグストア · 1/1 品");
});

test("一覧を開いている間に除外されると、S-35 を出す（ADR 0010）", async ({
  page,
}) => {
  const { p } = await signInWithStores(page);
  await expect(page.getByText("利用中のリストなし")).toBeVisible();

  // 除外された後と同じく、所属の印は残り、グループのメンバーにはいない。
  await mergeAsAdmin(env, p.group, { memberUids: ["formerMemberUid"] });
  await expect(page).toHaveURL(/\/removed$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "グループから外れました",
  );
});

// AC-N04：ブラウザの文字サイズを200%にした状態は、ルートの文字の大きさを200%にして再現する（rem が追従する）。
for (const width of [320, 375, 390, 414]) {
  test(`画面幅 ${String(width)}px・文字200%で、一覧と作成のシートに横スクロールがない`, async ({
    page,
  }) => {
    await signInWithStores(page);
    await createList(page, "ドラッグストア", "あ".repeat(50));
    await page.getByRole("button", { name: "リスト一覧へ戻る" }).click();

    await page.setViewportSize({ width, height: 700 });
    await page.addStyleTag({ content: "html { font-size: 200%; }" });
    const overflows = () =>
      page.evaluate(() =>
        [
          document.documentElement,
          ...document.querySelectorAll("dialog[open]"),
        ].some((el) => el.scrollWidth > el.clientWidth),
      );

    await expect(cards(page)).toHaveCount(1);
    expect(await overflows()).toBe(false);

    await createButton(page).click();
    const sheet = page.getByRole("dialog", { name: "リストを作成" });
    await sheet.getByRole("button", { name: "ほかの日" }).click();
    const day = sheet
      .getByRole("group", { name: "日付を選ぶ" })
      .getByRole("button")
      .last();
    const box = await day.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
    expect(await overflows()).toBe(false);
  });
}
