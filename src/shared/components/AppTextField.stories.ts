import { ref } from "vue";
import preview from "../../../.storybook/preview";
import AppTextField from "./AppTextField.vue";

const meta = preview.meta({
  title: "共通部品/AppTextField",
  component: AppTextField,
  args: { label: "呼び名", modelValue: "" },
  render: (args) => ({
    components: { AppTextField },
    setup() {
      const { modelValue, ...rest } = args;
      return { rest, value: ref(modelValue) };
    },
    template: '<AppTextField v-bind="rest" v-model="value" />',
  }),
  decorators: [
    () => ({
      template: '<div style="padding: var(--space-4)"><story /></div>',
    }),
  ],
});

export const Empty = meta.story();

export const Filled = meta.story({ args: { modelValue: "花子" } });

export const WithError = meta.story({
  args: { modelValue: "", error: "呼び名を入れてください" },
});

export const Email = meta.story({
  args: { label: "宛先のメールアドレス", type: "email", modelValue: "" },
});
