import { withPadding } from "../../../../.storybook/decorators";
import { argRef } from "../../../../.storybook/args";
import preview from "../../../../.storybook/preview";
import ListNameField from "./ListNameField.vue";

const meta = preview.meta({
  title: "買い物リスト/ListNameField",
  component: ListNameField,
  decorators: [withPadding],
  args: { modelValue: "", dateName: "12月10日（木）" },
  render: (args) => ({
    components: { ListNameField },
    setup() {
      return { args, name: argRef(() => args.modelValue) };
    },
    template: '<ListNameField v-bind="args" v-model="name" />',
  }),
});

/** 「変更」を押すと入力欄を開く。 */
export const Default = meta.story();

/** 「変更」を押すと、入力欄の下に理由を出す。 */
export const WithError = meta.story({
  args: { modelValue: "あ".repeat(51), error: "名前は50文字以内" },
});
