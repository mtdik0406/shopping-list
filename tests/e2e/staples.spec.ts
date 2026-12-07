import type { RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { expect, type Page, test } from "@playwright/test";
import { Timestamp } from "firebase/firestore";
import {
  createEnv,
  listAsAdmin,
  readAsAdmin,
  setAsAdmin,
} from "../support/env";
import {
  itemDoc,
  listDoc,
  stapleDoc,
  storeDoc,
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

/** スーパーとドラッグストアのあるグループにログインする。 */
async function setUp(page: Page) {
  const account = await signInAsMember(page);
  const { group, adminUid } = await findGroupByAdminNickname(
    env,
    account.displayName,
  );
  const p = paths(group.id as string);
  const store = randomAutoId();
  const drugstore = randomAutoId();
  await setAsAdmin(env, p.store(store), storeDoc("スーパー", "cart"));
  await setAsAdmin(env, p.store(drugstore), storeDoc("ドラッグストア", "pill"));
  const stapleId = (storeId: string, nameKey: string) =>
    sha256Hex(`${storeId}/${nameKey}`);
  return {
    uid: adminUid,
    p,
    store,
    drugstore,
    stapleId,
    staples: () => listAsAdmin(env, p.staples),
    seedStaple: async (storeId: string, name: string, usualQty = 1) => {
      await setAsAdmin(
        env,
        p.staple(await stapleId(storeId, name)),
        stapleDoc({ storeId, name, nameKey: name, usualQty }),
      );
    },
    /** 入力欄からの追加を通さずに、Rules を外してリストと商品を置く。 */
    seedList: async (
      storeId: string,
      item: { name: string; quantity: number; purchased: boolean },
      closedWithStoreName?: string,
    ) => {
      const listId = randomAutoId();
      const now = Timestamp.now();
      await setAsAdmin(env, p.list(listId), {
        ...listDoc("11月23日（月）", storeId, now),
        ...(closedWithStoreName === undefined
          ? {}
          : {
              status: "closed",
              storeNameAtClose: closedWithStoreName,
              closedAt: now,
            }),
      });
      await setAsAdmin(env, p.item(listId, await sha256Hex(item.name)), {
        ...itemDoc(
          {
            name: item.name,
            nameKey: item.name,
            quantity: item.quantity,
            assigneeUid: adminUid,
          },
          `${adminUid}:seed`,
          now,
        ),
        purchased: item.purchased,
      });
      return {
        listId,
        list: () => readAsAdmin(env, p.list(listId)),
        items: () => listAsAdmin(env, p.items(listId)),
      };
    },
  };
}

const rows = (page: Page) => page.getByRole("main").getByRole("listitem");
const addButton = (page: Page) =>
  page.getByRole("button", { name: "定番", exact: true });
const storeChips = (page: Page) =>
  page.getByRole("main").getByRole("group", { name: "お店" });

test("AC-07 定番を登録・名称変更・削除しても、リストの商品は変わらない", async ({
  page,
}) => {
  const s = await setUp(page);
  const list = await s.seedList(s.store, {
    name: "牛乳",
    quantity: 3,
    purchased: true,
  });
  const items = await list.items();

  await page.goto("/staples");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("定番");
  await expect(
    storeChips(page).getByRole("button", { name: "スーパー" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("定番なし")).toBeVisible();

  await addButton(page).click();
  const sheet = page.getByRole("dialog", { name: "定番を追加" });
  await sheet.getByLabel("商品名").fill(" 牛乳 ");
  await sheet.getByRole("button", { name: "数量を増やす" }).click();
  await sheet.getByRole("button", { name: "定番に追加" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByText("定番に追加しました")).toBeVisible();
  await expect(rows(page)).toHaveText(["牛乳 ×2"]);
  expect(await s.staples()).toEqual([
    {
      id: await s.stapleId(s.store, "牛乳"),
      storeId: s.store,
      name: "牛乳",
      nameKey: "牛乳",
      usualQty: 2,
    },
  ]);

  // 同じお店で正規化後に同じ名前は登録できない（FR-013）。
  await addButton(page).click();
  await sheet.getByLabel("商品名").fill("牛乳　");
  await expect(sheet.getByText("『牛乳』と重複しています")).toBeVisible();
  await expect(
    sheet.getByRole("button", { name: "定番に追加" }),
  ).toHaveAttribute("aria-disabled", "true");
  await sheet.getByRole("button", { name: "閉じる" }).click();

  await rows(page).getByRole("button").click();
  const edit = page.getByRole("dialog", { name: "定番を編集" });
  await expect(edit.getByLabel("商品名")).toHaveValue("牛乳");
  await edit.getByLabel("商品名").fill("低脂肪乳");
  await edit.getByRole("button", { name: "保存", exact: true }).click();
  await expect(edit).toBeHidden();
  await expect(page.getByText("保存しました")).toBeVisible();
  await expect(rows(page)).toHaveText(["低脂肪乳 ×2"]);
  expect(await s.staples()).toEqual([
    {
      id: await s.stapleId(s.store, "低脂肪乳"),
      storeId: s.store,
      name: "低脂肪乳",
      nameKey: "低脂肪乳",
      usualQty: 2,
    },
  ]);

  // 削除の前に確かめる（FR-014）。
  await rows(page).getByRole("button").click();
  await edit.getByRole("button", { name: "定番から削除" }).click();
  await expect(
    edit.getByText(
      "「低脂肪乳」を定番から削除します。リストの商品は変わりません。",
    ),
  ).toBeVisible();
  await edit.getByRole("button", { name: "削除する" }).click();
  await expect(page.getByText("削除しました")).toBeVisible();
  await expect(page.getByText("定番なし")).toBeVisible();
  expect(await s.staples()).toEqual([]);
  expect(await list.items()).toEqual(items);
});

test("AC-10 定番の購入先を変えると変更先で使え、変更先に同じ名前があれば変更できない", async ({
  page,
}) => {
  const s = await setUp(page);
  await s.seedStaple(s.store, "牛乳", 2);
  await s.seedStaple(s.store, "ヨーグルト");
  await s.seedStaple(s.drugstore, "ﾖｰｸﾞﾙﾄ");

  await page.goto("/staples");
  await expect(rows(page)).toHaveText(["ヨーグルト", "牛乳 ×2"]);
  await rows(page)
    .filter({ hasText: "ヨーグルト" })
    .getByRole("button")
    .click();
  const edit = page.getByRole("dialog", { name: "定番を編集" });
  await edit.getByRole("button", { name: "ドラッグストア" }).click();
  await expect(edit.getByText("『ﾖｰｸﾞﾙﾄ』と重複しています")).toBeVisible();
  await expect(
    edit.getByRole("button", { name: "保存", exact: true }),
  ).toHaveAttribute("aria-disabled", "true");
  await edit.getByRole("button", { name: "閉じる" }).click();

  await rows(page).filter({ hasText: "牛乳" }).getByRole("button").click();
  await edit.getByRole("button", { name: "ドラッグストア" }).click();
  await edit.getByRole("button", { name: "保存", exact: true }).click();
  await expect(edit).toBeHidden();
  // 変更後のお店を表示する。
  await expect(
    storeChips(page).getByRole("button", { name: "ドラッグストア" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(new RegExp(`\\?store=${s.drugstore}$`));
  await expect(rows(page)).toHaveText(["ﾖｰｸﾞﾙﾄ", "牛乳 ×2"]);
  const staples = await s.staples();
  expect(staples).toHaveLength(3);
  expect(staples).toContainEqual({
    id: await s.stapleId(s.drugstore, "牛乳"),
    storeId: s.drugstore,
    name: "牛乳",
    nameKey: "牛乳",
    usualQty: 2,
  });
});

test("AC-09 利用中のリストの商品を、いつもの数量1で定番に登録し、重複は登録しない", async ({
  page,
}) => {
  const s = await setUp(page);
  const list = await s.seedList(s.store, {
    name: "牛乳",
    quantity: 2,
    purchased: true,
  });
  const before = { list: await list.list(), items: await list.items() };
  await page.goto(`/lists/${list.listId}`);

  await page.getByRole("button", { name: "牛乳", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "商品を編集" });
  await sheet.getByRole("button", { name: "定番に登録" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByText("定番に登録しました")).toBeVisible();
  expect(await s.staples()).toEqual([
    {
      id: await s.stapleId(s.store, "牛乳"),
      storeId: s.store,
      name: "牛乳",
      nameKey: "牛乳",
      usualQty: 1,
    },
  ]);

  await page.getByRole("button", { name: "牛乳", exact: true }).click();
  await sheet.getByRole("button", { name: "定番に登録" }).click();
  await expect(page.getByText("『牛乳』と重複しています")).toBeVisible();
  await expect(sheet).toBeVisible();
  expect(await s.staples()).toHaveLength(1);
  expect({ list: await list.list(), items: await list.items() }).toEqual(
    before,
  );
});

test("AC-09・10 終了済みのリストの商品は読み取り専用で、今のお店に定番として登録できる", async ({
  page,
}) => {
  const s = await setUp(page);
  // 終了の後にお店の名前を「食品スーパー」へ変えた。
  await setAsAdmin(env, s.p.store(s.store), storeDoc("食品スーパー", "cart"));
  const list = await s.seedList(
    s.store,
    { name: "卵", quantity: 2, purchased: false },
    "スーパー",
  );
  const before = { list: await list.list(), items: await list.items() };
  await page.goto(`/lists/${list.listId}`);
  await expect(page.getByText(/^\d+月\d+日（.）\s*終了$/)).toBeVisible();

  await page.getByRole("button", { name: "卵", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "卵" });
  await expect(sheet.getByText("数量 2 · 担当 自分 · 未購入")).toBeVisible();
  await expect(sheet.getByRole("textbox")).toHaveCount(0);
  await expect(sheet.getByRole("button", { name: "商品を削除" })).toHaveCount(
    0,
  );
  await sheet.getByRole("button", { name: "定番に登録" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByText("定番に登録しました")).toBeVisible();
  expect(await s.staples()).toEqual([
    {
      id: await s.stapleId(s.store, "卵"),
      storeId: s.store,
      name: "卵",
      nameKey: "卵",
      usualQty: 1,
    },
  ]);
  expect({ list: await list.list(), items: await list.items() }).toEqual(
    before,
  );

  await page.goto(`/staples?store=${s.store}`);
  await expect(
    storeChips(page).getByRole("button", { name: "食品スーパー" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(rows(page)).toHaveText(["卵"]);
});

test("FR-036 リストのお店が見つからない異常データでは、登録先のお店を選ばせる", async ({
  page,
}) => {
  const s = await setUp(page);
  const list = await s.seedList(
    randomAutoId(),
    { name: "綿棒", quantity: 1, purchased: true },
    "閉店した店",
  );
  await page.goto(`/lists/${list.listId}`);

  await page.getByRole("button", { name: "綿棒", exact: true }).click();
  await page
    .getByRole("dialog", { name: "綿棒" })
    .getByRole("button", { name: "定番に登録" })
    .click();
  const choose = page.getByRole("dialog", { name: "定番に登録するお店" });
  await expect(
    choose.getByText("「綿棒」を登録するお店を選んでください。", {
      exact: false,
    }),
  ).toBeVisible();
  await choose.getByRole("button", { name: "ドラッグストア" }).click();
  await choose.getByRole("button", { name: "定番に登録" }).click();
  await expect(choose).toBeHidden();
  await expect(page.getByText("定番に登録しました")).toBeVisible();
  expect(await s.staples()).toEqual([
    {
      id: await s.stapleId(s.drugstore, "綿棒"),
      storeId: s.drugstore,
      name: "綿棒",
      nameKey: "綿棒",
      usualQty: 1,
    },
  ]);
});
