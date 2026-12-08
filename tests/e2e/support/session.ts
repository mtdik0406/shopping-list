// アプリの E2E で、Auth Emulator を通ってログインする操作。
import { type Browser, expect, type Page } from "@playwright/test";
import { demoProjectId } from "../../support/env";
import { allowedCreatorPath } from "../../support/firestore/paths";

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

export async function openApp(page: Page, path = "/") {
  // Auth Emulator のログインの画面が読み込む外部の CSS・フォントは、試験に要らない。
  await page.route(
    /^https:\/\/(unpkg\.com|fonts\.googleapis\.com|fonts\.gstatic\.com)\//,
    (route) => route.abort(),
  );
  await page.goto(path);
}

/** 別の端末（ブラウザのコンテキスト）で操作し、終えたら閉じる。 */
export async function inNewDevice(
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

function emulatorHost(name: string): string {
  const host = process.env[name];
  if (!host)
    throw new Error(
      `${name} がない（scripts/with-emulator.mjs の中で実行する）`,
    );
  return host;
}

/** Emulator の管理者として呼ぶ。Rules を通らない。 */
async function asOwner(url: string, method: string, body: unknown) {
  const response = await fetch(url, {
    method,
    headers: {
      Authorization: "Bearer owner",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!response.ok)
    throw new Error(`${method} ${url}: ${String(response.status)}`);
  return (await response.json()) as unknown;
}

/** Auth Emulator にあるアカウントの UID。なければ undefined。 */
export async function lookUpAccount(
  account: Account,
): Promise<string | undefined> {
  const found = (await asOwner(
    `http://${emulatorHost("FIREBASE_AUTH_EMULATOR_HOST")}/identitytoolkit.googleapis.com/v1/projects/${demoProjectId()}/accounts:lookup`,
    "POST",
    { email: [account.email] },
  )) as { users?: { localId: string }[] };
  return found.users?.[0]?.localId;
}

/** ログインした後に、利用者がコンソールで行う許可リストへの登録の代わりをする。UID を返す。 */
async function allowCreator(account: Account) {
  const projectId = demoProjectId();
  const uid = await lookUpAccount(account);
  if (!uid) throw new Error(`アカウントがない: ${account.email}`);
  await asOwner(
    `http://${emulatorHost("FIRESTORE_EMULATOR_HOST")}/v1/projects/${projectId}/databases/(default)/documents/${allowedCreatorPath(uid)}`,
    "PATCH",
    { fields: {} },
  );
  return uid;
}

/** 許可リストに載せてから、S-02 でグループを作成する。作成者の UID を返す。 */
export async function createGroup(
  page: Page,
  account: Account,
  nickname = account.displayName,
) {
  await expect(page).toHaveURL(/\/welcome$/);
  const uid = await allowCreator(account);
  await page.getByLabel("呼び名").fill(nickname);
  await page.getByRole("button", { name: "グループを作成" }).click();
  await expect(page).toHaveURL(/\/lists$/);
  return uid;
}

/** 新しいアカウントでログインし、グループを作って所属中の画面を開く。 */
export async function signInAsMember(page: Page, account = newAccount()) {
  await openApp(page);
  await signIn(page, account);
  const uid = await createGroup(page, account);
  return { account, uid };
}
