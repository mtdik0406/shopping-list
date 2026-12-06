import type { RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { Timestamp } from "firebase/firestore";
import {
  createEnv,
  deleteAsAdmin,
  listAsAdmin,
  mergeAsAdmin,
  readAsAdmin,
  setAsAdmin,
} from "../support/env";
import { groupDoc } from "../support/firestore/documents";
import { randomAutoId } from "../support/firestore/paths";
import { findGroupByAdminNickname } from "./support/groups";
import { createGroup, newAccount, openApp, signIn } from "./support/session";

let env: RulesTestEnvironment;

test.beforeAll(async () => {
  env = await createEnv();
});

test.afterAll(async () => {
  await env.cleanup();
});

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
  await createGroup(page, account, ` ${account.displayName} `);

  const { group, member, adminUid } = await findGroupByAdminNickname(
    env,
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

test("許可リストにいない利用者はグループを作成できず、招待を受けるよう示される", async ({
  page,
}) => {
  const account = newAccount();
  await openApp(page);
  await signIn(page, account);
  await expect(page).toHaveURL(/\/welcome$/);
  await page.getByRole("button", { name: "グループを作成" }).click();
  const banner = page.getByText("このアカウントではグループを作成できません");
  await expect(banner).toBeVisible();
  await expect(page.getByText("招待を受けて参加してください")).toBeVisible();
  await expect(page).toHaveURL(/\/welcome$/);
  await expect(page.getByRole("alert")).toHaveCount(0);

  // 登録の後は、同じ画面から作成でき、拒否された作成は何も残していない。
  await createGroup(page, account);
  const { adminUid } = await findGroupByAdminNickname(env, account.displayName);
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
  const lengthError = page.getByText("20文字以内（いま21文字）");
  await expect(lengthError).toBeVisible();
  await expect(create).toHaveAttribute("aria-disabled", "true");

  await page.getByLabel("呼び名").fill(" \u3000");
  await expect(create).toHaveAttribute("aria-disabled", "true");

  await page.getByLabel("呼び名").fill(` ${"い".repeat(20)} `);
  await expect(lengthError).toHaveCount(0);
  await expect(create).not.toHaveAttribute("aria-disabled");
});

test("AC-24 除外を検知すると「グループから外れました」を出し、［はじめに戻る］で所属の印を消す（ADR 0010）", async ({
  page,
}) => {
  const account = newAccount();
  await openApp(page);
  await signIn(page, account);
  await createGroup(page, account);
  const { adminUid } = await findGroupByAdminNickname(env, account.displayName);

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

test("AC-24 所属の印が指すグループがなくなっていても、［はじめに戻る］で印を消してはじめに進む", async ({
  page,
}) => {
  const account = newAccount();
  await openApp(page);
  await signIn(page, account);
  await createGroup(page, account);
  const { group, adminUid } = await findGroupByAdminNickname(
    env,
    account.displayName,
  );
  const groupId = group.id as string;

  // グループの削除が終わった後と同じく、印だけが残る。
  await deleteAsAdmin(env, `groups/${groupId}/members/${adminUid}`);
  await deleteAsAdmin(env, `groups/${groupId}`);
  expect(await readAsAdmin(env, `users/${adminUid}`)).toMatchObject({
    currentGroupId: groupId,
  });
  await page.reload();
  await expect(page).toHaveURL(/\/removed$/);

  await page.getByRole("button", { name: "はじめに戻る" }).click();
  await expect(page).toHaveURL(/\/welcome$/);
  expect(await readAsAdmin(env, `users/${adminUid}`)).toMatchObject({
    currentGroupId: null,
  });
});
