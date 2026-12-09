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
  mergeAsAdmin,
  readAsAdmin,
  setAsAdmin,
} from "../support/env";
import {
  invitationDoc,
  itemDoc,
  listDoc,
  storeDoc,
} from "../support/firestore/documents";
import { sha256Hex } from "../support/firestore/hash";
import { paths, randomAutoId } from "../support/firestore/paths";
import {
  cacheContains,
  expectCached,
  expectRemovedWithoutCache,
} from "./support/cache";
import { check } from "./support/screens";
import { signUp } from "./support/groups";
import { deleteGroup, leaveGroup, openMembers } from "./support/leaving";
import { blockListenStream } from "./support/network";
import {
  type Account,
  inNewDevice,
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

/** メールアプリは開かず、招待の作成までを確かめる。 */
async function invite(page: Page, email: string) {
  await page
    .getByLabel("宛先のメールアドレス")
    .fill(` ${email.toUpperCase()} `);
  await page.getByRole("button", { name: "招待する" }).click();
  const dialog = page.getByRole("dialog", { name: "この宛先に招待しますか" });
  await expect(dialog).toContainText(email);
  await dialog.getByRole("button", { name: "招待する" }).click();
  await expect(page.getByText(email).filter({ visible: true })).toBeVisible();
  await expect(page.getByText("まで有効")).toBeVisible();
}

async function activeInvitationId(groupId: string): Promise<string> {
  const group = await readAsAdmin(env, paths(groupId).group);
  const id = group?.activeInvitationId;
  if (typeof id !== "string") throw new Error("有効な招待がない");
  return id;
}

/** 招待のリンクを開き、ログインして戻る。 */
async function openInvitation(
  page: Page,
  account: Account,
  groupId: string,
  invitationId: string,
) {
  await openApp(page, `/join/${groupId}/${invitationId}`);
  await signIn(page, account);
  await expect(page).toHaveURL(new RegExp(`/join/${groupId}/${invitationId}$`));
}

/** ［リンクをコピー］がコピーした文字列。試験のブラウザのクリップボードの権限に左右されないよう、書き込みを横取りする。 */
async function copiedLink(page: Page): Promise<string> {
  await page.evaluate(() => {
    const copied: string[] = [];
    Object.assign(window, { copied });
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: (text: string) => {
          copied.push(text);
          return Promise.resolve();
        },
      },
    });
  });
  await page.getByRole("button", { name: "リンクをコピー" }).click();
  await expect(page.getByText("リンクをコピーしました")).toBeVisible();
  return page.evaluate(
    () => (window as unknown as { copied: string[] }).copied[0] ?? "",
  );
}

test("AC-03 宛先を指定して招待し、宛先の本人だけがリンクから参加できる", async ({
  page,
  browser,
}) => {
  const a = await signUp(env, page);
  const b = newAccount();
  await openMembers(page);
  await expect(page.getByText("1/2人")).toBeVisible();

  // 管理者自身のアドレスは宛先にできない。
  await page.getByLabel("宛先のメールアドレス").fill(a.account.email);
  await expect(page.getByText("自分のアドレスは指定できません")).toBeVisible();

  await invite(page, b.email);
  const invitationId = await activeInvitationId(a.groupId);
  const link = new URL(await copiedLink(page));
  expect(link.pathname).toBe(`/join/${a.groupId}/${invitationId}`);
  const invitationPath = paths(a.groupId).invitation(invitationId);
  expect(await readAsAdmin(env, invitationPath)).toMatchObject({
    inviteeEmail: b.email,
    status: "active",
  });

  await inNewDevice(browser, async (other) => {
    // 宛先でない人は参加できず、宛先とグループの内容は出ない。
    await openInvitation(other, newAccount(), a.groupId, invitationId);
    await expect(other.getByRole("heading", { level: 1 })).toHaveText(
      "この招待では参加できません",
    );
    await expect(other.getByText(b.email)).toHaveCount(0);

    // ログアウトして宛先のアカウントでログインし直すと、同じリンクに戻る。
    await other.getByRole("button", { name: "ログアウト" }).click();
    await signIn(other, b);
    await expect(other).toHaveURL(
      new RegExp(`/join/${a.groupId}/${invitationId}$`),
    );
    await expect(other.getByRole("heading", { level: 1 })).toHaveText(
      "グループに参加",
    );
    await expect(other.getByLabel("呼び名")).toHaveValue(b.displayName);
    await other.getByLabel("呼び名").fill("花子");
    await other.getByRole("button", { name: "参加する" }).click();
    await expect(other).toHaveURL(/\/lists$/);

    // 参加した後にリンクを開き直すと、グループを開く。
    await other.goto(`/join/${a.groupId}/${invitationId}`);
    await expect(other).toHaveURL(/\/lists$/);
  });

  const group = await readAsAdmin(env, paths(a.groupId).group);
  expect(group).toMatchObject({ activeInvitationId: null });
  expect(group?.memberUids).toHaveLength(2);
  const invitation = await readAsAdmin(env, invitationPath);
  expect(invitation).toMatchObject({ status: "consumed" });
  expect(invitation).not.toHaveProperty("inviteeEmail");

  // 相手の画面に呼び名が出て、2人の間は招待できない。
  await expect(page.getByText("2/2人")).toBeVisible();
  await expect(page.getByText("花子")).toBeVisible();
  await expect(page.getByLabel("宛先のメールアドレス")).toHaveCount(0);
});

test("AC-03 有効な招待は取り消せる。期限が切れた招待は出さず、宛先を消す（FR-004・006）", async ({
  page,
}) => {
  const a = await signUp(env, page);
  await openMembers(page);
  const email = newAccount().email;
  await invite(page, email);
  const revokedId = await activeInvitationId(a.groupId);

  await page.getByRole("button", { name: "取消" }).click();
  await page
    .getByRole("dialog", { name: "招待を取り消しますか" })
    .getByRole("button", { name: "取り消す" })
    .click();
  await expect(page.getByLabel("宛先のメールアドレス")).toBeVisible();
  const revoked = await readAsAdmin(
    env,
    paths(a.groupId).invitation(revokedId),
  );
  expect(revoked).toMatchObject({ status: "revoked" });
  expect(revoked).not.toHaveProperty("inviteeEmail");

  // 24時間より前に作成した招待。メンバーの画面を開くと宛先を消す。
  const expiredId = randomAutoId();
  const expiredPath = paths(a.groupId).invitation(expiredId);
  await setAsAdmin(
    env,
    expiredPath,
    invitationDoc(email, Timestamp.fromMillis(Date.now() - 25 * 3600_000)),
  );
  await mergeAsAdmin(env, paths(a.groupId).group, {
    activeInvitationId: expiredId,
  });
  await page.reload();
  await expect(page.getByLabel("宛先のメールアドレス")).toBeVisible();
  await expect(page.getByText(email)).toHaveCount(0);
  await expect
    .poll(async () => readAsAdmin(env, expiredPath))
    .not.toHaveProperty("inviteeEmail");

  // 期限切れの招待の宛先が消えた後は、新しく作成できる。
  await invite(page, email);
});

test("AC-03 期限切れ・取り消した招待のリンクでは、宛先の本人も参加できない", async ({
  page,
  browser,
}) => {
  const a = await signUp(env, page);
  const b = newAccount();
  const expiredId = randomAutoId();
  await setAsAdmin(
    env,
    paths(a.groupId).invitation(expiredId),
    invitationDoc(b.email, Timestamp.fromMillis(Date.now() - 25 * 3600_000)),
  );
  // 有効な招待として指していても、期限で拒否する。
  await mergeAsAdmin(env, paths(a.groupId).group, {
    activeInvitationId: expiredId,
  });
  // 取り消した招待は宛先を消している（FR-006）。
  const revokedId = randomAutoId();
  await setAsAdmin(env, paths(a.groupId).invitation(revokedId), {
    createdAt: Timestamp.now(),
    status: "revoked",
  });

  await inNewDevice(browser, async (other) => {
    await openInvitation(other, b, a.groupId, expiredId);
    await expect(
      other.getByText(
        "招待の期限が切れています。新しい招待を管理者に依頼してください",
      ),
    ).toBeVisible();
    await expect(other.getByRole("button", { name: "参加する" })).toHaveCount(
      0,
    );

    await other.goto(`/join/${a.groupId}/${revokedId}`);
    await expect(other.getByRole("heading", { level: 1 })).toHaveText(
      "この招待では参加できません",
    );
    await expect(other.getByRole("button", { name: "参加する" })).toHaveCount(
      0,
    );
  });
  expect((await readAsAdmin(env, paths(a.groupId).group))?.memberUids).toEqual([
    a.uid,
  ]);
});

test("AC-05 管理者のメンバーの画面には、グループから抜ける操作を出さない", async ({
  page,
}) => {
  await signUp(env, page);
  await openMembers(page);
  await expect(page.getByLabel("宛先のメールアドレス")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "グループから抜ける" }),
  ).toHaveCount(0);
});

/** A と B のグループ。利用中のリストに B の担当の商品が2件、終了済みのリストに1件ある。 */
async function twoMembersWithLists(page: Page, browser: Browser) {
  const a = await signUp(env, page);
  const b = newAccount();
  await openMembers(page);
  await invite(page, b.email);
  const invitationId = await activeInvitationId(a.groupId);
  const context = await browser.newContext();
  // 準備の途中で失敗しても、相手の端末を閉じる。
  try {
    const other = await context.newPage();
    await openInvitation(other, b, a.groupId, invitationId);
    await other.getByLabel("呼び名").fill("花子");
    await other.getByRole("button", { name: "参加する" }).click();
    await expect(other).toHaveURL(/\/lists$/);
    const group = await readAsAdmin(env, paths(a.groupId).group);
    const bUid = (group?.memberUids as string[])[1] ?? "";

    const p = paths(a.groupId);
    const storeId = randomAutoId();
    const active = randomAutoId();
    const closed = randomAutoId();
    const now = Timestamp.now();
    await setAsAdmin(env, p.store(storeId), storeDoc("スーパー"));
    await setAsAdmin(env, p.list(active), listDoc("利用中", storeId, now));
    await setAsAdmin(env, p.list(closed), {
      ...listDoc("履歴", storeId, now),
      status: "closed",
      storeNameAtClose: "スーパー",
      closedAt: now,
    });
    const seed = async (listId: string, name: string, assigneeUid: string) => {
      const path = p.item(listId, await sha256Hex(name));
      await setAsAdmin(
        env,
        path,
        itemDoc({ name, nameKey: name, quantity: 1, assigneeUid }, "seed", now),
      );
      return path;
    };
    const items = {
      b1: await seed(active, "牛乳", bUid),
      b2: await seed(active, "卵", bUid),
      a: await seed(active, "パン", a.uid),
      history: await seed(closed, "納豆", bUid),
    };
    return { a, bUid, other, context, items, activeListId: active };
  } catch (error) {
    await context.close();
    throw error;
  }
}

/** 管理者のメンバーの画面から、確認して花子を外す。 */
async function removeHanako(page: Page) {
  await page.reload();
  await page.getByRole("button", { name: "外す" }).click();
  const dialog = page.getByRole("dialog", {
    name: "花子をグループから外しますか",
  });
  await expect(dialog).toContainText("担当 2件");
  await dialog.getByRole("button", { name: "外す" }).click();
  await expect(page.getByText("1/2人")).toBeVisible();
}

test("AC-04 管理者は確認してから相手を外し、相手の担当は管理者に移り、相手は外れた画面になる", async ({
  page,
  browser,
}) => {
  const { a, bUid, other, context, items } = await twoMembersWithLists(
    page,
    browser,
  );
  try {
    await expectCached(other, "牛乳");
    await removeHanako(page);

    expect(await readAsAdmin(env, items.b1)).toMatchObject({
      assigneeUid: a.uid,
    });
    expect(await readAsAdmin(env, items.b2)).toMatchObject({
      assigneeUid: a.uid,
    });
    expect(await readAsAdmin(env, items.history)).toMatchObject({
      assigneeUid: bUid,
    });
    await expectRemovedWithoutCache(other, "牛乳");
  } finally {
    await context.close();
  }
});

test("FR-007 閉じている間に外された相手は、次に開いたときに端末の共有データを消してから外れた画面になる", async ({
  page,
  browser,
}) => {
  const { other, context } = await twoMembersWithLists(page, browser);
  try {
    await expectCached(other, "牛乳");
    await other.close();
    await removeHanako(page);

    const reopened = await context.newPage();
    await openApp(reopened, "/lists");
    await expectRemovedWithoutCache(reopened, "牛乳");
  } finally {
    await context.close();
  }
});

test("FR-007 オフラインでチェックした後に外されると、外れた画面でそのチェックが反映されていないことを伝える", async ({
  page,
  browser,
}) => {
  const { other, context, activeListId } = await twoMembersWithLists(
    page,
    browser,
  );
  try {
    await other.goto(`/lists/${activeListId}`);
    await expect(check(other, "牛乳")).toBeVisible();
    await context.setOffline(true);
    await check(other, "牛乳").click();
    await expect(other.getByText("オフライン（未送信 1）")).toBeVisible();

    await removeHanako(page);
    await context.setOffline(false);
    await expect(
      other.getByRole("heading", { name: "グループから外れました" }),
    ).toBeVisible({ timeout: 30_000 });
    await expect(
      other.getByText("送信できなかったチェック 1件は反映されていません"),
    ).toBeVisible();
  } finally {
    await context.close();
  }
});

test("AC-04 一般メンバーは確認してからグループを抜け、担当は管理者に移る。外す・招待は出さない", async ({
  page,
  browser,
}) => {
  const { a, bUid, other, context, items } = await twoMembersWithLists(
    page,
    browser,
  );
  try {
    await expectCached(other, "牛乳");
    await openMembers(other);
    await expect(other.getByRole("button", { name: "外す" })).toHaveCount(0);
    await expect(other.getByLabel("宛先のメールアドレス")).toHaveCount(0);
    await leaveGroup(other);
    await expect(
      other.getByRole("heading", { name: "はじめに" }),
    ).toBeVisible();
    expect(await cacheContains(other, "牛乳")).toBe(false);

    expect(await readAsAdmin(env, `users/${bUid}`)).toMatchObject({
      currentGroupId: null,
    });
    expect(await readAsAdmin(env, items.b1)).toMatchObject({
      assigneeUid: a.uid,
    });
    expect(await readAsAdmin(env, items.history)).toMatchObject({
      assigneeUid: bUid,
    });
    await expect(page.getByText("1/2人")).toBeVisible();
  } finally {
    await context.close();
  }
});

/**
 * 花子の端末で2つのタブを開き、1つ目は一覧、2つ目は利用中のリストを表示して、商品がキャッシュに入ったところで body を呼ぶ。
 * 花子の端末（ブラウザのコンテキスト）は、終えたら閉じる。
 */
async function withHanakoInTwoTabs(
  page: Page,
  browser: Browser,
  body: (tabs: [Page, Page], context: BrowserContext) => Promise<void>,
) {
  const { other, context, activeListId } = await twoMembersWithLists(
    page,
    browser,
  );
  try {
    const second = await context.newPage();
    await openApp(second, `/lists/${activeListId}`);
    await expect(check(second, "牛乳")).toBeVisible();
    await expectCached(other, "牛乳");
    await body([other, second], context);
  } finally {
    await context.close();
  }
}

/**
 * どのタブも heading の画面になった後に、永続キャッシュから商品名が消えることを確かめる。
 * 見出しが出た直後は、ほかのタブがまだ消している最中のことがあるので、消えるまで待つ。
 */
async function expectForgottenInAllTabs(tabs: Page[], heading: string) {
  for (const tab of tabs)
    await expect(tab.getByRole("heading", { name: heading })).toBeVisible({
      timeout: 30_000,
    });
  for (const tab of tabs)
    await expect.poll(async () => cacheContains(tab, "牛乳")).toBe(false);
}

test("FR-007 複数のタブを開いたまま外されると、どのタブも外れた画面になり、端末の共有データが残らない", async ({
  page,
  browser,
}) => {
  await withHanakoInTwoTabs(page, browser, async (tabs) => {
    await removeHanako(page);
    await expectForgottenInAllTabs(tabs, "グループから外れました");
  });
});

test("FR-007 複数のタブを開いたまま一方のタブで抜けると、どのタブもはじめにになり、端末の共有データが残らない", async ({
  page,
  browser,
}) => {
  await withHanakoInTwoTabs(page, browser, async (tabs) => {
    await leaveGroup(tabs[0]);
    await expectForgottenInAllTabs(tabs, "はじめに");
  });
});

test("FR-007 複数のタブを開いたままグループが削除されると、どのタブも外れた画面になり、端末の共有データが残らない", async ({
  page,
  browser,
}) => {
  await withHanakoInTwoTabs(page, browser, async (tabs, context) => {
    // 購読が削除を受け取ってキャッシュから商品を落とすと、端末の消去を確かめられないので、削除の間は購読を断つ。
    await blockListenStream(context);
    await deleteGroup(page);
    await context.unrouteAll({ behavior: "ignoreErrors" });
    await expectForgottenInAllTabs(tabs, "グループから外れました");
  });
});

test("呼び名を変え、ログアウトするとログインの画面に戻る", async ({ page }) => {
  const a = await signUp(env, page);
  await page.goto("/settings");
  await page.getByRole("button", { name: /^呼び名/ }).click();
  const sheet = page.getByRole("dialog", { name: "呼び名" });
  await sheet.getByLabel("呼び名").fill(" 太郎 ");
  await sheet.getByRole("button", { name: "保存" }).click();
  await expect(page.getByRole("button", { name: /^呼び名/ })).toContainText(
    "太郎",
  );
  await expect
    .poll(async () => readAsAdmin(env, paths(a.groupId).member(a.uid)))
    .toMatchObject({ nickname: "太郎" });

  await page.getByRole("button", { name: "ログアウト" }).click();
  await page
    .getByRole("dialog", { name: "ログアウトしますか" })
    .getByRole("button", { name: "ログアウト" })
    .click();
  await expect(page).toHaveURL(/\/login$/);
  await page.reload();
  await expect(page).toHaveURL(/\/login$/);
});
