import { mount } from "@vue/test-utils";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { itemId, stapleId, storeId, uid } from "../domain/ids";
import ItemEditSheet from "@/features/shopping-lists/components/ItemEditSheet.vue";
import StapleStoreSheet from "@/features/shopping-lists/components/StapleStoreSheet.vue";
import type { ListItem } from "@/features/shopping-lists/domain/item";
import StapleEditSheet from "@/features/staples/components/StapleEditSheet.vue";
import StapleListScreen from "@/features/staples/components/StapleListScreen.vue";
import type { StapleEntry } from "@/features/staples/application/staple-repository";
import type { UsualQuantity } from "@/features/staples/domain/usual-quantity";
import type { StoreName, StoreOption } from "@/features/stores/domain/store";
import { currentToast } from "@/shared/components/toast";
import type { ProductName } from "@/shared/domain/product-name";

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  };
  document.documentElement.style.setProperty("--dur-toast", "3200ms");
});

afterEach(() => {
  document.body.innerHTML = "";
});

const stores: StoreOption[] = [
  { id: storeId("s1"), name: "スーパー" as StoreName, iconKey: "cart" },
  { id: storeId("s2"), name: "ドラッグストア" as StoreName, iconKey: null },
];

function staple(id: string, store: string, name: string, usualQty = 1) {
  return {
    id: stapleId(id),
    storeId: storeId(store),
    name: name as ProductName,
    usualQty: usualQty as UsualQuantity,
  } satisfies StapleEntry;
}

const staples = [staple("a", "s1", "牛乳", 2), staple("b", "s2", "目薬")];

function editSheet(editing: StapleEntry | null, extra = {}) {
  return mount(StapleEditSheet, {
    attachTo: document.body,
    props: {
      open: true,
      stores,
      staples,
      editing,
      defaultStoreId: storeId("s2"),
      ...extra,
    },
  });
}

function pressedStores(wrapper: {
  findAll: (s: string) => { text(): string }[];
}) {
  return wrapper
    .findAll('[aria-label="お店"] button[aria-pressed="true"]')
    .map((b) => b.text());
}

describe("S-21 定番の追加・編集のシート", () => {
  it("追加は表示中のお店・いつもの数量1から始め、前後の空白を除かずに名前を渡す", async () => {
    const wrapper = editSheet(null);
    expect(wrapper.get("h2").text()).toBe("定番を追加");
    expect(pressedStores(wrapper)).toEqual(["ドラッグストア"]);
    expect(wrapper.get(".count").text()).toBe("1");
    expect(wrapper.text()).not.toContain("定番から削除");
    const submit = wrapper.get('button[type="submit"]');
    expect(submit.text()).toBe("定番に追加");
    expect(submit.attributes("aria-disabled")).toBe("true");

    await wrapper.get("input").setValue(" 綿棒 ");
    await wrapper.get('[aria-label="数量を増やす"]').trigger("click");
    await wrapper.get("form").trigger("submit");
    expect(wrapper.emitted("save")).toEqual([
      [{ storeId: "s2", name: "綿棒", usualQty: 2 }],
    ]);
  });

  it("同じお店で正規化後に同じ名前は、重複を示して保存できない。お店を変えると保存できる", async () => {
    const wrapper = editSheet(null);
    await wrapper.get("input").setValue("ﾒｸﾞｽﾘ");
    await wrapper.get("input").setValue("目薬");
    expect(wrapper.text()).toContain("『目薬』と重複しています");
    expect(
      wrapper.get('button[type="submit"]').attributes("aria-disabled"),
    ).toBe("true");
    await wrapper.get("form").trigger("submit");
    expect(wrapper.emitted("save")).toBeUndefined();

    await wrapper.findAll('[aria-label="お店"] button')[0]?.trigger("click");
    expect(wrapper.text()).not.toContain("重複しています");
    await wrapper.get("form").trigger("submit");
    expect(wrapper.emitted("save")).toHaveLength(1);
  });

  it("いつもの数量は1〜9の間だけ変えられる", () => {
    const wrapper = editSheet(staple("c", "s1", "米", 9));
    expect(
      wrapper.get('[aria-label="数量を増やす"]').attributes(),
    ).toHaveProperty("disabled");
    expect(
      wrapper.get('[aria-label="数量を減らす"]').attributes(),
    ).not.toHaveProperty("disabled");
  });

  it("編集は今の値から始め、名前・お店・いつもの数量を渡す。自分とは重複しない", async () => {
    const wrapper = editSheet(staples[0] ?? null);
    expect(wrapper.get("h2").text()).toBe("定番を編集");
    expect((wrapper.get("input").element as HTMLInputElement).value).toBe(
      "牛乳",
    );
    expect(pressedStores(wrapper)).toEqual(["スーパー"]);
    expect(wrapper.get(".count").text()).toBe("2");

    await wrapper.findAll('[aria-label="お店"] button')[1]?.trigger("click");
    await wrapper.get("form").trigger("submit");
    expect(wrapper.emitted("save")).toEqual([
      [{ storeId: "s2", name: "牛乳", usualQty: 2 }],
    ]);
  });

  it("削除はシートの中で確かめてから渡す（FR-014）", async () => {
    const wrapper = editSheet(staples[0] ?? null);
    const remove = wrapper
      .findAll("button")
      .find((b) => b.text() === "定番から削除");
    await remove?.trigger("click");
    expect(wrapper.get(".confirm-text").text()).toBe(
      "「牛乳」を定番から削除します。リストの商品は変わりません。",
    );
    expect(wrapper.emitted("delete")).toBeUndefined();
    const confirm = wrapper
      .findAll("button")
      .find((b) => b.text() === "削除する");
    await confirm?.trigger("click");
    expect(wrapper.emitted("delete")).toEqual([["a"]]);
  });

  it("オフラインでは保存・削除せず、理由を出す", async () => {
    const wrapper = editSheet(staples[0] ?? null, {
      unavailableReason: "オフラインのため使えません",
    });
    await wrapper.get('button[type="submit"]').trigger("click");
    await wrapper.get("form").trigger("submit");
    expect(wrapper.emitted("save")).toBeUndefined();
    expect(currentToast.value?.message).toBe("オフラインのため使えません");
  });
});

describe("S-20 定番", () => {
  function screen(
    props: Partial<InstanceType<typeof StapleListScreen>["$props"]> = {},
  ) {
    return mount(StapleListScreen, {
      attachTo: document.body,
      props: {
        stores,
        storeId: storeId("s1"),
        staples: [staple("a", "s1", "牛乳", 2), staple("c", "s1", "卵")],
        failed: false,
        ...props,
      },
      global: { stubs: { teleport: true } },
    });
  }

  it("お店を切り替え、行は名前と、2以上のいつもの数量を出す", async () => {
    const wrapper = screen();
    expect(wrapper.get("h1").text()).toBe("定番");
    expect(pressedStores(wrapper)).toEqual(["スーパー"]);
    const rows = wrapper.findAll(".row");
    expect(rows.map((r) => r.text())).toEqual(["牛乳 ×2", "卵"]);
    expect(rows[0]?.get(".row-quantity").attributes("aria-label")).toBe(
      "いつもの数量 2",
    );

    await rows[1]?.trigger("click");
    expect(wrapper.emitted("edit")).toEqual([["c"]]);
    await wrapper.findAll('[aria-label="お店"] button')[1]?.trigger("click");
    expect(wrapper.emitted("selectStore")).toEqual([["s2"]]);
  });

  it("定番がなければ「定番なし」、購入先がなければ「購入先なし」を出し、追加できない理由を示す", async () => {
    expect(screen({ staples: [] }).text()).toContain("定番なし");
    const wrapper = screen({ stores: [], storeId: null, staples: [] });
    expect(wrapper.text()).toContain("購入先なし");
    const add = wrapper.get("button.add");
    expect(add.attributes("aria-disabled")).toBe("true");
    await add.trigger("click");
    expect(wrapper.emitted("add")).toBeUndefined();
    expect(currentToast.value?.message).toBe("先に購入先を追加してください");
  });

  it("「＋ 定番」で追加を開く", async () => {
    const wrapper = screen();
    await wrapper.get("button.add").trigger("click");
    expect(wrapper.emitted("add")).toHaveLength(1);
  });
});

describe("S-14 商品からの定番登録（FR-036）", () => {
  const item: ListItem = {
    id: itemId("milk"),
    name: "牛乳",
    quantity: 2,
    assigneeUid: uid("a"),
    purchased: true,
    createdAt: new Date(1),
    lastOpId: "a:op",
  };
  const members = [
    { uid: uid("a"), nickname: "太郎" },
    { uid: uid("b"), nickname: "花子" },
  ];

  function itemSheet(readonly: boolean) {
    return mount(ItemEditSheet, {
      attachTo: document.body,
      props: {
        open: true,
        item,
        items: [item],
        members,
        viewerUid: uid("b"),
        readonly,
      },
    });
  }

  it("利用中のリストでは、編集と一緒に「定番に登録」を出す", async () => {
    const wrapper = itemSheet(false);
    expect(wrapper.get("h2").text()).toBe("商品を編集");
    expect(wrapper.find("input").exists()).toBe(true);
    const register = wrapper
      .findAll("button")
      .find((b) => b.text() === "定番に登録");
    await register?.trigger("click");
    expect(wrapper.emitted("register")).toHaveLength(1);
  });

  it("終了済みのリストでは読み取り専用にし、「定番に登録」だけを出す", async () => {
    const wrapper = itemSheet(true);
    expect(wrapper.get("h2").text()).toBe("牛乳");
    expect(wrapper.find("input").exists()).toBe(false);
    expect(wrapper.get(".summary").text()).toBe(
      "数量 2 · 担当 太郎 · 購入済み",
    );
    const buttons = wrapper.findAll(".edit button").map((b) => b.text());
    expect(buttons).toEqual(["定番に登録"]);
    await wrapper.get(".edit button").trigger("click");
    expect(wrapper.emitted("register")).toHaveLength(1);
  });
});

describe("S-14 登録先のお店を選ぶ（FR-036 の異常データ）", () => {
  it("お店を選ぶまで登録できず、選んだお店を渡す", async () => {
    const wrapper = mount(StapleStoreSheet, {
      attachTo: document.body,
      props: { open: false, stores, itemName: "牛乳" },
    });
    await wrapper.setProps({ open: true });
    expect(wrapper.text()).toContain("「牛乳」を登録するお店を選んでください");
    expect(
      wrapper.get('button[type="submit"]').attributes("aria-disabled"),
    ).toBe("true");
    await wrapper.findAll('[aria-label="お店"] button')[1]?.trigger("click");
    await wrapper.get("form").trigger("submit");
    expect(wrapper.emitted("register")).toEqual([["s2"]]);
  });
});
