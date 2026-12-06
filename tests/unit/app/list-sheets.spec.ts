import { mount } from "@vue/test-utils";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { storeId } from "../domain/ids";
import ChangeStoreSheet from "@/features/shopping-lists/components/ChangeStoreSheet.vue";
import CreateListSheet from "@/features/shopping-lists/components/CreateListSheet.vue";
import ListCard from "@/features/shopping-lists/components/ListCard.vue";
import type { StoreName, StoreOption } from "@/features/stores/domain/store";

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

    await wrapper.findAll("button[aria-pressed]")[1]?.trigger("click");
    await wrapper.get("form").trigger("submit");
    expect(wrapper.emitted("change")).toEqual([["s2"]]);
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
