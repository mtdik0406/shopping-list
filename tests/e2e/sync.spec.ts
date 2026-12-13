import type { RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { expect, type Page, test } from "@playwright/test";
import { Timestamp } from "firebase/firestore";
import { createEnv, mergeAsAdmin } from "../support/env";
import { signUp } from "./support/groups";
import { LIST_NAME, seedList, type SeedItem } from "./support/lists";
import { blockEmulator, goOffline, goOnline } from "./support/network";
import { check } from "./support/screens";

let env: RulesTestEnvironment;

test.beforeAll(async () => {
  env = await createEnv();
});

test.afterAll(async () => {
  await env.cleanup();
});

const OFFLINE = "オフラインのため使えません";

const input = (page: Page) => page.getByRole("textbox", { name: "商品を追加" });

/** 商品の本文（押すと編集）。 */
const itemBody = (page: Page, name: string) =>
  page.getByRole("button", { name: new RegExp(`^${name}( |$)`) });

async function seed(groupId: string, items: SeedItem[]) {
  const seeded = await seedList(env, groupId, items);
  return {
    ...seeded,
    closeAsPartner: () =>
      mergeAsAdmin(env, seeded.listPath, {
        status: "closed",
        storeNameAtClose: "スーパー",
        closedAt: Timestamp.now(),
        revision: 1,
        updatedAt: Timestamp.now(),
      }),
  };
}

test("AC-20・21 保存済みのリストは再読み込みしてもオフラインで開いてチェックでき、通じると送る", async ({
  page,
  context,
}) => {
  test.setTimeout(90_000);
  const a = await signUp(env, page);
  const seeded = await seed(a.groupId, [
    { name: "牛乳", assigneeUid: a.uid },
    { name: "卵", assigneeUid: a.uid },
  ]);
  await page.goto(`/lists/${seeded.listId}`);
  await expect(check(page, "牛乳")).toBeVisible();

  // 読み込み直すときだけページを取得させ、Firestore には通じない状態にする。
  await blockEmulator(context);
  await page.reload();
  await expect(check(page, "牛乳")).toBeVisible({ timeout: 30_000 });
  await context.setOffline(true);
  await check(page, "牛乳").click();
  await expect(check(page, "牛乳")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("オフライン（未送信 1）")).toBeVisible();
  await expect(itemBody(page, "牛乳")).toContainText("未送信");

  // もう一度押して元に戻すと、未送信を解除する（ui.md 6.1）。
  await check(page, "卵").click();
  await expect(page.getByText("オフライン（未送信 2）")).toBeVisible();
  await check(page, "卵").click();
  // 端末に書き込みを保存し終えると、表示が変わる。
  await expect(check(page, "卵")).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByText("オフライン（未送信 1）")).toBeVisible();
  await expect(itemBody(page, "卵")).not.toContainText("未送信");

  // 前の起動のチェックも、再読み込みの後に残る。
  await context.setOffline(false);
  await page.reload();
  await expect(check(page, "牛乳")).toHaveAttribute("aria-pressed", "true", {
    timeout: 30_000,
  });
  await expect(itemBody(page, "牛乳")).toContainText("未送信");
  // ブラウザがオンラインと判定していて通じないときは、送信中として示す。
  await expect(page.getByText("送信中…")).toBeVisible();

  // 一覧のカードにも示す（ui.md S-10）。
  await page.getByRole("button", { name: "リスト一覧へ戻る" }).click();
  await expect(
    page.getByRole("button", { name: new RegExp(LIST_NAME) }),
  ).toContainText("未送信あり");

  await context.unrouteAll({ behavior: "ignoreErrors" });
  // 元に戻したチェックも送られるので、すべて確定してから確かめる。
  await expect(page.getByText("未送信あり")).toHaveCount(0, {
    timeout: 30_000,
  });
  // 3回のチェックがそれぞれリストの版を進める。
  await expect
    .poll(async () => (await seeded.list())?.revision, { timeout: 30_000 })
    .toBe(3);
  expect(await seeded.item("牛乳")).toMatchObject({ purchased: true });
  expect(await seeded.item("卵")).toMatchObject({ purchased: false });
  // 元に戻したチェックの記録も、結果が決まれば端末から消える。
  await expect
    .poll(
      () =>
        page.evaluate(() =>
          Object.keys(localStorage).filter((key) =>
            key.startsWith("shopping-list:sync-records:"),
          ),
        ),
      { timeout: 30_000 },
    )
    .toEqual([]);
  await expect(
    page.getByText(/件 (反映されていません|反映を確かめられません)/),
  ).toHaveCount(0);
});

test("利用中のリストがないとき、オフラインで開いても「利用中のリストなし」を出す", async ({
  page,
  context,
}) => {
  test.setTimeout(90_000);
  const a = await signUp(env, page);
  const seeded = await seed(a.groupId, [{ name: "牛乳", assigneeUid: a.uid }]);
  await seeded.closeAsPartner();
  await page.goto("/lists");
  await expect(page.getByText("利用中のリストなし")).toBeVisible();

  // 利用中のリストの購読は、空の結果をサーバーが応えるまで知らせない（Issue #217）。
  await blockEmulator(context);
  await page.reload();
  // 画面のモジュールを読み終えてから、ブラウザをオフラインと判定させる。
  await expect(page.getByRole("button", { name: /^利用中/ })).toBeVisible({
    timeout: 30_000,
  });
  await context.setOffline(true);
  await expect(page.getByText("利用中のリストなし")).toBeVisible();
});

test("AC-23 前の起動のチェックが相手の終了の後に届くと、反映されていないことを示す", async ({
  page,
  context,
}) => {
  test.setTimeout(90_000);
  const a = await signUp(env, page);
  const seeded = await seed(a.groupId, [{ name: "牛乳", assigneeUid: a.uid }]);
  await page.goto(`/lists/${seeded.listId}`);
  await expect(check(page, "牛乳")).toBeVisible();

  // ブラウザがオンラインと判定していても、確定しないチェックは送れていないものとして示す。
  await blockEmulator(context);
  await check(page, "牛乳").click();
  await expect(itemBody(page, "牛乳")).toContainText("未送信");
  await seeded.closeAsPartner();
  // 再読み込みで、書き込みの結果を知らせる Promise は失われる（ADR 0016）。
  await page.reload();
  await expect(itemBody(page, "牛乳")).toContainText("未送信", {
    timeout: 30_000,
  });
  await context.unrouteAll({ behavior: "ignoreErrors" });

  await expect(page.getByText("1件 反映されていません")).toBeVisible({
    timeout: 30_000,
  });
  expect(await seeded.item("牛乳")).toMatchObject({ purchased: false });
  await page.getByRole("button", { name: "確認" }).click();
  const sheet = page.getByRole("dialog", { name: "反映されていません" });
  await expect(sheet).toContainText(`『${LIST_NAME}』は終了済み`);
  await sheet.getByRole("button", { name: "閉じる" }).click();
  await expect(page.getByText("1件 反映されていません")).toHaveCount(0);

  // 確認した記録は、読み込み直しても出さない。
  await page.reload();
  await expect(check(page, "牛乳")).toBeVisible();
  await expect(page.getByText(/件 反映されていません/)).toHaveCount(0);
});

test("ui.md 6.2 保存されていないリストは、オフラインでは開けないことを示す", async ({
  page,
  context,
}) => {
  const a = await signUp(env, page);
  // 履歴のリストは先読みしない。
  const closed = await seedList(
    env,
    a.groupId,
    [{ name: "牛乳", assigneeUid: a.uid }],
    { status: "closed" },
  );
  // 試験では Service Worker を止めているので、オフラインで開く前に画面のコードを読み込んでおく。
  await page.goto(`/lists/${closed.listId}0`);
  await expect(page.getByText("リストがありません")).toBeVisible();
  await page.getByRole("button", { name: "リスト一覧へ戻る" }).click();
  await page.getByRole("button", { name: /^履歴/ }).click();
  const card = page.getByRole("button", { name: new RegExp(LIST_NAME) });
  await expect(card).toBeVisible();

  await goOffline(context);
  await card.click();
  await expect(page).toHaveURL(new RegExp(`/lists/${closed.listId}$`));
  await expect(page.getByText("オフラインのため開けません")).toBeVisible();

  // オンラインに戻れば、読み込み直さなくても開く。
  await goOnline(context);
  await expect(check(page, "牛乳")).toBeVisible({ timeout: 30_000 });
});

test("ui.md 6.2・S-12 オフラインでは入力欄と編集シートを灰色にし、追加の取り消しもしない", async ({
  page,
  context,
}) => {
  const a = await signUp(env, page);
  const seeded = await seed(a.groupId, [{ name: "牛乳", assigneeUid: a.uid }]);
  await page.goto(`/lists/${seeded.listId}`);
  await expect(check(page, "牛乳")).toBeVisible();

  await input(page).fill("納豆");
  await input(page).press("Enter");
  await expect(page.getByText("納豆 を追加")).toBeVisible();
  await goOffline(context);
  await page.getByRole("button", { name: "取り消す" }).click();
  await expect(page.getByText(OFFLINE)).toBeVisible();
  expect(await seeded.item("納豆")).toMatchObject({ quantity: 1 });

  await expect(input(page)).toHaveAttribute("aria-disabled", "true");
  await input(page).click({ force: true });
  await expect(page.getByText(OFFLINE)).toBeVisible();
  await expect(page.getByRole("button", { name: "追加" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );

  await itemBody(page, "牛乳").click();
  const sheet = page.getByRole("dialog", { name: "商品を編集" });
  for (const name of ["保存", "定番に登録", "商品を削除"])
    await expect(sheet.getByRole("button", { name })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  await sheet.getByRole("button", { name: "保存" }).click({ force: true });
  await expect(sheet.getByText(OFFLINE)).toBeVisible();
  await sheet.getByRole("button", { name: "閉じる" }).click();

  // 購入チェックはオフラインでも使える。
  await check(page, "牛乳").click();
  await expect(check(page, "牛乳")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("オフライン（未送信 1）")).toBeVisible();

  await goOnline(context);
  await expect(input(page)).not.toHaveAttribute("aria-disabled", "true");
  await expect
    .poll(() => seeded.item("牛乳"), { timeout: 30_000 })
    .toMatchObject({ purchased: true });
  await expect(page.getByText(/オフライン|送信中/)).toHaveCount(0, {
    timeout: 30_000,
  });
});

test("商品を削除した後に、オフラインの帯を出さない", async ({ page }) => {
  const a = await signUp(env, page);
  const seeded = await seed(a.groupId, [{ name: "牛乳", assigneeUid: a.uid }]);
  await page.goto(`/lists/${seeded.listId}`);
  await expect(check(page, "牛乳")).toBeVisible();
  // 削除の確定直後に、キャッシュだけの結果が一瞬届く。帯は1フレームで消えることがあるので、DOM に入ったことを記録する。
  await page.evaluate(() => {
    const seen = { offline: false };
    Object.assign(window, { seen });
    new MutationObserver(() => {
      if (document.body.textContent.includes("オフライン")) seen.offline = true;
    }).observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  });

  await itemBody(page, "牛乳").click();
  const sheet = page.getByRole("dialog", { name: "商品を編集" });
  await sheet.getByRole("button", { name: "商品を削除" }).click();
  await sheet.getByRole("button", { name: "削除する" }).click();
  await expect(check(page, "牛乳")).toHaveCount(0);

  expect(
    await page.evaluate(
      () => (window as unknown as { seen: { offline: boolean } }).seen.offline,
    ),
  ).toBe(false);
});

test("ADR 0022 開いているタブの起動は、ほかのタブから見え、閉じると見えなくなる", async ({
  page,
  context,
}) => {
  const a = await signUp(env, page);
  const seeded = await seed(a.groupId, [{ name: "牛乳", assigneeUid: a.uid }]);
  await page.goto(`/lists/${seeded.listId}`);
  await expect(check(page, "牛乳")).toBeVisible();
  const other = await context.newPage();
  await other.goto(`/lists/${seeded.listId}`);
  await expect(check(other, "牛乳")).toBeVisible();

  // 照合する記録は、この起動のロックで決める（browser-launches.ts）。
  const launches = () =>
    other.evaluate(async () => {
      const { held = [] } = await navigator.locks.query();
      return held.filter(({ name }) =>
        name?.startsWith("shopping-list:launch:"),
      ).length;
    });
  await expect.poll(launches).toBe(2);
  await page.close();
  await expect.poll(launches).toBe(1);
});

test("ADR 0022 ほかのタブでログアウトすると、このタブの記録と印も消して読み込み直す", async ({
  page,
  context,
}) => {
  const a = await signUp(env, page);
  const seeded = await seed(a.groupId, [{ name: "牛乳", assigneeUid: a.uid }]);
  await page.goto(`/lists/${seeded.listId}`);
  await expect(check(page, "牛乳")).toBeVisible();
  const other = await context.newPage();
  await other.goto(`/lists/${seeded.listId}`);
  await expect(check(other, "牛乳")).toBeVisible();

  await page.goto("/settings");
  await page.getByRole("button", { name: "ログアウト" }).click();
  await page
    .getByRole("dialog", { name: "ログアウトしますか" })
    .getByRole("button", { name: "ログアウト" })
    .click();
  await expect(page).toHaveURL(/\/login$/);

  await expect(other).toHaveURL(/\/login$/, { timeout: 30_000 });
  expect(
    await other.evaluate(() =>
      Object.keys(localStorage).filter((key) =>
        key.startsWith("shopping-list:"),
      ),
    ),
  ).toEqual([]);
});
