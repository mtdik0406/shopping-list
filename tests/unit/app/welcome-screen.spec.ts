import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import WelcomeScreen from "@/features/groups/components/WelcomeScreen.vue";

function screen(initialNickname: string, notAllowed = false) {
  return mount(WelcomeScreen, {
    props: { initialNickname, notAllowed },
    attachTo: document.body,
  });
}

describe("S-02 はじめに", () => {
  it("呼び名の初期値は渡された表示名で、作成すると入力を渡す", async () => {
    const wrapper = screen("花子");
    expect(wrapper.get("input").element.value).toBe("花子");
    await wrapper.get("form").trigger("submit");
    expect(wrapper.emitted("create")).toEqual([["花子"]]);
  });

  it("20文字を超えると文字数を示し、作成できない", async () => {
    const wrapper = screen("あ".repeat(21));
    expect(wrapper.get(".text-field-error").text()).toBe(
      "20文字以内（いま21文字）",
    );
    expect(wrapper.get("button").attributes("aria-disabled")).toBe("true");
    await wrapper.get("form").trigger("submit");
    expect(wrapper.emitted("create")).toBeUndefined();

    await wrapper.get("input").setValue("あ".repeat(20));
    expect(wrapper.find(".text-field-error").exists()).toBe(false);
    expect(wrapper.get("button").attributes("aria-disabled")).toBeUndefined();
  });

  it("空白だけでは作成できない", async () => {
    const wrapper = screen("");
    await wrapper.get("input").setValue(" 　");
    expect(wrapper.get("button").attributes("aria-disabled")).toBe("true");
    expect(wrapper.find(".text-field-error").exists()).toBe(false);
    await wrapper.get("form").trigger("submit");
    expect(wrapper.emitted("create")).toBeUndefined();
  });

  it("作成を拒否されたら、何が起きたかとどうすればよいかを、焦点を移して出す", () => {
    const wrapper = screen("花子", true);
    const banner = wrapper.get(".error-banner");
    expect(banner.text()).toContain(
      "このアカウントではグループを作成できません",
    );
    expect(banner.text()).toContain("招待を受けて参加してください");
    expect(banner.attributes("role")).toBeUndefined();
    expect(banner.attributes("aria-live")).toBeUndefined();
    expect(document.activeElement).toBe(banner.element);
    wrapper.unmount();
  });

  it("拒否されていなければ出さない", () => {
    const wrapper = screen("花子");
    expect(wrapper.find(".error-banner").exists()).toBe(false);
    wrapper.unmount();
  });

  it("抜けた・削除した後に端末の内容を消せていなければ、そのことと次に消し直すことを示す", () => {
    const wrapper = mount(WelcomeScreen, {
      props: { initialNickname: "花子", dataLeft: true },
    });
    expect(wrapper.text()).toContain(
      "この端末に保存したグループの内容を消せませんでした",
    );
    expect(wrapper.text()).toContain(
      "次にアプリを開いたときに、もう一度消します。",
    );
    wrapper.unmount();
  });
});
