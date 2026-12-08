import { expect, test } from "@playwright/test";
import { enlargeText, expectNoHorizontalScroll } from "./support/screens";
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
