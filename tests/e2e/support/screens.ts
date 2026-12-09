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

/**
 * AC-N04：文言と押せる領域が欠けない。はみ出しを隠す要素で中身が切れていないことと、
 * 押せる要素が画面の幅に収まり、押せる領域（ui.md 第1章、48×48px以上）を持つことを確かめる。
 */
export async function expectNothingCutOff(page: Page) {
  const problems = await page.evaluate(() => {
    const found: string[] = [];
    const describe = (el: Element) =>
      `${el.tagName.toLowerCase()}「${(el.getAttribute("aria-label") ?? el.textContent).trim().slice(0, 20)}」`;
    const shown = (el: Element) => {
      const style = getComputedStyle(el);
      const box = el.getBoundingClientRect();
      // 読み上げ専用の要素は 1px に縮めて隠すので除く。
      return style.visibility !== "hidden" && box.width > 1 && box.height > 1;
    };
    const hides = (value: string) => value === "hidden" || value === "clip";
    for (const el of document.querySelectorAll("body *")) {
      if (!shown(el)) continue;
      const style = getComputedStyle(el);
      if (
        (hides(style.overflowX) && el.scrollWidth > el.clientWidth + 1) ||
        (hides(style.overflowY) && el.scrollHeight > el.clientHeight + 1)
      )
        found.push(`切れている：${describe(el)}`);
    }
    const width = document.documentElement.clientWidth;
    for (const el of document.querySelectorAll(
      "button, a[href], input, select, textarea, [role=button]",
    )) {
      if (!shown(el)) continue;
      // ラベルを持つチェックボックスは、ラベルも押せる領域になる。
      const label = el instanceof HTMLInputElement ? el.labels?.[0] : undefined;
      const box = (label ?? el).getBoundingClientRect();
      if (box.left < -0.5 || box.right > width + 0.5)
        found.push(`画面の外：${describe(el)}`);
      if (box.width < 48 || box.height < 48)
        found.push(
          `小さい：${describe(el)} ${String(Math.round(box.width))}×${String(Math.round(box.height))}`,
        );
    }
    return found;
  });
  expect(problems).toEqual([]);
}
