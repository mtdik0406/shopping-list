import type { RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { expect, test } from "@playwright/test";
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
import { randomAutoId, userPath } from "../support/firestore/paths";
import {
  createGroup,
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

test("AC-01・02 初めてログインし、呼び名を決めてグループを作成すると、管理者として使い始められる", async ({
  page,
  browser,
}) => {
  const account = newAccount();
  await openApp(page);
  await expect(page).toHaveTitle("買い物リスト");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "買い物リスト",
  );
  await signIn(page, account);

  await expect(page).toHaveURL(/\/welcome$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("はじめに");
  await expect(page.getByLabel("呼び名")).toHaveValue(account.displayName);
  const adminUid = await createGroup(page, account, ` ${account.displayName} `);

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

  // 呼び名を設定した管理者として、招待できる（招待は管理者だけ。FR-007）。
  await page.goto("/settings");
  await expect(page.getByRole("button", { name: /^呼び名/ })).toContainText(
    account.displayName,
  );
  await page.getByRole("button", { name: /^メンバー/ }).click();
  await expect(page.getByLabel("宛先のメールアドレス")).toBeVisible();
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
  const adminUid = await createGroup(page, account);
  expect(
    (await listAsAdmin(env, "groups")).filter((g) => g.adminUid === adminUid),
  ).toHaveLength(1);
});

test("AC-24 除外を検知すると「グループから外れました」を出し、［はじめに戻る］で所属の印を消す（ADR 0010）", async ({
  page,
}) => {
  const account = newAccount();
  await openApp(page);
  await signIn(page, account);
  const adminUid = await createGroup(page, account);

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
  await page.evaluate((uid) => {
    localStorage.setItem(`shopping-list:saved-lists:${uid}`, "[]");
  }, adminUid);
  await page.reload();
  await expect(page).toHaveURL(/\/removed$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "グループから外れました",
  );
  // 端末に残したグループの内容（操作記録・保存済みの印）は、外れた画面を出す前に消す（ui.md S-35）。
  expect(
    await page.evaluate(() =>
      Object.keys(localStorage).filter((key) =>
        key.startsWith("shopping-list:"),
      ),
    ),
  ).toEqual([]);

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
  const adminUid = await createGroup(page, account);
  const groupId = (await readAsAdmin(env, userPath(adminUid)))
    ?.currentGroupId as string;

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
