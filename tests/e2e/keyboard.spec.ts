import type { RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { createEnv, setAsAdmin } from "../support/env";
import { stapleDoc } from "../support/firestore/documents";
import { sha256Hex } from "../support/firestore/hash";
import { paths } from "../support/firestore/paths";
import { signUp } from "./support/groups";
import { seedList } from "./support/lists";

// ui.md 第10章「iPhoneのキーボード」。デスクトップのブラウザはキーボードを出さないので、
// visualViewport を差し替えて、キーボードで見えている範囲が縮んだ・ずれたときの配置を確かめる。実機の確認は #198。

// 候補が折り返して、パネルが最大の高さになる幅にする。
test.use({ viewport: { width: 375, height: 667 } });

let env: RulesTestEnvironment;

test.beforeAll(async () => {
  env = await createEnv();
});

test.afterAll(async () => {
  await env.cleanup();
});

declare global {
  interface Window {
    setVisualViewport: (height: number, offsetTop: number) => void;
  }
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const fake = new EventTarget() as EventTarget & {
      height: number;
      offsetTop: number;
      offsetLeft: number;
      width: number;
      scale: number;
    };
    Object.assign(fake, {
      height: window.innerHeight,
      offsetTop: 0,
      offsetLeft: 0,
      width: window.innerWidth,
      scale: 1,
    });
    Object.defineProperty(window, "visualViewport", {
      value: fake,
      configurable: true,
    });
    window.setVisualViewport = (height, offsetTop) => {
      fake.height = height;
      fake.offsetTop = offsetTop;
      fake.dispatchEvent(new Event("resize"));
      fake.dispatchEvent(new Event("scroll"));
    };
  });

  const { uid, groupId } = await signUp(env, page);
  const items = Array.from({ length: 20 }, (_, i) => ({
    name: `商品${String(i + 1)}`,
    assigneeUid: uid,
  }));
  const { listId, storeId } = await seedList(env, groupId, items);
  const p = paths(groupId);
  for (let i = 1; i <= 12; i++) {
    const name = `定番${String(i)}`;
    await setAsAdmin(
      env,
      p.staple(await sha256Hex(`${storeId}/${name}`)),
      stapleDoc({ storeId, name, nameKey: name, usualQty: 1 }),
    );
  }
  await page.goto(`/lists/${listId}`);
  await expect(page.getByRole("main").getByRole("listitem")).toHaveCount(20);
});

const input = (page: Page) => page.getByRole("textbox", { name: "商品を追加" });
const panel = (page: Page) =>
  page.getByRole("region", { name: "スーパーの定番" });

async function box(locator: Locator) {
  const rect = await locator.boundingBox();
  if (!rect) throw new Error("表示されていない");
  return { top: rect.y, bottom: rect.y + rect.height };
}

const footerBottom = (page: Page) =>
  page
    .locator("#app-footer-bar")
    .evaluate((el) => el.getBoundingClientRect().bottom);

/** 入力欄・↑・候補パネルが、見えている範囲（offsetTop から offsetTop + height）に収まる。 */
async function expectWithin(page: Page, height: number, offsetTop: number) {
  await expect
    .poll(async () => (await box(input(page))).bottom)
    .toBeLessThanOrEqual(offsetTop + height);
  for (const target of [
    input(page),
    page.getByRole("button", { name: "追加", exact: true }),
    panel(page),
  ]) {
    const { top, bottom } = await box(target);
    expect(top).toBeGreaterThanOrEqual(offsetTop);
    expect(bottom).toBeLessThanOrEqual(offsetTop + height);
  }
}

// 667 - 280：入力欄を見せるために、見えている範囲を画面の下端まで動かしたとき。
for (const offsetTop of [0, 120, 387]) {
  test(`キーボードで見えている範囲が縮むと（offsetTop ${String(offsetTop)}）、入力欄と候補をその中に置く`, async ({
    page,
  }) => {
    const layoutHeight = page.viewportSize()?.height ?? 0;
    await input(page).click();
    await expect(panel(page)).toBeVisible();

    const height = 280;
    await page.evaluate(
      ([h, top]) => {
        window.setVisualViewport(h, top);
      },
      [height, offsetTop] as const,
    );
    await expectWithin(page, height, offsetTop);

    // キーボードを閉じると、画面の下端に戻す。
    await page.evaluate((h) => {
      window.setVisualViewport(h, 0);
    }, layoutHeight);
    await expect.poll(() => footerBottom(page)).toBeCloseTo(layoutHeight, 0);
  });
}

test("入力欄を使っていなければ、見えている範囲が縮んでも持ち上げない", async ({
  page,
}) => {
  const layoutHeight = page.viewportSize()?.height ?? 0;
  await page.evaluate(async () => {
    window.setVisualViewport(320, 0);
    // 変化を描き終えるまで待つ。
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    );
  });

  expect(await footerBottom(page)).toBeCloseTo(layoutHeight, 0);
});
