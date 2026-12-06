import type { RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { Timestamp } from "firebase/firestore";
import {
  createEnv,
  listAsAdmin,
  mergeAsAdmin,
  readAsAdmin,
  setAsAdmin,
} from "../support/env";
import { groupDoc } from "../support/firestore/documents";
import { randomAutoId } from "../support/firestore/paths";

let env: RulesTestEnvironment;

test.beforeAll(async () => {
  env = await createEnv();
});

test.afterAll(async () => {
  await env.cleanup();
});

interface Account {
  readonly email: string;
  readonly displayName: string;
}

/** 試験ごとに別の Google アカウント。表示名は呼び名の初期値になる。 */
function newAccount(displayName = `利用者${crypto.randomUUID().slice(0, 8)}`) {
  return {
    email: `${crypto.randomUUID()}@example.com`,
    displayName,
  } satisfies Account;
}

async function openApp(page: Page) {
  // Auth Emulator のログインの画面が読み込む外部の CSS・フォントは、試験に要らない。
  await page.route(
    /^https:\/\/(unpkg\.com|fonts\.googleapis\.com|fonts\.gstatic\.com)\//,
    (route) => route.abort(),
  );
  await page.goto("/");
}

/** S-01 から Auth Emulator の Google のログインの画面を通って戻る。 */
async function signIn(page: Page, account: Account, existing = false) {
  await expect(page).toHaveURL(/\/login$/);
  await page.getByRole("button", { name: "Googleでログイン" }).click();
  if (existing) {
    await page.getByText(account.email).click();
  } else {
    await page.getByRole("button", { name: "Add new account" }).click();
    await page.locator("#email-input").fill(account.email);
    await page.locator("#display-name-input").fill(account.displayName);
    await page.getByRole("button", { name: "Sign in with Google.com" }).click();
  }
  await page.waitForURL(/^http:\/\/localhost:\d+\//);
}

async function createGroup(page: Page, nickname: string) {
  await expect(page).toHaveURL(/\/welcome$/);
  await page.getByLabel("呼び名").fill(nickname);
  await page.getByRole("button", { name: "グループを作成" }).click();
  await expect(page).toHaveURL(/\/lists$/);
}

/** 管理者の呼び名でグループを探す。 */
async function findGroupByAdminNickname(nickname: string) {
  for (const group of await listAsAdmin(env, "groups")) {
    const adminUid = group.adminUid as string;
    const member = await readAsAdmin(
      env,
      `groups/${group.id as string}/members/${adminUid}`,
    );
    if (member?.nickname === nickname) return { group, member, adminUid };
  }
  throw new Error(`グループがない: ${nickname}`);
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

test("AC-01・02 初めてログインし、呼び名を決めてグループを作成すると、管理者として使い始められる", async ({
  page,
  browser,
}) => {
  const account = newAccount();
  await openApp(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "買い物リスト",
  );
  await signIn(page, account);

  await expect(page).toHaveURL(/\/welcome$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("はじめに");
  await expect(page.getByLabel("呼び名")).toHaveValue(account.displayName);
  await createGroup(page, ` ${account.displayName} `);

  const { group, member, adminUid } = await findGroupByAdminNickname(
    account.displayName,
  );
  expect(group).toMatchObject({
    adminUid,
    memberUids: [adminUid],
    activeInvitationId: null,
    status: "active",
  });
  expect(member).toMatchObject({
    uid: adminUid,
    role: "admin",
    nickname: account.displayName,
    invitationId: null,
  });
  expect(await readAsAdmin(env, `users/${adminUid}`)).toMatchObject({
    currentGroupId: group.id,
  });

  // 再び開いても、2つ目のグループを作る画面へは進めない。
  await page.reload();
  await expect(page).toHaveURL(/\/lists$/);
  await page.goto("/welcome");
  await expect(page).toHaveURL(/\/lists$/);

  // 機種変更：同じ Google アカウントでログインすると、同じグループを使える。
  await inNewDevice(browser, async (other) => {
    await openApp(other);
    await signIn(other, account, true);
    await expect(other).toHaveURL(/\/lists$/);
  });
  expect(
    (await listAsAdmin(env, "groups")).filter((g) => g.adminUid === adminUid),
  ).toHaveLength(1);
});

test("AC-02 呼び名は前後の空白を除いて20文字まで。超えると文字数を示す", async ({
  page,
}) => {
  await openApp(page);
  await signIn(page, newAccount("あ".repeat(21)));

  const create = page.getByRole("button", { name: "グループを作成" });
  await expect(page.getByRole("alert")).toHaveText("20文字以内（いま21文字）");
  await expect(create).toBeDisabled();

  await page.getByLabel("呼び名").fill(" 　");
  await expect(create).toBeDisabled();

  await page.getByLabel("呼び名").fill(` ${"い".repeat(20)} `);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(create).toBeEnabled();
});

test("AC-24 除外を検知すると「グループから外れました」を出し、［はじめに戻る］で所属の印を消す（ADR 0010）", async ({
  page,
}) => {
  const account = newAccount();
  await openApp(page);
  await signIn(page, account);
  await createGroup(page, account.displayName);
  const { adminUid } = await findGroupByAdminNickname(account.displayName);

  // 除外された後と同じく、印は残り、グループのメンバーにはいない。
  const otherGroupId = randomAutoId();
  await setAsAdmin(
    env,
    `groups/${otherGroupId}`,
    groupDoc("otherAdmin", Timestamp.now()),
  );
  await mergeAsAdmin(env, `users/${adminUid}`, {
    currentGroupId: otherGroupId,
  });
  await page.reload();
  await expect(page).toHaveURL(/\/removed$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "グループから外れました",
  );

  // ［はじめに戻る］を押すまでは印を残し、開き直しても同じ画面を出す。
  await page.goto("/welcome");
  await expect(page).toHaveURL(/\/removed$/);
  expect(await readAsAdmin(env, `users/${adminUid}`)).toMatchObject({
    currentGroupId: otherGroupId,
  });

  await page.getByRole("button", { name: "はじめに戻る" }).click();
  await expect(page).toHaveURL(/\/welcome$/);
  expect(await readAsAdmin(env, `users/${adminUid}`)).toMatchObject({
    currentGroupId: null,
  });
});
