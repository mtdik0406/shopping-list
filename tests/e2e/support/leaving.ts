// アプリの E2E で、画面からグループを抜ける・削除する操作。
import { expect, type Page } from "@playwright/test";

/** 設定からメンバーの画面（S-31）を開く。 */
export async function openMembers(page: Page) {
  await page.goto("/settings");
  await page.getByRole("button", { name: /^メンバー/ }).click();
  await expect(page).toHaveURL(/\/settings\/members$/);
}

/** 一般メンバーが確認してグループを抜け、はじめにへ戻るのを待つ。メンバーの画面を開いていなければ開く。 */
export async function leaveGroup(page: Page) {
  if (!/\/settings\/members$/.test(page.url())) await openMembers(page);
  await page.getByRole("button", { name: "グループから抜ける" }).click();
  await page
    .getByRole("dialog", { name: "グループから抜けますか" })
    .getByRole("button", { name: "抜ける" })
    .click();
  await expect(page).toHaveURL(/\/welcome$/);
}

/** 管理者が S-33 で確認してグループを削除し、はじめにへ戻るのを待つ。S-33 を開いていなければ開く。 */
export async function deleteGroup(page: Page) {
  if (!/\/settings\/group\/delete$/.test(page.url()))
    await page.goto("/settings/group/delete");
  await page.getByLabel("元に戻せないことを確認").check();
  await page.getByRole("button", { name: "グループを削除" }).click();
  await expect(page).toHaveURL(/\/welcome$/);
}
