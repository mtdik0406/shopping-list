import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import AppTextField from "@/shared/components/AppTextField.vue";

describe("AppTextField", () => {
  it("ラベルで入力欄を名付け、入力を v-model に返す", async () => {
    const wrapper = mount(AppTextField, {
      props: {
        label: "呼び名",
        modelValue: "",
        "onUpdate:modelValue": (value: string) =>
          wrapper.setProps({ modelValue: value }),
      },
    });
    const input = wrapper.get("input");

    expect(wrapper.get("label").attributes("for")).toBe(input.attributes("id"));

    await input.setValue("花子");

    expect(wrapper.props("modelValue")).toBe("花子");
  });

  it("誤りがあると、入力欄に誤りの文言を関連付ける", () => {
    const wrapper = mount(AppTextField, {
      props: { label: "呼び名", modelValue: "", error: "20文字以内" },
    });
    const input = wrapper.get("input");
    const describedBy = input.attributes("aria-describedby");

    expect(input.attributes("aria-invalid")).toBe("true");
    expect(describedBy).toBeDefined();
    expect(wrapper.get(`[id="${describedBy ?? ""}"]`).text()).toBe(
      "20文字以内",
    );
  });

  it("属性を入力欄に渡す", () => {
    const wrapper = mount(AppTextField, {
      props: { label: "宛先", modelValue: "", type: "email" },
      attrs: { autocomplete: "email" },
    });
    const input = wrapper.get("input");

    expect(input.attributes("type")).toBe("email");
    expect(input.attributes("autocomplete")).toBe("email");
    expect(
      wrapper.get(".text-field").attributes("autocomplete"),
    ).toBeUndefined();
  });
});
