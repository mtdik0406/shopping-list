import type { RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { createEnv } from "../support/env";
import { signUp } from "./support/groups";
import { seedList } from "./support/lists";
import { seedStaples } from "./support/staples";

// 実機は validation.md P03-10。デスクトップのブラウザはキーボードを出さないので、
// visualViewport を差し替えて、キーボードで見えている範囲が縮んだ・ずれたときの配置を確かめる。実機の確認は #198。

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
});

/** 商品20件と、候補が折り返す数の定番を置いたリストを開く。全部購入済みにすると「買い物を終える」が入力欄の上に出る。 */
async function setUp(page: Page, { purchased = false, count = 20 } = {}) {
  const { uid, groupId } = await signUp(env, page);
  const items = Array.from({ length: count }, (_, i) => ({
    name: `商品${String(i + 1)}`,
    assigneeUid: uid,
    purchased,
  }));
  const { listId, storeId } = await seedList(env, groupId, items);
  await seedStaples(
    env,
    groupId,
    Array.from({ length: 12 }, (_, i) => ({
      storeId,
      name: `定番${String(i + 1)}`,
      usualQty: 1,
    })),
  );
  await page.goto(`/lists/${listId}`);
  await expect(page.getByRole("main").getByRole("listitem")).toHaveCount(count);
}

const input = (page: Page) => page.getByRole("textbox", { name: "商品を追加" });
const send = (page: Page) =>
  page.getByRole("button", { name: "追加", exact: true });
const panel = (page: Page) =>
  page.getByRole("region", { name: "スーパーの定番" });

async function box(locator: Locator) {
  const rect = await locator.boundingBox();
  if (!rect) throw new Error("表示されていない");
  return { top: rect.y, bottom: rect.y + rect.height };
}

async function setVisualViewport(page: Page, height: number, offsetTop = 0) {
  await page.evaluate(
    ([h, top]) => {
      window.setVisualViewport(h, top);
    },
    [height, offsetTop] as const,
  );
}

/** 部品が、見えている範囲（offsetTop から offsetTop + height）に収まる。 */
async function expectWithin(
  targets: readonly Locator[],
  height: number,
  offsetTop: number,
) {
  for (const target of targets) {
    await expect
      .poll(async () => (await box(target)).bottom)
      .toBeLessThanOrEqual(offsetTop + height);
    expect((await box(target)).top).toBeGreaterThanOrEqual(offsetTop);
  }
}

test.describe("縦向き", () => {
  // 候補が折り返して、パネルが最大の高さになる幅にする。
  test.use({ viewport: { width: 375, height: 667 } });

  // 387 = 667 - 280：入力欄を見せるために、見えている範囲を画面の下端まで動かしたとき。
  for (const offsetTop of [0, 120, 387]) {
    test(`キーボードで見えている範囲が縮むと（offsetTop ${String(offsetTop)}）、入力欄と候補をその中に置く`, async ({
      page,
    }) => {
      await setUp(page);
      await input(page).click();
      await expect(panel(page)).toBeVisible();

      await setVisualViewport(page, 280, offsetTop);

      await expectWithin(
        [input(page), send(page), panel(page)],
        280,
        offsetTop,
      );
    });
  }

  // #227：品目が少なく、iOS が入力欄を見せるために見えている範囲を画面の下端まで動かしたとき。
  test("見えている範囲が画面の下へ動いても、見出しと品目を入力欄の上に表示する", async ({
    page,
  }) => {
    await setUp(page, { count: 3 });
    await input(page).click();

    await setVisualViewport(page, 280, 387);

    await expectWithin(
      [
        page.getByRole("group", { name: "担当で絞り込み" }),
        page.getByRole("main").getByRole("listitem").first(),
        input(page),
        send(page),
      ],
      280,
      387,
    );
  });

  test("キーボードを閉じると、品目のスクロールの位置を入力欄を使う前に戻す", async ({
    page,
  }) => {
    await setUp(page);
    const item = page.getByText("商品15", { exact: true });
    await item.evaluate((el) => {
      el.scrollIntoView({ block: "center" });
    });
    const before = await box(item);

    await input(page).click();
    await setVisualViewport(page, 280, 387);
    // 画面全体を見えている範囲に重ねたので、担当のタブがその上端に出る。
    await expectWithin(
      [page.getByRole("group", { name: "担当で絞り込み" })],
      280,
      387,
    );
    await input(page).blur();
    await setVisualViewport(page, 667);

    await expect
      .poll(async () => (await box(item)).top)
      .toBeCloseTo(before.top, 0);
  });

  test("キーボードを閉じると、入力欄を画面の下端に戻す", async ({ page }) => {
    await setUp(page);
    const { bottom } = await box(input(page));
    await input(page).click();
    await setVisualViewport(page, 280);
    await expect
      .poll(async () => (await box(input(page))).bottom)
      .toBeLessThanOrEqual(280);

    await setVisualViewport(page, 667);

    await expect
      .poll(async () => (await box(input(page))).bottom)
      .toBeCloseTo(bottom, 0);
  });

  test("入力欄を使っていなければ、見えている範囲が縮んでも持ち上げない", async ({
    page,
  }) => {
    await setUp(page);
    const { bottom } = await box(input(page));

    await setVisualViewport(page, 280);
    // 持ち上げる条件のうち、見えている範囲が縮んだことは画面に届いている。
    await expect
      .poll(() =>
        input(page).evaluate((el) =>
          getComputedStyle(el).getPropertyValue("--visible-height"),
        ),
      )
      .toBe("280px");

    expect((await box(input(page))).bottom).toBeCloseTo(bottom, 0);
  });
});

test.describe("横向き", () => {
  test.use({ viewport: { width: 667, height: 375 } });

  test("「買い物を終える」が入力欄の上にあっても、候補パネルを縮めてフッター全体を見えている範囲に置く", async ({
    page,
  }) => {
    await setUp(page, { purchased: true });
    const finish = page.getByRole("button", { name: "買い物を終える" });
    await input(page).click();
    await expect(panel(page)).toBeVisible();
    await expect(finish).toBeVisible();

    await setVisualViewport(page, 200);

    await expectWithin([finish, panel(page), input(page), send(page)], 200, 0);
  });

  test("候補パネルを縮めても足りないときは、入力欄を見えている範囲に残す", async ({
    page,
  }) => {
    await setUp(page, { purchased: true });
    await input(page).click();
    await expect(panel(page)).toBeVisible();

    await setVisualViewport(page, 120);

    await expectWithin([input(page), send(page)], 120, 0);
  });
});
