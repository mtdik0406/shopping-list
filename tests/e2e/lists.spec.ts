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
import { signUp } from "./support/groups";
import {
  enlargeText,
  expectNoHorizontalScroll,
  expectNothingCutOff,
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

/** AC-11 の前提：G にスーパーとドラッグストアが登録されている。 */
async function signInWithStores(page: Page) {
  const { groupId } = await signUp(env, page);
  const p = paths(groupId);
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
  await signInWithStores(page);
  await expect(page.getByText("利用中のリストなし")).toBeVisible();

  const first = await createList(page, "スーパー");
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toHaveText(DATE_NAME);
  const dateName = await heading.textContent();
  await page.getByRole("button", { name: "リスト一覧へ戻る" }).click();

  const second = await createList(page, "ドラッグストア", " 週末の薬 ");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("週末の薬");
  await page.getByRole("button", { name: "リスト一覧へ戻る" }).click();

  // 新しく作った順に並ぶ。
  await expect(cards(page)).toHaveCount(2);
  await expect(cards(page).nth(0)).toContainText("週末の薬");
  await expect(cards(page).nth(0)).toContainText("ドラッグストア · 0/0 品");
  await expect(cards(page).nth(1)).toContainText(dateName ?? "");
  await expect(cards(page).nth(1)).toContainText("スーパー · 0/0 品");

  await cards(page).nth(1).getByRole("button").click();
  await expect(page).toHaveURL(new RegExp(`/lists/${first}$`));
  await page.getByRole("button", { name: "リスト一覧へ戻る" }).click();
  await cards(page).nth(0).getByRole("button").click();
  await expect(page).toHaveURL(new RegExp(`/lists/${second}$`));
});

test("AC-11 利用中のリストの購入先を変えても、商品は変わらない（FR-017）", async ({
  page,
}) => {
  const { p } = await signInWithStores(page);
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

  await (
    await openMore(page)
  )
    .getByRole("button", { name: "購入先を変更" })
    .click();
  const sheet = page.getByRole("dialog", { name: "購入先を変更" });
  await expect(sheet.getByRole("button", { name: "スーパー" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await sheet.getByRole("button", { name: "ドラッグストア" }).click();
  await sheet.getByRole("button", { name: "変更する" }).click();

  await expect(page.getByText("購入先を変更しました")).toBeVisible();
  await expect(page.getByRole("main")).toContainText("ドラッグストア");
  expect(await readAsAdmin(env, itemPath)).toEqual(item);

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

for (const width of [320, 375, 390, 414]) {
  test(`画面幅 ${String(width)}px・文字200%で、一覧と作成のシートに横スクロールがなく、一覧の文言と押せる領域が欠けない`, async ({
    page,
  }) => {
    await signInWithStores(page);
    await createList(page, "ドラッグストア", "あ".repeat(50));
    await page.getByRole("button", { name: "リスト一覧へ戻る" }).click();

    await enlargeText(page, width);
    await expect(cards(page)).toHaveCount(1);
    await expectNoHorizontalScroll(page);
    await expectNothingCutOff(page);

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
    await expectNoHorizontalScroll(page);
  });
}
