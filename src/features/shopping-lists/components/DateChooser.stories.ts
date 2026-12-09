import { argRef } from "../../../../.storybook/args";
import preview from "../../../../.storybook/preview";
import DateChooser from "./DateChooser.vue";

const today = { year: 2026, month: 12, day: 9 };

const meta = preview.meta({
  title: "買い物リスト/DateChooser",
  component: DateChooser,
  decorators: [
    () => ({
      template: '<div style="padding: var(--space-4)"><story /></div>',
    }),
  ],
  args: { today, modelValue: { year: 2026, month: 12, day: 10 } },
  render: (args) => ({
    components: { DateChooser },
    setup() {
      return { args, date: argRef(() => args.modelValue) };
    },
    template: '<DateChooser v-bind="args" v-model="date" />',
  }),
});

/** 日付を押すとカレンダーを開く。 */
export const Tomorrow = meta.story();

export const OtherDay = meta.story({
  args: { modelValue: { year: 2026, month: 12, day: 24 } },
});
