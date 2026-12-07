import { mount } from "@vue/test-utils";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { itemId, storeId, uid } from "../domain/ids";
import CarryOverScreen from "@/features/shopping-lists/components/CarryOverScreen.vue";
import ChangeStoreSheet from "@/features/shopping-lists/components/ChangeStoreSheet.vue";
import CreateListSheet from "@/features/shopping-lists/components/CreateListSheet.vue";
import ListActionsSheet from "@/features/shopping-lists/components/ListActionsSheet.vue";
import ListCard from "@/features/shopping-lists/components/ListCard.vue";
import ListOverview from "@/features/shopping-lists/components/ListOverview.vue";
import UnreflectedBar from "@/features/shopping-lists/components/UnreflectedBar.vue";
import type { ListId } from "@/features/shopping-lists/domain/list";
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
      props: {
        today,
        tab: "active",
        lists: undefined,
        history: undefined,
        failed: true,
      },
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

  it("履歴は終えた月ごとの見出しで分け、行に進捗バーと残りの数を出さない", async () => {
    const card = (id: string, name: string) => ({
      id: id as ListId,
      name,
      storeName: "前の店",
      iconKey: null,
      progress: { total: 3, purchased: 2, remaining: 1 },
    });
    const wrapper = mount(ListOverview, {
      props: {
        today,
        tab: "closed",
        lists: [],
        history: [
          { year: 2026, month: 12, lists: [card("l2", "12月1日（火）")] },
          { year: 2026, month: 11, lists: [card("l1", "11月23日（月）")] },
        ],
        failed: false,
      },
      global: { stubs: { Teleport: true } },
    });
    expect(wrapper.findAll(".list-overview-tab").map((t) => t.text())).toEqual([
      "利用中 0",
      "履歴 2",
    ]);
    expect(
      wrapper.findAll(".list-overview-month").map((h) => h.text()),
    ).toEqual(["2026年12月", "2026年11月"]);
    expect(wrapper.findAll(".list-card-sub").map((s) => s.text())).toEqual([
      "前の店 · 2/3 品",
      "前の店 · 2/3 品",
    ]);
    expect(wrapper.find(".list-card-bar").exists()).toBe(false);
    expect(wrapper.find(".list-card-remaining").exists()).toBe(false);

    await wrapper.findAll(".list-overview-tab")[0]?.trigger("click");
    expect(wrapper.emitted("selectTab")).toEqual([["active"]]);
  });

  it("履歴がなければ「履歴なし」", () => {
    const wrapper = mount(ListOverview, {
      props: { today, tab: "closed", lists: [], history: [], failed: false },
      global: { stubs: { Teleport: true } },
    });
    expect(wrapper.text()).toContain("履歴なし");
    expect(wrapper.text()).not.toContain("利用中のリストなし");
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

describe("S-15 その他", () => {
  const active = {
    name: "11月23日（月）",
    storeId: storeId("s1"),
    status: "active" as const,
  };
  const labels = (wrapper: ReturnType<typeof mount>) =>
    wrapper.findAll("button.action").map((b) => b.text());

  it("利用中は購入先の変更・未購入の引き継ぎ・買い物を終える・リストを削除", async () => {
    const wrapper = mount(ListActionsSheet, {
      attachTo: document.body,
      props: { open: true, list: active },
    });
    expect(labels(wrapper)).toEqual([
      "購入先を変更",
      "未購入を新しいリストへ",
      "買い物を終える",
      "リストを削除",
    ]);
    for (const button of wrapper.findAll("button.action").slice(1))
      await button.trigger("click");
    expect(wrapper.emitted("carryOver")).toHaveLength(1);
    expect(wrapper.emitted("finish")).toHaveLength(1);
    expect(wrapper.emitted("delete")).toHaveLength(1);
  });

  it("終了済みは未購入の引き継ぎと履歴の削除だけ", () => {
    const wrapper = mount(ListActionsSheet, {
      attachTo: document.body,
      props: {
        open: true,
        list: { ...active, status: "closed", storeNameAtClose: "店" },
      },
    });
    expect(labels(wrapper)).toEqual(["未購入を新しいリストへ", "履歴を削除"]);
  });

  it("オフラインでは灰色にし、押しても操作しない", async () => {
    document.documentElement.style.setProperty("--dur-toast", "3200ms");
    const wrapper = mount(ListActionsSheet, {
      attachTo: document.body,
      props: { open: true, list: active, unavailableReason: "使えません" },
    });
    const finish = wrapper.findAll("button.action")[2];
    expect(finish?.attributes("aria-disabled")).toBe("true");
    await finish?.trigger("click");
    expect(wrapper.emitted("finish")).toBeUndefined();
    document.documentElement.style.removeProperty("--dur-toast");
  });
});

describe("反映されていません（ui.md 6.1）", () => {
  const checks = [
    { listName: "11月23日（月）", itemName: "牛乳", reason: "closed" as const },
    { listName: "週末", itemName: "卵", reason: "deleted" as const },
  ];

  it("件数を出し、［確認］で商品と理由を示し、閉じたら確認したものとする", async () => {
    const wrapper = mount(UnreflectedBar, {
      attachTo: document.body,
      props: { checks },
    });
    expect(wrapper.get("[role=status]").text()).toMatch(
      /^2件 反映されていません\s*確認$/,
    );
    await wrapper.get(".unreflected-button").trigger("click");
    expect(
      wrapper
        .findAll(".unreflected-item")
        .map((i) => [
          i.get(".unreflected-name").text(),
          i.get(".unreflected-reason").text(),
        ]),
    ).toEqual([
      ["牛乳", "『11月23日（月）』は終了済み"],
      ["卵", "『週末』は削除済み"],
    ]);
    expect(wrapper.emitted("acknowledge")).toBeUndefined();
    await wrapper.get("button[aria-label='閉じる']").trigger("click");
    expect(wrapper.emitted("acknowledge")).toEqual([[checks]]);
  });

  it("開いた後に増えたものは、閉じても確認したものにしない", async () => {
    const wrapper = mount(UnreflectedBar, {
      attachTo: document.body,
      props: { checks: checks.slice(0, 1) },
    });
    await wrapper.get(".unreflected-button").trigger("click");
    await wrapper.setProps({ checks });
    expect(wrapper.findAll(".unreflected-item")).toHaveLength(1);
    await wrapper.get("button[aria-label='閉じる']").trigger("click");
    expect(wrapper.emitted("acknowledge")).toEqual([[checks.slice(0, 1)]]);
  });

  it("なければ帯を出さない", () => {
    const wrapper = mount(UnreflectedBar, { props: { checks: [] } });
    expect(wrapper.find("[role=status]").exists()).toBe(false);
  });
});

describe("S-18 未購入を新しいリストへ", () => {
  const base = {
    quantity: 1,
    assigneeUid: uid("a"),
    purchased: false,
    lastOpId: "a:op",
  };
  const items = [
    { ...base, id: itemId("i2"), name: "豆腐", createdAt: new Date(2) },
    { ...base, id: itemId("i1"), name: "牛乳", createdAt: new Date(1) },
    {
      ...base,
      id: itemId("i3"),
      name: "卵",
      purchased: true,
      createdAt: new Date(3),
    },
  ];

  function screen() {
    return mount(CarryOverScreen, {
      attachTo: document.body,
      props: {
        state: {
          type: "ready",
          list: {
            name: "11月23日（月）",
            storeId: storeId("s1"),
            status: "closed",
            storeNameAtClose: "スーパー",
          },
          items,
        },
        storeName: null,
        members: [{ uid: uid("a"), nickname: "太郎" }],
        viewerUid: uid("a"),
        today,
      },
    });
  }

  it("未購入だけを追加順に全選択で出し、外したものを除いて作成を求める", async () => {
    const wrapper = screen();
    const rows = wrapper.findAll("button.row");
    expect(rows.map((r) => r.find(".name").text())).toEqual(["牛乳", "豆腐"]);
    expect(rows.map((r) => r.attributes("aria-pressed"))).toEqual([
      "true",
      "true",
    ]);
    // 購入先がなければ、終了時の購入先名を出す。
    expect(wrapper.find(".store").attributes("aria-label")).toBe(
      "購入先 スーパー（変更不可）",
    );
    expect(wrapper.text()).toContain("11月24日（火）");

    await rows[1]?.trigger("click");
    expect(wrapper.text()).toContain("未購入 1/2");
    await wrapper.find("button.app-button-primary").trigger("click");
    expect(wrapper.emitted("create")).toEqual([
      [{ selectedIds: new Set([itemId("i1")]), name: "" }],
    ]);
  });

  it("1品も選んでいなければ作成を求めない", async () => {
    document.documentElement.style.setProperty("--dur-toast", "3200ms");
    const wrapper = screen();
    for (const row of wrapper.findAll("button.row")) await row.trigger("click");
    const create = wrapper.find("button.app-button-primary");
    expect(create.text()).toBe("0品で新しいリストを作成");
    expect(create.attributes("aria-disabled")).toBe("true");
    await create.trigger("click");
    expect(wrapper.emitted("create")).toBeUndefined();
    document.documentElement.style.removeProperty("--dur-toast");
  });
});
