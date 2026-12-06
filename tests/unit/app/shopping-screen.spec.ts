import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { nextTick } from "vue";
import { itemId, storeId, uid } from "../domain/ids";
import ShoppingScreen, {
  type ScreenState,
} from "@/features/shopping-lists/components/ShoppingScreen.vue";
import type { ListItem } from "@/features/shopping-lists/domain/item";
import type { ViewKey } from "@/features/shopping-lists/domain/shopping-view";

const members = [
  { uid: uid("a"), nickname: "太郎" },
  { uid: uid("b"), nickname: "花子" },
];

// 行は追加順なので、作った順に追加の時刻を進める。
let clock = 0;

function item(
  name: string,
  assignee: string,
  { purchased = false, quantity = 1 } = {},
): ListItem {
  return {
    id: itemId(name),
    name,
    quantity,
    assigneeUid: uid(assignee),
    purchased,
    createdAt: new Date(++clock),
    lastOpId: "a:op",
  };
}

function ready(items: ListItem[], closed = false): ScreenState {
  const base = { name: "11月23日（月）", storeId: storeId("s") };
  return {
    type: "ready",
    list: closed
      ? { ...base, status: "closed", storeNameAtClose: "前の店" }
      : { ...base, status: "active" },
    closedOn: closed ? "11月23日（月）" : null,
    items,
  };
}

function screen(
  state: ScreenState,
  viewKey: ViewKey = "self",
  who = members,
  unavailableReason?: string,
) {
  return mount(ShoppingScreen, {
    props: {
      state,
      storeName: "スーパー",
      members: who,
      viewerUid: uid("a"),
      viewKey,
      unavailableReason,
    },
  });
}

const tabTexts = (wrapper: ReturnType<typeof screen>) =>
  wrapper.findAll(".tab").map((t) => t.text().replace(/\s+/g, " "));

describe("S-12 買い物画面", () => {
  const items = [
    item("牛乳", "a", { quantity: 2 }),
    item("卵", "b"),
    item("パン", "c"),
    item("納豆", "a", { purchased: true }),
  ];

  it("切替は自分／相手の呼び名／すべてで、件数は未購入の数", () => {
    expect(tabTexts(screen(ready(items)))).toEqual([
      "自分 1",
      "花子 1",
      "すべて 3",
    ]);
  });

  it("相手がいないときは自分とすべてだけ", () => {
    expect(tabTexts(screen(ready(items), "self", members.slice(0, 1)))).toEqual(
      ["自分 1", "すべて 3"],
    );
  });

  it("自分の担当では担当を出さず、購入済みを分けて出す", () => {
    const wrapper = screen(ready(items));
    expect(wrapper.findAll(".name").map((n) => n.text())).toEqual([
      "牛乳",
      "納豆",
    ]);
    expect(wrapper.get(".section-head").text()).toBe("購入済み 1");
    expect(wrapper.find("[role=img][aria-label^='担当']").exists()).toBe(false);
    expect(wrapper.get(".progress-bar").attributes("aria-label")).toBe(
      "2品中1品をカゴに入れた",
    );
  });

  it("「すべて」では担当を示し、いない担当者は以前のメンバーとする", () => {
    const wrapper = screen(ready(items), "all");
    expect(
      wrapper
        .findAll("[role=img][aria-label^='担当']")
        .map((a) => [a.attributes("aria-label"), a.text()]),
    ).toEqual([
      ["担当 自分", "自"],
      ["担当 花子", "花"],
      ["担当 自分", "自"],
    ]);
    expect(wrapper.get(".former").text()).toBe("以前のメンバー");
  });

  it("チェックの読み上げに数量と状態を含め、押すと商品を渡す", async () => {
    const wrapper = screen(ready(items));
    const check = wrapper.get(".check");
    expect(check.attributes("aria-label")).toBe(
      "牛乳、2つ、未購入。購入済みにする",
    );
    expect(check.attributes("aria-pressed")).toBe("false");
    await check.trigger("click");
    expect(wrapper.emitted("toggle")).toEqual([[items[0]]]);
  });

  it("表示中の担当がそろうと「そろいました」、全部なら「全部そろいました」", () => {
    const partly = [item("牛乳", "a", { purchased: true }), item("卵", "b")];
    expect(screen(ready(partly)).get("[role=status]").text()).toBe(
      "そろいました",
    );
    const all = [item("牛乳", "a", { purchased: true })];
    expect(screen(ready(all)).get("[role=status]").text()).toBe(
      "全部そろいました",
    );
  });

  it("商品がなければ「商品なし」、表示中の担当になければ「未購入なし」", () => {
    expect(screen(ready([])).get(".empty").text()).toBe("商品なし");
    expect(
      screen(ready([item("卵", "b")]))
        .get(".empty")
        .text(),
    ).toBe("未購入なし");
  });

  it("終了済みでは終了の帯を出し、チェックできない", () => {
    const wrapper = screen(ready(items, true));
    expect(wrapper.get(".status-bar").text()).toBe("11月23日（月） 終了");
    expect(wrapper.get(".store-name").text()).toBe("前の店");
    expect(wrapper.get(".check").attributes("disabled")).toBeDefined();
  });

  it("読み込み中は切替を出し、行はスケルトン", () => {
    const wrapper = screen({ type: "loading" });
    expect(tabTexts(wrapper)).toEqual(["自分", "花子", "すべて"]);
    expect(wrapper.findAll(".skeleton")).toHaveLength(3);
  });

  it("読み込めなければ再読み込みを出す", async () => {
    const wrapper = screen({ type: "failed" });
    await wrapper.get("button.app-button").trigger("click");
    expect(wrapper.emitted("reload")).toHaveLength(1);
  });

  describe("買い物を終える（ui.md S-12）", () => {
    const finishButtons = (wrapper: ReturnType<typeof screen>) =>
      wrapper
        .findAll("button.app-button")
        .filter((b) => b.text() === "買い物を終える");

    it("何もチェックしていない間は出さない", () => {
      expect(finishButtons(screen(ready(items.slice(0, 3))))).toHaveLength(0);
    });

    it("1つ以上チェックしたら、リストの最後に枠線で出す", async () => {
      const wrapper = screen(ready(items));
      const [button, ...rest] = finishButtons(wrapper);
      expect(rest).toHaveLength(0);
      expect(button?.classes()).toContain("app-button-secondary");
      expect(wrapper.find(".finish-after-list").exists()).toBe(true);
      await button?.trigger("click");
      expect(wrapper.emitted("finish")).toHaveLength(1);
    });

    it("全部そろったら、下に墨で出し、リストの最後のボタンは消す", () => {
      const wrapper = screen(
        ready([item("牛乳", "a", { purchased: true })]),
        "partner",
      );
      const buttons = finishButtons(wrapper);
      expect(buttons).toHaveLength(1);
      expect(buttons[0]?.classes()).toContain("app-button-primary");
      expect(wrapper.find(".finish-bottom").exists()).toBe(true);
    });

    it("全部そろったときのボタンは、footer の上に置いて移す", async () => {
      const target = document.createElement("div");
      target.id = "footer-target";
      document.body.append(target);
      const wrapper = mount(ShoppingScreen, {
        props: {
          state: ready([item("牛乳", "a", { purchased: true })]),
          storeName: "スーパー",
          members,
          viewerUid: uid("a"),
          viewKey: "self",
          footerTarget: "#footer-target",
        },
        slots: { footer: '<p class="footer-bar">入力欄</p>' },
        attachTo: document.body,
      });
      await nextTick();
      expect([...target.children].map((child) => child.className)).toEqual([
        "finish-bottom",
        "footer-bar",
      ]);
      wrapper.unmount();
      target.remove();
    });

    it("オフラインでは灰色にし、押しても終えない", async () => {
      const wrapper = screen(ready(items), "self", members, "使えません");
      document.documentElement.style.setProperty("--dur-toast", "3200ms");
      const [button] = finishButtons(wrapper);
      expect(button?.attributes("aria-disabled")).toBe("true");
      await button?.trigger("click");
      expect(wrapper.emitted("finish")).toBeUndefined();
      document.documentElement.style.removeProperty("--dur-toast");
    });

    it("終了済みでは出さず、「…」は出す", () => {
      const wrapper = screen(
        ready([item("牛乳", "a", { purchased: true })], true),
      );
      expect(finishButtons(wrapper)).toHaveLength(0);
      expect(wrapper.find("[aria-label='その他']").exists()).toBe(true);
    });
  });
});
