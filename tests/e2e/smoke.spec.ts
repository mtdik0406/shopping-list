import { expect, test } from "@playwright/test";

test("トップページを表示できる", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("買い物リスト");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "買い物リスト",
  );
});
