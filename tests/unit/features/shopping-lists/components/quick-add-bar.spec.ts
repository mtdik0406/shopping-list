import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { storeId } from "../../../ids";
import QuickAddBar from "@/features/shopping-lists/components/QuickAddBar.vue";

const s1 = storeId("s1");

function bar(sentKeys?: ReadonlySet<string>) {
  const wrapper = mount(QuickAddBar, {
    props: {
      text: "",
      "onUpdate:text": (text: string) => wrapper.setProps({ text }),
      storeId: s1,
      storeName: "スーパー",
      staples: [{ storeId: s1, name: "牛乳", usualQty: 2 }],
      items: [],
      sentKeys,
    },
    attachTo: document.body,
  });
  return wrapper;
}

describe("QuickAddBar（ui.md S-12）", () => {
  it("閉じた候補は、入力しても開かず、入力欄を押すか↓で開く", async () => {
    const wrapper = bar();
    const input = wrapper.get("input");
    const suggestions = () => wrapper.find("[aria-label='スーパーの定番']");
    await input.trigger("focus");
    expect(suggestions().exists()).toBe(true);
    await wrapper.get("[aria-label='候補を閉じる']").trigger("click");
    expect(suggestions().exists()).toBe(false);
    await input.setValue("牛");
    expect(suggestions().exists()).toBe(false);
    await input.trigger("click");
    expect(suggestions().exists()).toBe(true);
    await input.trigger("keydown", { key: "Escape" });
    expect(suggestions().exists()).toBe(false);
    await input.trigger("keydown", { key: "ArrowDown" });
    expect(suggestions().exists()).toBe(true);
    wrapper.unmount();
  });

  it("押せる候補がなければ、候補を出さない", async () => {
    const wrapper = bar();
    const input = wrapper.get("input");
    await input.trigger("focus");
    await input.setValue("卵");
    expect(wrapper.find("[aria-label='スーパーの定番']").exists()).toBe(false);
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
    expect(wrapper.find("[aria-label='スーパーの定番']").exists()).toBe(false);
    wrapper.unmount();
  });
});
