// アプリの E2E で、複数の画面の試験が使う画面の操作と見た目の確認。
import { expect, type Page } from "@playwright/test";

/** 買い物の画面（S-12）の行の購入チェック。 */
export function check(page: Page, name: string) {
  return page.getByRole("button", { name: new RegExp(`^${name}、`) });
}

/** リストの画面の「…」（S-15）を開く。 */
export async function openMore(page: Page) {
  await page.getByRole("button", { name: "その他" }).click();
  return page.getByRole("dialog", { name: "その他" });
}

/**
 * AC-N04：ブラウザの文字サイズを200%にした状態は、ルートの文字の大きさを200%にして再現する（rem が追従する）。
 */
export async function enlargeText(page: Page, width: number) {
  await page.setViewportSize({ width, height: 700 });
  await page.addStyleTag({ content: "html { font-size: 200%; }" });
}

/** 画面と開いているシートに横スクロールがない。 */
export async function expectNoHorizontalScroll(page: Page) {
  expect(
    await page.evaluate(() =>
      [
        document.documentElement,
        ...document.querySelectorAll("dialog[open]"),
      ].some((el) => el.scrollWidth > el.clientWidth),
    ),
  ).toBe(false);
}
