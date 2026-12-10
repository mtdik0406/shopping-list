import type { RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { expect, type Page, test } from "@playwright/test";
import { Timestamp } from "firebase/firestore";
import {
  createEnv,
  mergeAsAdmin,
  readAsAdmin,
  setAsAdmin,
} from "../support/env";
import {
  itemDoc,
  listDoc,
  memberDoc,
  storeDoc,
} from "../support/firestore/documents";
import { sha256Hex } from "../support/firestore/hash";
import { paths, randomAutoId } from "../support/firestore/paths";
import { signUp } from "./support/groups";
import { seedList } from "./support/lists";
import { seedStaples } from "./support/staples";

let env: RulesTestEnvironment;

test.beforeAll(async () => {
  env = await createEnv();
});

test.afterAll(async () => {
  await env.cleanup();
});

const PARTNER_UID = "partnerUid";
const PARTNER = "花子";

/**
 * 相手のいるグループに、スーパーの空のリストと、スーパー・ドラッグストアの定番を置く。
 * 相手は呼び名を表示するためだけのメンバーで、ログインしない。
 */
async function setUp(page: Page) {
  const { uid: adminUid, groupId } = await signUp(env, page);
  const p = paths(groupId);
  await mergeAsAdmin(env, p.group, { memberUids: [adminUid, PARTNER_UID] });
  await setAsAdmin(
    env,
    p.member(PARTNER_UID),
    memberDoc(PARTNER_UID, PARTNER, randomAutoId()),
  );
  const store = randomAutoId();
  const drugstore = randomAutoId();
  const listId = randomAutoId();
  await setAsAdmin(env, p.store(store), storeDoc("スーパー"));
  await setAsAdmin(env, p.store(drugstore), storeDoc("ドラッグストア"));
  await seedStaples(env, groupId, [
    { storeId: store, name: "牛乳", usualQty: 2 },
    { storeId: store, name: "納豆", usualQty: 1 },
    { storeId: drugstore, name: "シャンプー", usualQty: 1 },
  ]);
  await setAsAdmin(env, p.list(listId), listDoc("11月23日（月）", store));
  await page.goto(`/lists/${listId}`);
  await expect(page.getByText("商品なし")).toBeVisible();
  return {
    uid: adminUid,
    listId,
    store,
    paths: p,
    itemPath: async (name: string) => p.item(listId, await sha256Hex(name)),
    item: async (name: string) =>
      readAsAdmin(env, p.item(listId, await sha256Hex(name))),
  };
}

const input = (page: Page) => page.getByRole("textbox", { name: "商品を追加" });
/** 商品の行。行の文字は商品名から始まる。 */
const rows = (page: Page) => page.getByRole("main").getByRole("listitem");
const named = (...names: string[]) =>
  names.map((name) => new RegExp(`^${name}`));

async function type(page: Page, name: string) {
  await input(page).fill(name);
  await input(page).press("Enter");
}

test("AC-08・13 定番の候補と入力欄から追加し、同じ商品は合算して取り消せる", async ({
  page,
}) => {
  const s = await setUp(page);

  // 候補はリストの購入先の定番で、いつもの数量を示す（FR-015）。
  await input(page).click();
  const panel = page.getByRole("region", { name: "スーパーの定番" });
  await expect(
    panel.getByRole("button", { name: /^(?!候補を閉じる)/ }),
  ).toHaveText(["牛乳 ×2", "納豆"]);
  await panel.getByRole("button", { name: "牛乳 ×2" }).click();
  await expect(page.getByText("牛乳 を追加")).toBeVisible();
  await expect(panel.getByRole("button", { name: "牛乳 ×2" })).toHaveCount(0);
  expect(await s.item("牛乳")).toMatchObject({
    quantity: 2,
    assigneeUid: s.uid,
    purchased: false,
  });

  // 入力した文字で絞り込み、一致しなければ候補を出さず、↑で追加する。
  await input(page).fill("納");
  await expect(panel.getByRole("button", { name: "納豆" })).toBeVisible();
  await input(page).fill("卵");
  await expect(panel).toBeHidden();
  await page.getByRole("button", { name: "追加", exact: true }).click();
  await expect(page.getByText("卵 を追加")).toBeVisible();
  await expect(input(page)).toHaveValue("");
  await expect(rows(page)).toHaveText(named("牛乳", "卵"));

  // 購入済みの同じ商品へ追加すると、合算して未購入に戻す（FR-020・021）。
  await page.getByRole("button", { name: /^牛乳、/ }).click();
  await expect.poll(async () => (await s.item("牛乳"))?.purchased).toBe(true);
  await type(page, " ぎゅうにゅう ");
  await expect(page.getByText("ぎゅうにゅう を追加")).toBeVisible();
  await page.getByRole("button", { name: "取り消す" }).click();
  await expect(page.getByText("取り消しました")).toBeVisible();
  expect(await s.item("ぎゅうにゅう")).toBeUndefined();

  await type(page, "牛乳");
  await expect(page.getByText("牛乳 ×4（合算）")).toBeVisible();
  expect(await s.item("牛乳")).toMatchObject({ quantity: 4, purchased: false });
  await page.getByRole("button", { name: "取り消す" }).click();
  await expect(page.getByText("取り消しました")).toBeVisible();
  expect(await s.item("牛乳")).toMatchObject({ quantity: 2, purchased: true });

  // 定番の名前を入れたときは、いつもの数量で追加する。合算で上限を超える追加は、入力欄の上に理由を出して保存しない。
  await mergeAsAdmin(env, await s.itemPath("牛乳"), { quantity: 9 });
  await type(page, "牛乳");
  await expect(page.getByRole("alert")).toHaveText("合計11：9を超えます");
  await expect(input(page)).toHaveValue("牛乳");
  expect(await s.item("牛乳")).toMatchObject({ quantity: 9 });
});

test("AC-12 商品の名前・数量・担当を編集し、重複は拒否し、確認して削除する", async ({
  page,
}) => {
  const s = await setUp(page);
  await type(page, "卵");
  await expect(page.getByText("卵 を追加")).toBeVisible();
  await type(page, "パン");
  await expect(page.getByText("パン を追加")).toBeVisible();
  const created = (await s.item("卵"))?.createdAt as Timestamp;

  const sheet = page.getByRole("dialog", { name: "商品を編集" });
  const open = (name: string) =>
    page.getByRole("button", { name: new RegExp(`^${name}( |$)`) }).click();

  // 同じ商品の数量と担当を変える。
  await open("卵");
  await sheet.getByRole("button", { name: "数量を増やす" }).click();
  await sheet.getByRole("button", { name: PARTNER }).click();
  await sheet.getByRole("button", { name: "保存" }).click();
  await expect(page.getByText("保存しました")).toBeVisible();
  expect(await s.item("卵")).toMatchObject({
    quantity: 2,
    assigneeUid: PARTNER_UID,
  });

  // 名前の変更で新しい文書へ移しても、追加の時刻を引き継いで元の位置に残る。
  await page.getByRole("button", { name: /^すべて/ }).click();
  await open("卵");
  await sheet.getByLabel("商品名").fill("生卵");
  await sheet.getByRole("button", { name: "保存" }).click();
  await expect(page.getByText("保存しました")).toBeVisible();
  // トランザクションの書き込みは確定してから画面に出る。
  await expect(rows(page)).toHaveText(named("生卵", "パン"));
  expect(await s.item("卵")).toBeUndefined();
  expect(await s.item("生卵")).toMatchObject({
    quantity: 2,
    assigneeUid: PARTNER_UID,
    createdAt: created,
  });

  // ほかの商品と重複する名前は、合算せずに拒否する（FR-018）。
  await open("パン");
  await sheet.getByLabel("商品名").fill("生卵");
  await expect(sheet.getByText("『生卵』と重複しています")).toBeVisible();
  await expect(sheet.getByRole("button", { name: "保存" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );

  // 削除はシートの中で確かめてから行う。
  await sheet.getByRole("button", { name: "商品を削除" }).click();
  await expect(
    sheet.getByText("「パン」をリストから削除します。元に戻せません。"),
  ).toBeVisible();
  await sheet.getByRole("button", { name: "削除する" }).click();
  await expect(page.getByText("削除しました")).toBeVisible();
  expect(await s.item("パン")).toBeUndefined();
  await expect(rows(page)).toHaveText(named("生卵"));
});

test("AC-12 追加の担当は表示中の担当の人で、「すべて」では自分にする", async ({
  page,
}) => {
  const s = await setUp(page);

  await page.goto(`/lists/${s.listId}?who=partner`);
  await type(page, "卵");
  await expect(page.getByText("卵 を追加")).toBeVisible();
  expect(await s.item("卵")).toMatchObject({ assigneeUid: PARTNER_UID });

  await page.goto(`/lists/${s.listId}?who=all`);
  await type(page, "パン");
  await expect(page.getByText("パン を追加")).toBeVisible();
  expect(await s.item("パン")).toMatchObject({ assigneeUid: s.uid });
});

test("Enter を続けて押しても、1回だけ追加する", async ({ page }) => {
  const s = await setUp(page);
  await input(page).fill("卵");
  await input(page).press("Enter");
  await input(page).press("Enter");
  await expect(page.getByText("卵 を追加")).toBeVisible();
  await expect(input(page)).toHaveValue("");
  expect(await s.item("卵")).toMatchObject({ quantity: 1 });
});

// 変換中の keydown にアプリが反応して追加する退行を捕まえる。CDP では、変換中の Enter を文字付きで送るとフォームを送信するので、
// 変換中はフォームを送信しないというブラウザの振る舞いは確かめられない。WebKit では変換中の入力を起こせない（どちらも実機は PoC-03 P03-10）。
test("日本語の変換を確定する Enter では追加しない", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "変換中の入力は CDP で起こす");
  await setUp(page);
  await page.evaluate(() => {
    const added: string[] = [];
    Object.assign(window, { addedToasts: added });
    const collect = (text: string | null) => {
      for (const match of (text ?? "").matchAll(/\S+ を追加/g))
        added.push(match[0]);
    };
    new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === "characterData") collect(record.target.textContent);
        for (const node of record.addedNodes) collect(node.textContent);
      }
    }).observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  });

  // 変換中の入力は入力欄の値に入らないので、変換中の Enter で追加するなら「納豆」を追加する。
  // 追加を送ると、その定番は候補から消える。
  await input(page).fill("納豆");
  const panel = page.getByRole("region", { name: "スーパーの定番" });
  const natto = panel.getByRole("button", { name: "納豆" });
  await expect(natto).toBeVisible();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.imeSetComposition", {
    text: "まき",
    selectionStart: 2,
    selectionEnd: 2,
  });
  // 変換中の Enter は、文字を伴わない keyCode 229・isComposing の keydown になる。
  await cdp.send("Input.dispatchKeyEvent", {
    type: "rawKeyDown",
    key: "Enter",
    code: "Enter",
    windowsVirtualKeyCode: 229,
  });
  await expect(natto).toBeVisible();
  await cdp.send("Input.insertText", { text: "巻き" });
  await cdp.send("Input.dispatchKeyEvent", {
    type: "keyUp",
    key: "Enter",
    code: "Enter",
    windowsVirtualKeyCode: 13,
  });
  await expect(input(page)).toHaveValue("納豆巻き");

  await input(page).press("Enter");
  await expect(page.getByText("納豆巻き を追加")).toBeVisible();
  await expect(rows(page)).toHaveText(named("納豆巻き"));
  expect(
    await page.evaluate(
      () => (window as unknown as { addedToasts: string[] }).addedToasts,
    ),
  ).toEqual(["納豆巻き を追加"]);
});

test("P01-10 相手が後から変えた商品は取り消さず、理由を出す", async ({
  page,
}) => {
  const s = await setUp(page);
  await type(page, "卵");
  await expect(page.getByText("卵 を追加")).toBeVisible();
  await mergeAsAdmin(env, await s.itemPath("卵"), {
    purchased: true,
    lastOpId: `${PARTNER_UID}:op1`,
  });
  await expect(page.getByRole("button", { name: /^卵、/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("button", { name: "取り消す" }).click();
  // 失敗はトーストではなく、入力欄の上に出す。
  await expect(page.getByRole("alert")).toHaveText(
    "相手が変更したため取り消せませんでした",
  );
  expect(await s.item("卵")).toMatchObject({ purchased: true });
});

test("追加の時刻を持たない以前の商品は先頭に並び、チェック・名称変更できる", async ({
  page,
}) => {
  const s = await setUp(page);
  await type(page, "卵");
  await expect(page.getByText("卵 を追加")).toBeVisible();
  const legacy: Record<string, unknown> = itemDoc(
    { name: "豆腐", nameKey: "豆腐", quantity: 1, assigneeUid: s.uid },
    `${s.uid}:seed`,
    Timestamp.now(),
  );
  delete legacy.createdAt;
  await setAsAdmin(env, await s.itemPath("豆腐"), legacy);
  await expect(rows(page)).toHaveText(named("豆腐", "卵"));

  await page.getByRole("button", { name: /^豆腐、/ }).click();
  await expect.poll(async () => (await s.item("豆腐"))?.purchased).toBe(true);

  await page.getByRole("button", { name: /^豆腐( |$)/ }).click();
  const sheet = page.getByRole("dialog", { name: "商品を編集" });
  await sheet.getByLabel("商品名").fill("木綿豆腐");
  await sheet.getByRole("button", { name: "保存" }).click();
  await expect(page.getByText("保存しました")).toBeVisible();
  expect(await s.item("豆腐")).toBeUndefined();
  expect(await s.item("木綿豆腐")).toMatchObject({
    purchased: true,
    createdAt: expect.any(Timestamp),
  });
});

test("別の候補を続けて押すと、どれも追加する", async ({ page }) => {
  const s = await setUp(page);
  await input(page).click();
  const panel = page.getByRole("region", { name: "スーパーの定番" });
  // 前の追加が確定する前に、次の候補を押す。
  await panel.getByRole("button", { name: "牛乳 ×2" }).click();
  await panel.getByRole("button", { name: "納豆" }).click();
  await expect(rows(page)).toHaveCount(2);
  expect(await s.item("牛乳")).toMatchObject({ quantity: 2 });
  expect(await s.item("納豆")).toMatchObject({ quantity: 1 });
});

test("編集シートの保存は変えた項目だけを書き、開いている間の相手の変更を残す", async ({
  page,
}) => {
  const s = await setUp(page);
  await type(page, "卵");
  await expect(page.getByText("卵 を追加")).toBeVisible();
  await page.getByRole("button", { name: "すべて" }).click();
  const sheet = page.getByRole("dialog", { name: "商品を編集" });

  // 担当だけを変える間に、相手が数量を変える。
  await page.getByRole("button", { name: /^卵( |$)/ }).click();
  await mergeAsAdmin(env, await s.itemPath("卵"), { quantity: 3 });
  await sheet.getByRole("button", { name: PARTNER }).click();
  await sheet.getByRole("button", { name: "保存" }).click();
  await expect(page.getByText("保存しました")).toBeVisible();
  expect(await s.item("卵")).toMatchObject({
    quantity: 3,
    assigneeUid: PARTNER_UID,
  });

  // 名前だけを変えて移す間に、相手が数量を変える。移した商品は移す時点の数量を持つ。
  await page.getByRole("button", { name: /^卵( |$)/ }).click();
  await mergeAsAdmin(env, await s.itemPath("卵"), { quantity: 5 });
  await sheet.getByLabel("商品名").fill("生卵");
  await sheet.getByRole("button", { name: "保存" }).click();
  await expect(rows(page)).toHaveText(named("生卵"));
  expect(await s.item("生卵")).toMatchObject({
    quantity: 5,
    assigneeUid: PARTNER_UID,
  });
});

test("追加の後に自分が変えた商品は取り消さず、自分の変更だと示す", async ({
  page,
}) => {
  const s = await setUp(page);
  await type(page, "卵");
  await expect(page.getByText("卵 を追加")).toBeVisible();
  await mergeAsAdmin(env, await s.itemPath("卵"), {
    purchased: true,
    lastOpId: `${s.uid}:later`,
  });
  await expect(page.getByRole("button", { name: /^卵、/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("button", { name: "取り消す" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "後から変更したため取り消せませんでした",
  );
  expect(await s.item("卵")).toBeDefined();
});

test("表示中の担当に出ない行へ合算すると、トーストに担当を付け、後で表示を切り替えても光らせない", async ({
  page,
}) => {
  const s = await setUp(page);
  await setAsAdmin(
    env,
    await s.itemPath("豆腐"),
    itemDoc(
      { name: "豆腐", nameKey: "豆腐", quantity: 1, assigneeUid: PARTNER_UID },
      `${PARTNER_UID}:seed`,
      Timestamp.now(),
    ),
  );
  await type(page, "豆腐");
  await expect(
    page.getByText(`豆腐 ×2（合算）（担当 ${PARTNER}）`),
  ).toBeVisible();
  expect(await s.item("豆腐")).toMatchObject({ assigneeUid: PARTNER_UID });

  await page.getByRole("button", { name: "すべて" }).click();
  await expect(rows(page)).toHaveText(named("豆腐"));
  // 光は aria-hidden の飾りで、役割や文字では探せない。
  await expect(page.locator("main li .flash")).toHaveCount(0);
});

test("削除して同じ名前で追加し直された商品には、前に開いた編集・削除を適用しない", async ({
  page,
}) => {
  const s = await setUp(page);
  await type(page, "卵");
  await expect(page.getByText("卵 を追加")).toBeVisible();
  const sheet = page.getByRole("dialog", { name: "商品を編集" });

  // 相手が削除して同じ名前で追加し直す。
  const readd = async (opId: string, at: number) =>
    setAsAdmin(
      env,
      await s.itemPath("卵"),
      itemDoc(
        { name: "卵", nameKey: "卵", quantity: 1, assigneeUid: PARTNER_UID },
        `${PARTNER_UID}:${opId}`,
        Timestamp.fromMillis(at),
      ),
    );

  await page.getByRole("button", { name: /^卵( |$)/ }).click();
  await sheet.getByRole("button", { name: "数量を増やす" }).click();
  await readd("x1", Date.now() + 60_000);
  await sheet.getByRole("button", { name: "保存" }).click();
  // 失敗はシートの中に時間で消えない通知で出し、焦点を移して読ませる。
  await expect(sheet.locator(":focus")).toContainText(
    "商品が削除・追加し直されたため保存できませんでした",
  );
  expect(await s.item("卵")).toMatchObject({ quantity: 1 });

  await sheet.getByRole("button", { name: "商品を削除" }).click();
  await readd("x2", Date.now() + 120_000);
  // 削除は確定を待たずにシートを閉じるので、失敗は画面の上に焦点を移さずに出し、隠した行を戻す。
  await sheet.getByRole("button", { name: "削除する" }).click();
  await expect(sheet).toBeHidden();
  await expect(
    page.getByText("商品が削除・追加し直されたため削除できませんでした"),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "すべて 1" })).toBeVisible();
  expect(await s.item("卵")).toMatchObject({
    lastOpId: `${PARTNER_UID}:x2`,
  });
});

test("取り消しは、追加を送ったリストに対して行う", async ({ page }) => {
  const s = await setUp(page);
  const other = randomAutoId();
  await setAsAdmin(env, s.paths.list(other), listDoc("週末", s.store));
  await type(page, "卵");
  await expect(page.getByText("卵 を追加")).toBeVisible();

  // トーストが出ている間に別のリストを開いてから取り消す。
  await page.getByRole("button", { name: "リスト一覧へ戻る" }).click();
  await page.getByRole("button", { name: /週末/ }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("週末");
  await page.getByRole("button", { name: "取り消す" }).click();
  await expect(page.getByText("取り消しました")).toBeVisible();
  expect(await s.item("卵")).toBeUndefined();
});

/** 行の上端と下端が、固定した部分とトーストに隠れず見えている。 */
async function expectUncovered(page: Page, name: string) {
  const row = rows(page).filter({ hasText: new RegExp(`^${name}`) });
  await expect
    .poll(() =>
      row.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const x = r.left + r.width / 2;
        return [r.top + 1, r.bottom - 1].every((y) =>
          el.contains(document.elementFromPoint(x, y)),
        );
      }),
    )
    .toBe(true);
}

test("ui.md S-12 追加・合算した行が画面の外にあれば、見える位置まで動かす", async ({
  page,
}) => {
  const { uid, groupId } = await signUp(env, page);
  const names = Array.from(
    { length: 20 },
    (_, i) => `商品${String(i + 1).padStart(2, "0")}`,
  );
  const { listId } = await seedList(
    env,
    groupId,
    names.map((name) => ({ name, assigneeUid: uid })),
  );
  await page.goto(`/lists/${listId}`);
  await expect(rows(page)).toHaveCount(20);

  // 新しい行は末尾に並ぶ。
  await type(page, "卵");
  await expect(page.getByText("卵 を追加")).toBeVisible();
  await expectUncovered(page, "卵");

  // 光っている間に、画面の外から購入済みへ移しても、移った先へは動かさない。
  await page.evaluate(() => {
    window.scrollTo(0, 0);
  });
  await page
    .getByRole("button", { name: /^卵、未購入/ })
    .dispatchEvent("click");
  await expect(
    page.getByRole("button", { name: /^卵、購入済み/ }),
  ).toBeAttached();
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(resolve));
      }),
  );
  expect(await page.evaluate(() => window.scrollY)).toBe(0);

  // 先頭の行へ合算する。
  await type(page, "商品01");
  await expect(page.getByText("商品01 ×2（合算）")).toBeVisible();
  await expectUncovered(page, "商品01");
});
