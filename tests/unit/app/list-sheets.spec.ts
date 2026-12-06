import { mount } from "@vue/test-utils";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { storeId } from "../domain/ids";
import ChangeStoreSheet from "@/features/shopping-lists/components/ChangeStoreSheet.vue";
import CreateListSheet from "@/features/shopping-lists/components/CreateListSheet.vue";
import ListCard from "@/features/shopping-lists/components/ListCard.vue";
import ListOverview from "@/features/shopping-lists/components/ListOverview.vue";
import type {
  StoreId,
  StoreName,
  StoreOption,
} from "@/features/stores/domain/store";

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  };
});

afterEach(() => {
  document.body.innerHTML = "";
});

const stores: StoreOption[] = [
  { id: storeId("s1"), name: "スーパー" as StoreName, iconKey: "cart" },
  { id: storeId("s2"), name: "ドラッグストア" as StoreName, iconKey: null },
];
const today = { year: 2026, month: 11, day: 23 };

function createSheet(storeList: readonly StoreOption[] = stores) {
  return mount(CreateListSheet, {
    attachTo: document.body,
    props: { open: true, stores: storeList, today },
  });
}

function pressed(wrapper: ReturnType<typeof createSheet>) {
  return wrapper.findAll('button[aria-pressed="true"]').map((b) => b.text());
}

describe("S-11 リストを作成", () => {
  it("初めは最初のお店と明日を選び、名前は購入予定日にする", async () => {
    const wrapper = createSheet();
    expect(pressed(wrapper)).toEqual(["スーパー", "明日 24日（火）"]);
    expect(wrapper.get(".name-value").text()).toBe("11月24日（火）");

    await wrapper.get("form").trigger("submit");
    expect(wrapper.emitted("create")).toEqual([
      [{ storeId: "s1", name: "", purchaseDate: { ...today, day: 24 } }],
    ]);
  });

  it("ほかの日をカレンダーで選ぶと、名前もその日にする", async () => {
    const wrapper = createSheet();
    await wrapper.get('button[aria-expanded="false"]').trigger("click");

    expect(wrapper.get('[aria-label="前の月"]').attributes()).toHaveProperty(
      "disabled",
    );
    expect(
      wrapper.get('[aria-label="11月22日（日）"]').attributes(),
    ).toHaveProperty("disabled");

    await wrapper.get('[aria-label="次の月"]').trigger("click");
    await wrapper.get('[aria-label="12月5日（土）"]').trigger("click");

    expect(pressed(wrapper)).toEqual(["スーパー", "5日（土）"]);
    expect(wrapper.get(".name-value").text()).toBe("12月5日（土）");
  });

  it("名前が50文字を超えると知らせ、作成できない", async () => {
    const wrapper = createSheet();
    await wrapper.get(".name-row button").trigger("click");
    await wrapper.get("input").setValue("あ".repeat(51));

    expect(wrapper.get(".text-field-error").text()).toBe("名前は50文字以内");
    await wrapper.get("form").trigger("submit");
    expect(wrapper.emitted("create")).toBeUndefined();

    await wrapper.get("input").setValue("");
    await wrapper.get("form").trigger("submit");
    expect(wrapper.emitted("create")).toHaveLength(1);
  });

  it("開き直すと、カレンダーを閉じ、表示する月も戻す", async () => {
    const wrapper = createSheet();
    await wrapper.get('button[aria-expanded="false"]').trigger("click");
    await wrapper.get('[aria-label="次の月"]').trigger("click");
    await wrapper.setProps({ open: false });
    await wrapper.setProps({ open: true });

    const toggle = wrapper.get("button[aria-expanded]");
    expect(toggle.attributes("aria-expanded")).toBe("false");
    await toggle.trigger("click");
    expect(wrapper.find('[aria-label="11月24日（火）"]').exists()).toBe(true);
  });

  it("開いている間に日付が変わり、購入予定日が過去になったら作成できない", async () => {
    const wrapper = createSheet();
    await wrapper.setProps({ today: { ...today, day: 25 } });
    await wrapper.get("form").trigger("submit");
    expect(wrapper.emitted("create")).toBeUndefined();
  });

  it("「＋ 購入先」で追加を求め、追加した購入先が一覧に届く前でも選んだままにする", async () => {
    const wrapper = createSheet();
    const add = wrapper.get("button.add-store");
    expect(add.text()).toBe("＋ 購入先");
    await add.trigger("click");
    expect(wrapper.emitted("addStore")).toHaveLength(1);

    await wrapper.setProps({ storeId: storeId("s3") });
    await wrapper.setProps({ stores: [...stores] });
    await wrapper.get("form").trigger("submit");
    expect(wrapper.emitted("create")?.[0]?.[0]).toMatchObject({
      storeId: "s3",
    });

    const added = {
      id: storeId("s3"),
      name: "ホームセンター" as StoreName,
      iconKey: "tool",
    };
    await wrapper.setProps({ stores: [...stores, added] });
    expect(pressed(wrapper)).toEqual(["ホームセンター", "明日 24日（火）"]);
  });

  it("追加した購入先も、一覧に一度届いた後に消えたら、最初の購入先を選び直す", async () => {
    let selected: StoreId | null = null;
    const wrapper = mount(CreateListSheet, {
      attachTo: document.body,
      props: {
        open: true,
        stores,
        today,
        storeId: null,
        "onUpdate:storeId": (value: StoreId | null) => {
          selected = value;
        },
      },
    });
    const sync = () => wrapper.setProps({ storeId: selected });
    await sync();
    const added = {
      id: storeId("s3"),
      name: "ホームセンター" as StoreName,
      iconKey: "tool",
    };
    await wrapper.setProps({ storeId: added.id });
    await wrapper.setProps({ stores: [...stores, added] });
    expect(pressed(wrapper)).toEqual(["ホームセンター", "明日 24日（火）"]);

    // 相手に削除された。
    await wrapper.setProps({ stores: [...stores] });
    await sync();
    expect(pressed(wrapper)).toEqual(["スーパー", "明日 24日（火）"]);
    expect(selected).toBe("s1");
  });

  it("選んでいた購入先が消えたら、最初の購入先を選び直す", async () => {
    const wrapper = createSheet();
    await wrapper.findAll("button[aria-pressed]")[1]?.trigger("click");
    await wrapper.setProps({ stores: stores.slice(0, 1) });
    expect(pressed(wrapper)).toEqual(["スーパー", "明日 24日（火）"]);
  });

  it("購入先がなければ作成できない", async () => {
    const wrapper = createSheet([]);
    const submit = wrapper.get('button[type="submit"]');
    expect(submit.attributes("aria-disabled")).toBe("true");
    await wrapper.get("form").trigger("submit");
    expect(wrapper.emitted("create")).toBeUndefined();
  });
});

describe("購入先を変更（ui.md S-15）", () => {
  it("今の購入先を選んだ状態で開き、選んだ購入先を渡す", async () => {
    const wrapper = mount(ChangeStoreSheet, {
      attachTo: document.body,
      props: { open: true, stores, currentStoreId: storeId("s1") },
    });
    expect(
      wrapper.findAll('button[aria-pressed="true"]').map((b) => b.text()),
    ).toEqual(["スーパー"]);

    await wrapper.get("form").trigger("submit");
    expect(wrapper.emitted("change")).toBeUndefined();
    expect(
      wrapper.get('button[type="submit"]').attributes("aria-disabled"),
    ).toBe("true");

    await wrapper.findAll("button[aria-pressed]")[1]?.trigger("click");
    await wrapper.get("form").trigger("submit");
    expect(wrapper.emitted("change")).toEqual([["s2"]]);
  });

  it("今の購入先が消えていれば未選択から始め、選ぶまで変更できない（FR-036）", async () => {
    const wrapper = mount(ChangeStoreSheet, {
      attachTo: document.body,
      props: { open: true, stores, currentStoreId: storeId("gone") },
    });
    expect(wrapper.findAll('button[aria-pressed="true"]')).toHaveLength(0);
    await wrapper.get("form").trigger("submit");
    expect(wrapper.emitted("change")).toBeUndefined();

    await wrapper.findAll("button[aria-pressed]")[0]?.trigger("click");
    await wrapper.get("form").trigger("submit");
    expect(wrapper.emitted("change")).toEqual([["s1"]]);
  });
});

describe("S-10 リストの一覧", () => {
  it("読み込めなければ、失敗と［再読み込み］を出す", async () => {
    const wrapper = mount(ListOverview, {
      props: { today, lists: undefined, failed: true },
      global: { stubs: { Teleport: true } },
    });
    expect(wrapper.text()).toContain("読み込めませんでした");
    expect(wrapper.text()).not.toContain("利用中のリストなし");
    await wrapper.get("button.app-button").trigger("click");
    expect(wrapper.emitted("reload")).toHaveLength(1);

    document.documentElement.style.setProperty("--dur-toast", "3200ms");
    const create = wrapper.get("button.list-overview-create");
    expect(create.attributes("aria-disabled")).toBe("true");
    await create.trigger("click");
    expect(wrapper.emitted("create")).toBeUndefined();
    document.documentElement.style.removeProperty("--dur-toast");
  });
});

describe("S-10 リストのカード", () => {
  it("「お店 · 3/7 品」、進捗、ラベルなしの残りの数を出す", () => {
    const wrapper = mount(ListCard, {
      props: {
        name: "11月24日（火）",
        storeName: "スーパー",
        iconKey: "cart",
        progress: { total: 7, purchased: 3, remaining: 4 },
      },
    });
    expect(wrapper.get(".list-card-sub").text()).toBe("スーパー · 3/7 品");
    expect(wrapper.get(".list-card-bar").attributes("aria-label")).toBe(
      "7品中3品をカゴに入れた",
    );
    const remaining = wrapper.get(".list-card-remaining");
    expect(remaining.text()).toBe("4");
    expect(remaining.attributes("aria-label")).toBe("あと4品");
  });
});
