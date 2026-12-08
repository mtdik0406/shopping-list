import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { storeId } from "../domain/ids";
import QuickAddBar from "@/features/shopping-lists/components/QuickAddBar.vue";

const s1 = storeId("s1");

function bar(sentKeys?: ReadonlySet<string>) {
  return mount(QuickAddBar, {
    props: {
      text: "",
      "onUpdate:text": () => undefined,
      storeId: s1,
      storeName: "スーパー",
      staples: [{ storeId: s1, name: "牛乳", usualQty: 2 }],
      items: [],
      sentKeys,
    },
    attachTo: document.body,
  });
}

describe("QuickAddBar（ui.md S-12）", () => {
  it("候補を閉じた後も、入力すると候補を開き直す", async () => {
    const wrapper = bar();
    const input = wrapper.get("input");
    const suggestions = () => wrapper.find("[aria-label='スーパーの定番']");
    await input.trigger("focus");
    expect(suggestions().exists()).toBe(true);
    await wrapper.get("[aria-label='候補を閉じる']").trigger("click");
    expect(suggestions().exists()).toBe(false);
    await input.setValue("牛");
    expect(suggestions().exists()).toBe(true);
    wrapper.unmount();
  });

  it("候補を押すと、いつもの数量で追加する", async () => {
    const wrapper = bar();
    await wrapper.get("input").trigger("focus");
    await wrapper.get(".chip").trigger("click");
    expect(wrapper.emitted("add")).toEqual([["牛乳", 2]]);
    wrapper.unmount();
  });

  it("追加を送った定番は、候補に出さない", async () => {
    const wrapper = bar(new Set(["牛乳"]));
    await wrapper.get("input").trigger("focus");
    expect(wrapper.text()).toContain("定番はすべてリストにあります");
    wrapper.unmount();
  });
});
