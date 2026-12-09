import type { RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { expect, type Page, test } from "@playwright/test";
import { createEnv, mergeAsAdmin } from "../support/env";
import { paths, randomAutoId } from "../support/firestore/paths";
import { joinAsPartner, signUp } from "./support/groups";
import { LIST_NAME, seedList, type SeedItem } from "./support/lists";
import {
  check,
  enlargeText,
  expectNoHorizontalScroll,
  expectNothingCutOff,
} from "./support/screens";
import { inNewDevice } from "./support/session";

let env: RulesTestEnvironment;

test.beforeAll(async () => {
  env = await createEnv();
});

test.afterAll(async () => {
  await env.cleanup();
});

const FORMER_UID = "formerMemberUid";

const seed = (groupId: string, items: SeedItem[], closed = false) =>
  seedList(
    env,
    groupId,
    items,
    closed ? { status: "closed", storeNameAtClose: "前の店" } : {},
  );

const tabs = (page: Page) =>
  page.getByRole("group", { name: "担当で絞り込み" }).getByRole("button");

test("AC-14・15・19 担当を切り替えて代わりにチェックし、相手の端末にも同じ状態が出る", async ({
  page,
  browser,
}) => {
  const a = await signUp(env, page);

  await inNewDevice(browser, async (other) => {
    const b = await signUp(env, other);
    await joinAsPartner(env, a.groupId, a.uid, b.uid, b.nickname);
    const seeded = await seed(a.groupId, [
      { name: "牛乳", quantity: 2, assigneeUid: a.uid },
      { name: "卵", quantity: 1, assigneeUid: b.uid },
      { name: "パン", quantity: 1, assigneeUid: FORMER_UID },
    ]);

    await page.goto(`/lists/${seeded.listId}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(LIST_NAME);
    await expect(page.getByText("スーパー")).toBeVisible();
    await expect(page.getByRole("navigation", { name: "メイン" })).toHaveCount(
      0,
    );

    // 開いたときは自分の担当（FR-023）。
    await expect(tabs(page)).toHaveText([
      "自分 1",
      `${b.nickname} 1`,
      "すべて 3",
    ]);
    await expect(tabs(page).first()).toHaveAttribute("aria-pressed", "true");
    await expect(check(page, "牛乳")).toHaveAccessibleName(
      "牛乳、2つ、未購入。購入済みにする",
    );
    await expect(check(page, "卵")).toHaveCount(0);

    await other.goto(`/lists/${seeded.listId}`);
    await expect(tabs(other)).toHaveText([
      "自分 1",
      `${a.nickname} 1`,
      "すべて 3",
    ]);
    await expect(check(other, "卵")).toBeVisible();

    // 相手の担当に切り替えて、代わりにチェックする（代理購入）。
    await tabs(page).nth(1).click();
    await expect(page).toHaveURL(/\?who=partner$/);
    await check(page, "卵").click();
    await expect
      .poll(async () => (await seeded.item("卵"))?.purchased)
      .toBe(true);

    // 相手の端末でも購入済みになり、相手の担当はそろう（AC-19）。
    await expect(check(other, "卵")).toHaveAttribute("aria-pressed", "true");
    await expect(
      other.getByText("そろいました", { exact: true }),
    ).toBeVisible();

    // 「すべて」では担当を示し、いなくなった担当者は以前のメンバーとする。
    await tabs(page).nth(2).click();
    await expect(page).toHaveURL(/\?who=all$/);
    await expect(page.getByRole("img", { name: "担当 自分" })).toHaveCount(1);
    await expect(
      page.getByRole("img", { name: `担当 ${b.nickname}` }),
    ).toHaveCount(1);
    await expect(page.getByText("以前のメンバー")).toBeVisible();
    await check(page, "パン").click();
    await expect
      .poll(async () => (await seeded.item("パン"))?.purchased)
      .toBe(true);

    // 購入済みにして取り消す。数量は変わらない（AC-15）。
    await tabs(page).first().click();
    await check(page, "牛乳").click();
    await expect(
      page.getByRole("heading", { name: "購入済み 1" }),
    ).toBeVisible();
    await expect(check(page, "牛乳")).toHaveAccessibleName(
      "牛乳、2つ、購入済み。未購入に戻す",
    );
    await expect
      .poll(async () => (await seeded.item("牛乳"))?.purchased)
      .toBe(true);
    await check(page, "牛乳").click();
    await expect
      .poll(async () => (await seeded.item("牛乳"))?.purchased)
      .toBe(false);
    expect(await seeded.item("牛乳")).toMatchObject({ quantity: 2 });
    await expect(check(other, "牛乳")).toHaveCount(0);

    // 担当の変更は、両方の端末の表示に反映される（AC-14・19）。
    // 担当を変える画面（S-14）は #102 で作るので、ここでは共有データを直接変える。
    await mergeAsAdmin(env, await seeded.itemPath("牛乳"), {
      assigneeUid: b.uid,
    });
    await expect(tabs(page).first()).toHaveText("自分 0");
    await expect(check(page, "牛乳")).toHaveCount(0);
    await expect(check(other, "牛乳")).toBeVisible();
    await expect(tabs(other).first()).toHaveText("自分 1");
  });
});

test("終了済みのリストは終了の帯を出し、チェックできない", async ({ page }) => {
  const a = await signUp(env, page);
  const seeded = await seed(
    a.groupId,
    [{ name: "牛乳", quantity: 1, assigneeUid: a.uid }],
    true,
  );
  await page.goto(`/lists/${seeded.listId}`);
  await expect(page.getByText(/^\d+月\d+日（.）\s*終了$/)).toBeVisible();
  await expect(page.getByText("前の店")).toBeVisible();
  await expect(check(page, "牛乳")).toBeDisabled();
});

test("ui.md S-12 リストをスクロールしても、ヘッダーと担当の切替を画面の上に残す", async ({
  page,
}) => {
  const a = await signUp(env, page);
  const seeded = await seed(
    a.groupId,
    Array.from({ length: 20 }, (_, i) => ({
      name: `商品${String(i + 1).padStart(2, "0")}`,
      assigneeUid: a.uid,
    })),
  );
  await page.goto(`/lists/${seeded.listId}`);
  await check(page, "商品20").scrollIntoViewIfNeeded();

  for (const fixed of [
    page.getByRole("button", { name: "リスト一覧へ戻る" }),
    page.getByRole("heading", { level: 1 }),
    page.getByRole("button", { name: "その他" }),
    tabs(page).first(),
  ])
    await expect(fixed).toBeInViewport();
});

test("開いている間に除外されると、S-35 を出す（ADR 0010）", async ({
  page,
}) => {
  const a = await signUp(env, page);
  const seeded = await seed(a.groupId, [
    { name: "牛乳", quantity: 1, assigneeUid: a.uid },
  ]);
  await page.goto(`/lists/${seeded.listId}`);
  await expect(check(page, "牛乳")).toBeVisible();

  // 除外された後と同じく、所属の印は残り、グループのメンバーにはいない。
  await mergeAsAdmin(env, paths(a.groupId).group, {
    memberUids: [FORMER_UID],
  });
  await expect(page).toHaveURL(/\/removed$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "グループから外れました",
  );
});

test("商品のシートを閉じると商品に焦点を戻し、枠はキーボードで閉じたときだけ出す", async ({
  page,
}) => {
  const a = await signUp(env, page);
  const seeded = await seed(a.groupId, [
    { name: "牛乳", quantity: 1, assigneeUid: a.uid },
  ]);
  await page.goto(`/lists/${seeded.listId}`);
  const body = page.getByRole("button", { name: /^牛乳( |$)/ });
  const row = page.getByRole("listitem").filter({ has: body });
  const sheet = page.getByRole("dialog", { name: "商品を編集" });
  const ringStyle = () =>
    row.evaluate((el) => getComputedStyle(el).outlineStyle);

  await body.focus();
  await page.keyboard.press("Enter");
  await expect(sheet).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(body).toBeFocused();
  expect(await ringStyle()).toBe("solid");

  await body.click();
  await expect(sheet).toBeVisible();
  await sheet.getByRole("button", { name: "閉じる" }).click();
  await expect(body).toBeFocused();
  expect(await ringStyle()).toBe("none");
  await expect(body).toHaveAttribute("data-pointer-focus");
  await page.keyboard.press("Shift");
  await expect(body).not.toHaveAttribute("data-pointer-focus");
});

test("ないリストを開くと「リストがありません」を出し、一覧へ戻れる", async ({
  page,
}) => {
  await signUp(env, page);
  await page.goto(`/lists/${randomAutoId()}`);
  await expect(page.getByText("リストがありません")).toBeVisible();
  await page.getByRole("button", { name: "リスト一覧へ戻る" }).click();
  await expect(page).toHaveURL(/\/lists$/);
});

for (const width of [320, 375, 390, 414]) {
  test(`画面幅 ${String(width)}px・文字200%で、買い物画面に横スクロールがなく、文言と押せる領域が欠けない`, async ({
    page,
  }) => {
    const a = await signUp(env, page);
    const seeded = await seed(a.groupId, [
      { name: "ほうれん草のおひたし用", quantity: 9, assigneeUid: a.uid },
      { name: "牛乳", quantity: 1, assigneeUid: FORMER_UID },
    ]);
    await page.goto(`/lists/${seeded.listId}?who=all`);
    await enlargeText(page, width);
    await expect(check(page, "牛乳")).toBeVisible();
    await expectNoHorizontalScroll(page);
    await expectNothingCutOff(page);
  });
}
