import type { RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { Timestamp } from "firebase/firestore";
import {
  createEnv,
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
const FORMER_UID = "formerMemberUid";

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
  items: { name: string; quantity: number; assigneeUid: string }[],
  closed = false,
) {
  const p = paths(groupId);
  const storeId = randomAutoId();
  const listId = randomAutoId();
  const now = Timestamp.now();
  await setAsAdmin(env, p.store(storeId), storeDoc("スーパー", "fish"));
  await setAsAdmin(env, p.list(listId), {
    ...listDoc(LIST_NAME, storeId, now),
    ...(closed
      ? { status: "closed", storeNameAtClose: "前の店", closedAt: now }
      : {}),
  });
  for (const item of items)
    await setAsAdmin(
      env,
      p.item(listId, await sha256Hex(item.name)),
      itemDoc({ ...item, nameKey: item.name }, `${item.assigneeUid}:seed`, now),
    );
  return {
    listId,
    item: async (name: string) =>
      readAsAdmin(env, p.item(listId, await sha256Hex(name))),
    list: () => readAsAdmin(env, p.list(listId)),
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

const tabs = (page: Page) =>
  page.getByRole("group", { name: "担当で絞り込み" }).getByRole("button");

const check = (page: Page, name: string) =>
  page.getByRole("button", { name: new RegExp(`^${name}、`) });

test("AC-14・15・19 担当を切り替えて代わりにチェックし、相手の端末にも同じ状態が出る", async ({
  page,
  browser,
}) => {
  const a = await signUp(page);

  await inNewDevice(browser, async (other) => {
    const b = await signUp(other);
    await joinAsPartner(env, a.groupId, a.uid, b.uid, b.nickname);
    const seeded = await seedList(a.groupId, [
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
    expect(String((await seeded.item("卵"))?.lastOpId)).toMatch(
      new RegExp(`^${a.uid}:`),
    );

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
    // 確定したチェックの数だけリストの版が進む（ADR 0011）。
    expect(await seeded.list()).toMatchObject({ revision: 4 });
    await expect(check(other, "牛乳")).toHaveCount(0);

    // 担当の変更は、両方の端末の表示に反映される（AC-14・19）。
    // 担当を変える画面（S-14）は #102 で作るので、ここでは共有データを直接変える。
    await mergeAsAdmin(
      env,
      `${paths(a.groupId).list(seeded.listId)}/items/${await sha256Hex("牛乳")}`,
      { assigneeUid: b.uid },
    );
    await expect(tabs(page).first()).toHaveText("自分 0");
    await expect(check(page, "牛乳")).toHaveCount(0);
    await expect(check(other, "牛乳")).toBeVisible();
    await expect(tabs(other).first()).toHaveText("自分 1");
  });
});

test("終了済みのリストは終了の帯を出し、チェックできない", async ({ page }) => {
  const a = await signUp(page);
  const seeded = await seedList(
    a.groupId,
    [{ name: "牛乳", quantity: 1, assigneeUid: a.uid }],
    true,
  );
  await page.goto(`/lists/${seeded.listId}`);
  await expect(page.getByText(/^\d+月\d+日（.）\s*終了$/)).toBeVisible();
  await expect(page.getByText("前の店")).toBeVisible();
  await expect(check(page, "牛乳")).toBeDisabled();
});

test("開いている間に除外されると、S-35 を出す（ADR 0010）", async ({
  page,
}) => {
  const a = await signUp(page);
  const seeded = await seedList(a.groupId, [
    { name: "牛乳", quantity: 1, assigneeUid: a.uid },
  ]);
  await page.goto(`/lists/${seeded.listId}`);
  await expect(check(page, "牛乳")).toBeVisible();

  // 除外された後と同じく、所属の印は残り、グループのメンバーにはいない。
  await mergeAsAdmin(env, paths(a.groupId).group, {
    memberUids: [FORMER_UID],
  });
  // 購読中の文書が変わったときに Rules が評価し直される。除外は担当を付け替えたリストの版を進める（ADR 0011）。
  await mergeAsAdmin(env, paths(a.groupId).list(seeded.listId), {
    revision: 1,
  });
  await expect(page).toHaveURL(/\/removed$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "グループから外れました",
  );
});

test("ないリストを開くと「リストがありません」を出し、一覧へ戻れる", async ({
  page,
}) => {
  await signUp(page);
  await page.goto(`/lists/${randomAutoId()}`);
  await expect(page.getByText("リストがありません")).toBeVisible();
  await page.getByRole("button", { name: "リスト一覧へ戻る" }).click();
  await expect(page).toHaveURL(/\/lists$/);
});

// AC-N04：文字サイズ200%はルートの文字の大きさで再現する（layout.spec.ts と同じ）。
test("画面幅 320px・文字200%で、買い物画面に横スクロールがない", async ({
  page,
}) => {
  const a = await signUp(page);
  const seeded = await seedList(a.groupId, [
    { name: "ほうれん草のおひたし用", quantity: 9, assigneeUid: a.uid },
    { name: "牛乳", quantity: 1, assigneeUid: FORMER_UID },
  ]);
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto(`/lists/${seeded.listId}?who=all`);
  await page.addStyleTag({ content: "html { font-size: 200%; }" });
  await expect(check(page, "牛乳")).toBeVisible();

  for (const button of await tabs(page).all()) {
    const box = await button.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(48);
  }
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth >
      document.documentElement.clientWidth,
  );
  expect(overflow).toBe(false);
});
