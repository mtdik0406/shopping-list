import { argRef } from "../../../.storybook/args";
import preview from "../../../.storybook/preview";
import StoreChoice from "./StoreChoice.vue";

const stores = [
  { id: "s1", name: "スーパー", iconKey: "cart" },
  { id: "s2", name: "ドラッグストア", iconKey: "pill" },
  { id: "s3", name: "パン屋", iconKey: "bread" },
  { id: "s4", name: "商店街の八百屋さんとその隣の魚屋さん", iconKey: null },
];

const meta = preview.meta({
  title: "共通部品/StoreChoice",
  component: StoreChoice,
  decorators: [
    () => ({
      template: '<div style="padding: var(--space-4)"><story /></div>',
    }),
  ],
  args: { label: "購入先", stores, modelValue: "s1" },
  render: (args) => ({
    components: { StoreChoice },
    setup() {
      return { args, selected: argRef(() => args.modelValue) };
    },
    template: '<StoreChoice v-bind="args" v-model="selected" />',
  }),
});

export const Selected = meta.story();

export const Unselected = meta.story({ args: { modelValue: null } });
