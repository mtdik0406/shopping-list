// アプリの E2E で、Auth Emulator を通ってログインする操作。
import { expect, type Page } from "@playwright/test";

export interface Account {
  readonly email: string;
  readonly displayName: string;
}

/** 試験ごとに別の Google アカウント。表示名は呼び名の初期値になる。 */
export function newAccount(
  displayName = `利用者${crypto.randomUUID().slice(0, 8)}`,
) {
  return {
    email: `${crypto.randomUUID()}@example.com`,
    displayName,
  } satisfies Account;
}

export async function openApp(page: Page) {
  // Auth Emulator のログインの画面が読み込む外部の CSS・フォントは、試験に要らない。
  await page.route(
    /^https:\/\/(unpkg\.com|fonts\.googleapis\.com|fonts\.gstatic\.com)\//,
    (route) => route.abort(),
  );
  await page.goto("/");
}

/** S-01 から Auth Emulator の Google のログインの画面を通って戻る。 */
export async function signIn(page: Page, account: Account, existing = false) {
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

export async function createGroup(page: Page, nickname: string) {
  await expect(page).toHaveURL(/\/welcome$/);
  await page.getByLabel("呼び名").fill(nickname);
  await page.getByRole("button", { name: "グループを作成" }).click();
  await expect(page).toHaveURL(/\/lists$/);
}

/** 新しいアカウントでログインし、グループを作って所属中の画面を開く。 */
export async function signInAsMember(page: Page) {
  const account = newAccount();
  await openApp(page);
  await signIn(page, account);
  await createGroup(page, account.displayName);
  return account;
}
