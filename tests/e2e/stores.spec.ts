import type { RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { expect, type Page, test } from "@playwright/test";
import {
  createEnv,
  listAsAdmin,
  readAsAdmin,
  setAsAdmin,
} from "../support/env";
import {
  listDoc,
  stapleDoc,
  storeDoc,
  storeNameDoc,
} from "../support/firestore/documents";
import { sha256Hex } from "../support/firestore/hash";
import { paths, randomAutoId } from "../support/firestore/paths";
import { findGroupByAdminNickname } from "./support/groups";
import { signInAsMember } from "./support/session";

let env: RulesTestEnvironment;

test.beforeAll(async () => {
  env = await createEnv();
});

test.afterAll(async () => {
  await env.cleanup();
});

async function signInToGroup(page: Page) {
  const account = await signInAsMember(page);
  const { group } = await findGroupByAdminNickname(env, account.displayName);
  return paths(group.id as string);
}

async function seedStore(p: ReturnType<typeof paths>, name: string) {
  const id = randomAutoId();
  await setAsAdmin(env, p.store(id), storeDoc(name));
  await setAsAdmin(env, p.storeName(await sha256Hex(name)), storeNameDoc(id));
  return id;
}

function rows(page: Page) {
  return page.getByRole("main").getByRole("listitem");
}

function addButton(page: Page) {
  return page.getByRole("button", { name: "購入先", exact: true });
}

test("AC-06 購入先を追加・名称変更・アイコン変更し、未使用なら削除できる", async ({
  page,
}) => {
  const p = await signInToGroup(page);
  await page.goto("/settings/stores");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("購入先");
  await expect(page.getByText("購入先なし")).toBeVisible();

  await addButton(page).click();
  const sheet = page.getByRole("dialog", { name: "購入先を追加" });
  await sheet.getByLabel("名前").fill(" ホームセンター ");
  await sheet.getByRole("button", { name: "工具" }).click();
  await sheet.getByRole("button", { name: "追加", exact: true }).click();
  await expect(sheet).toBeHidden();
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toContainText("ホームセンター");
  await expect(rows(page).first()).toContainText("未使用");
  await expect(
    rows(page).first().getByRole("img", { name: "工具" }),
  ).toBeVisible();

  // 前後の空白を除いて同じ名前は登録できない（FR-011）。
  await addButton(page).click();
  await sheet.getByLabel("名前").fill("ホームセンター　");
  await expect(sheet.getByText("同じ名前の購入先があります")).toBeVisible();
  await expect(
    sheet.getByRole("button", { name: "追加", exact: true }),
  ).toHaveAttribute("aria-disabled", "true");
  await sheet.getByRole("button", { name: "閉じる" }).click();

  await rows(page).first().getByRole("button").click();
  const edit = page.getByRole("dialog", { name: "購入先を編集" });
  await expect(edit.getByLabel("名前")).toHaveValue("ホームセンター");
  await edit.getByLabel("名前").fill("DIY");
  await edit.getByRole("button", { name: "魚" }).click();
  await edit.getByRole("button", { name: "保存", exact: true }).click();
  await expect(edit).toBeHidden();
  await expect(rows(page).first()).toContainText("DIY");
  await expect(
    rows(page).first().getByRole("img", { name: "魚" }),
  ).toBeVisible();

  const [store] = await listAsAdmin(env, p.stores);
  expect(store).toMatchObject({ name: "DIY", iconKey: "fish", revision: 0 });
  expect(await listAsAdmin(env, `${p.group}/storeNames`)).toEqual([
    { id: await sha256Hex("DIY"), storeId: store.id },
  ]);

  await rows(page).first().getByRole("button").click();
  await edit.getByRole("button", { name: "購入先を削除" }).click();
  const confirm = page.getByRole("dialog", { name: "『DIY』を削除しますか" });
  await confirm.getByRole("button", { name: "削除する" }).click();
  await expect(page.getByText("購入先なし")).toBeVisible();
  expect(await listAsAdmin(env, p.stores)).toEqual([]);
  expect(await listAsAdmin(env, `${p.group}/storeNames`)).toEqual([]);
});

test("AC-06 利用中・終了済みのリストと定番から参照される購入先は、使用中で削除できない（FR-012）", async ({
  page,
}) => {
  const p = await signInToGroup(page);
  const active = await seedStore(p, "スーパー");
  const closed = await seedStore(p, "パン屋");
  const staple = await seedStore(p, "ドラッグストア");
  await seedStore(p, "本屋");
  await setAsAdmin(env, p.list(randomAutoId()), listDoc("L1", active));
  await setAsAdmin(env, p.list(randomAutoId()), {
    ...listDoc("L2", closed),
    status: "closed",
    storeNameAtClose: "パン屋",
  });
  await setAsAdmin(
    env,
    p.staple(randomAutoId()),
    stapleDoc({ storeId: staple, name: "目薬", nameKey: "目薬", usualQty: 1 }),
  );

  await page.goto("/settings/stores");
  for (const [name, usage] of [
    ["スーパー", "使用中"],
    ["パン屋", "使用中"],
    ["ドラッグストア", "使用中"],
    ["本屋", "未使用"],
  ])
    await expect(rows(page).filter({ hasText: name })).toContainText(usage);

  for (const name of ["スーパー", "パン屋", "ドラッグストア"]) {
    await rows(page).filter({ hasText: name }).getByRole("button").click();
    const edit = page.getByRole("dialog", { name: "購入先を編集" });
    const remove = edit.getByRole("button", { name: "購入先を削除" });
    await expect(remove).toHaveAttribute("aria-disabled", "true");
    // 押せない理由を出すため、aria-disabled のボタンも押下を受ける（ui.md 第7章）。
    await remove.click({ force: true });
    await expect(edit.getByText("使用中のため削除できません")).toBeVisible();
    await expect(
      page.getByRole("dialog", { name: /を削除しますか$/ }),
    ).toBeHidden();
    await edit.getByRole("button", { name: "閉じる" }).click();
  }
  expect(await listAsAdmin(env, p.stores)).toHaveLength(4);
});

test("AC-06 表示の後に参照が作られても、削除は参照を見て拒否する（FR-012）", async ({
  page,
}) => {
  const p = await signInToGroup(page);
  const id = await seedStore(p, "スーパー");
  await page.goto("/settings/stores");
  await expect(rows(page).first()).toContainText("未使用");

  await rows(page).first().getByRole("button").click();
  const edit = page.getByRole("dialog", { name: "購入先を編集" });
  // 確認を開いた後に、相手がこの購入先の定番を登録した。
  await edit.getByRole("button", { name: "購入先を削除" }).click();
  await setAsAdmin(
    env,
    p.staple(randomAutoId()),
    stapleDoc({ storeId: id, name: "卵", nameKey: "卵", usualQty: 1 }),
  );
  await page
    .getByRole("dialog", { name: "『スーパー』を削除しますか" })
    .getByRole("button", { name: "削除する" })
    .click();
  await expect(edit.getByText("使用中のため削除できません")).toBeVisible();
  expect(await readAsAdmin(env, p.store(id))).toBeDefined();
});

test("オフラインでは購入先を追加・編集・保存せず、オンラインが要ることを示す", async ({
  page,
  context,
}) => {
  test.setTimeout(90_000);
  const OFFLINE = "オフラインのため使えません";
  const p = await signInToGroup(page);
  const id = await seedStore(p, "スーパー");
  await page.goto("/settings/stores");
  await expect(rows(page).first()).toContainText("未使用");

  // ブラウザがオフラインと判定している間は、灰色にして試みない。
  await context.setOffline(true);
  await expect(addButton(page)).toHaveAttribute("aria-disabled", "true");
  await addButton(page).click({ force: true });
  await expect(page.getByText(OFFLINE)).toBeVisible();
  await expect(page.getByRole("dialog", { name: "購入先を追加" })).toHaveCount(
    0,
  );
  await expect(page.getByText(OFFLINE)).toBeHidden();
  await rows(page).first().getByRole("button").click();
  await expect(page.getByText(OFFLINE)).toBeVisible();
  await expect(page.getByRole("dialog", { name: "購入先を編集" })).toHaveCount(
    0,
  );
  await context.setOffline(false);
  await expect(page.getByText(OFFLINE)).toBeHidden();

  // オンラインと判定していても Emulator に通じないときは、試みて失敗した後に同じ表示にする（ADR 0016）。
  await rows(page).first().getByRole("button").click();
  const edit = page.getByRole("dialog", { name: "購入先を編集" });
  await edit.getByLabel("名前").fill("DIY");
  await context.route(
    `http://${process.env.FIRESTORE_EMULATOR_HOST ?? ""}/**`,
    (route) => route.abort("internetdisconnected"),
  );
  await edit.getByRole("button", { name: "保存", exact: true }).click();
  await expect(edit.getByText(OFFLINE)).toBeVisible({ timeout: 30_000 });
  await expect(edit).toBeVisible();
  await context.unrouteAll({ behavior: "ignoreErrors" });
  expect(await readAsAdmin(env, p.store(id))).toMatchObject({
    name: "スーパー",
  });
});

test("設定の購入先の行に件数を出し、押すと購入先の画面を開く", async ({
  page,
}) => {
  const p = await signInToGroup(page);
  await seedStore(p, "スーパー");
  await seedStore(p, "パン屋");
  await page.goto("/settings");
  const row = page.getByRole("button", { name: /^購入先/ });
  await expect(row).toContainText("2件");
  await row.click();
  await expect(page).toHaveURL(/\/settings\/stores$/);
  await expect(rows(page)).toHaveCount(2);
});

test("F1 購入先がなければ、リストの作成のシートで追加して選び、そのまま作成できる", async ({
  page,
}) => {
  const p = await signInToGroup(page);
  await page.getByRole("button", { name: "リスト", exact: true }).click();
  const create = page.getByRole("dialog", { name: "リストを作成" });
  await create.getByRole("button", { name: "＋ 購入先" }).click();

  const add = page.getByRole("dialog", { name: "購入先を追加" });
  await add.getByLabel("名前").fill("スーパー");
  await add.getByRole("button", { name: "カート" }).click();
  await add.getByRole("button", { name: "追加", exact: true }).click();
  await expect(add).toBeHidden();
  await expect(
    create.getByRole("button", { name: "スーパー" }),
  ).toHaveAttribute("aria-pressed", "true");

  await create.getByRole("button", { name: "リストを作成" }).click();
  await expect(page).toHaveURL(/\/lists\/[A-Za-z0-9]{20}$/);
  await expect(page.getByRole("main")).toContainText("スーパー");
  const [store] = await listAsAdmin(env, p.stores);
  expect(store).toMatchObject({
    name: "スーパー",
    iconKey: "cart",
    revision: 1,
  });
});

// AC-N04：ブラウザの文字サイズを200%にした状態は、ルートの文字の大きさを200%にして再現する（rem が追従する）。
for (const width of [320, 375, 390, 414]) {
  test(`画面幅 ${String(width)}px・文字200%で、購入先の一覧と編集のシートに横スクロールがない`, async ({
    page,
  }) => {
    const p = await signInToGroup(page);
    await seedStore(p, "あ".repeat(50));
    await page.goto("/settings/stores");
    await page.setViewportSize({ width, height: 700 });
    await page.addStyleTag({ content: "html { font-size: 200%; }" });
    const overflows = () =>
      page.evaluate(() =>
        [
          document.documentElement,
          ...document.querySelectorAll("dialog[open]"),
        ].some((el) => el.scrollWidth > el.clientWidth),
      );

    await expect(rows(page)).toHaveCount(1);
    expect(await overflows()).toBe(false);

    await rows(page).first().getByRole("button").click();
    const icon = page
      .getByRole("dialog", { name: "購入先を編集" })
      .getByRole("button", { name: "本" });
    const box = await icon.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(48);
    expect(box?.height).toBeGreaterThanOrEqual(48);
    expect(await overflows()).toBe(false);
  });
}
