import { mount } from "@vue/test-utils";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import AppButton from "@/shared/components/AppButton.vue";
import { currentToast, dismissToast } from "@/shared/components/toast";
import { loadTokens } from "./load-tokens";

beforeAll(loadTokens);

afterEach(() => {
  if (currentToast.value) dismissToast(currentToast.value.id);
});

describe("AppButton", () => {
  it("押すと click を出す", async () => {
    const wrapper = mount(AppButton, {
      props: { variant: "primary" },
      slots: { default: "保存" },
    });

    await wrapper.get("button").trigger("click");

    expect(wrapper.emitted("click")).toHaveLength(1);
    expect(wrapper.get("button").attributes("type")).toBe("button");
  });

  it("押せない理由があると、押しても click を出さず、理由をトーストで出す", async () => {
    const wrapper = mount(AppButton, {
      props: {
        variant: "primary",
        unavailableReason: "オフラインのため使えません",
      },
      slots: { default: "保存" },
    });
    const button = wrapper.get("button");

    await button.trigger("click");

    expect(wrapper.emitted("click")).toBeUndefined();
    expect(currentToast.value?.message).toBe("オフラインのため使えません");
    expect(button.attributes("aria-disabled")).toBe("true");
    expect(button.attributes("disabled")).toBeUndefined();
  });

  it("押せない理由があると、送信のボタンでもフォームを送信しない", async () => {
    let submitted = false;
    const wrapper = mount(
      {
        components: { AppButton },
        template: `<form @submit.prevent="onSubmit"><AppButton variant="primary" type="submit" unavailable-reason="理由">送信</AppButton></form>`,
        methods: {
          onSubmit() {
            submitted = true;
          },
        },
      },
      { attachTo: document.body },
    );

    await wrapper.get("button").trigger("click");

    expect(submitted).toBe(false);
    wrapper.unmount();
  });
});
