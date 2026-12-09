import { expect, test } from "@playwright/test";
import {
  enlargeText,
  expectNoHorizontalScroll,
  expectNothingCutOff,
} from "./support/screens";
import { signInAsMember } from "./support/session";

// 下部タブはグループに所属している利用者の画面にだけある。
test.beforeEach(async ({ page }) => {
  await signInAsMember(page);
});

for (const width of [320, 375, 390, 414]) {
  test(`画面幅 ${String(width)}px・文字200%で、下部タブが欠けず横スクロールがない`, async ({
    page,
  }) => {
    await page.goto("/lists");
    await enlargeText(page, width);

    const tabs = page
      .getByRole("navigation", { name: "メイン" })
      .getByRole("link");
    await expect(tabs).toHaveText(["買い物", "定番", "設定"]);

    for (const tab of await tabs.all()) {
      const box = await tab.boundingBox();
      expect(box?.width).toBeGreaterThanOrEqual(48);
      expect(box?.height).toBeGreaterThanOrEqual(48);
      const clipped = await tab.evaluate((el) => {
        const label = el.querySelector(".tab-label");
        return !label || label.scrollWidth > label.clientWidth;
      });
      expect(clipped).toBe(false);
    }

    await expectNoHorizontalScroll(page);
  });
}

test("内容が短い画面でも、下部タブを画面の下端に出す", async ({ page }) => {
  await page.goto("/lists");
  await expect(page.getByText("利用中のリストなし")).toBeVisible();

  const bottom = await page
    .getByRole("navigation", { name: "メイン" })
    .evaluate((el) => el.getBoundingClientRect().bottom);
  expect(bottom).toBeCloseTo(page.viewportSize()?.height ?? 0, 0);
});

test("タブで画面を切り替え、選択中のタブを示す", async ({ page }) => {
  await page.goto("/lists");
  const nav = page.getByRole("navigation", { name: "メイン" });

  await nav.getByRole("link", { name: "定番" }).click();

  await expect(page).toHaveURL(/\/staples$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("定番");
  await expect(nav.getByRole("link", { name: "定番" })).toHaveAttribute(
    "aria-current",
    "page",
  );
});

// ほかの画面の試験で確かめていない画面と、データが届いてから出る表示。
const SCREENS = [
  ["/staples", "購入先なし"],
  ["/settings", "1/2人"],
  ["/settings/members", "1/2人"],
  ["/settings/data", "データの取り扱い"],
  ["/settings/account/delete", "先にグループの削除が必要です"],
  ["/settings/group/delete", "リスト 0件（履歴を含む）"],
] as const;

for (const width of [320, 375, 390, 414]) {
  test(`AC-N04 画面幅 ${String(width)}px・文字200%で、定番・設定・メンバー・データの取り扱い・削除の画面に横スクロールがなく、文言と押せる領域が欠けない`, async ({
    page,
  }) => {
    for (const [path, loaded] of SCREENS) {
      await page.goto(path);
      await expect(page).toHaveURL(new RegExp(`${path}$`));
      await expect(page.getByText(loaded).first()).toBeVisible();
      await enlargeText(page, width);
      await expectNoHorizontalScroll(page);
      await expectNothingCutOff(page);
    }
  });
}
