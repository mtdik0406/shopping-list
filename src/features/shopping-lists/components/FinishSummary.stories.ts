import { withScreenToast } from "../../../../.storybook/decorators";
import { argRef } from "../../../../.storybook/args";
import preview from "../../../../.storybook/preview";
import FinishSummary from "./FinishSummary.vue";
import AppButton from "@/shared/components/AppButton.vue";

const meta = preview.meta({
  title: "買い物リスト/FinishSummary",
  component: FinishSummary,
  decorators: [withScreenToast],
  args: { open: true, purchased: 7, remaining: 2 },
  render: (args) => ({
    components: { AppButton, FinishSummary },
    setup() {
      return { args, open: argRef(() => args.open) };
    },
    template: `
      <AppButton variant="secondary" @click="open = true">開く</AppButton>
      <FinishSummary v-bind="args" v-model:open="open" />
    `,
  }),
});

export const WithRemaining = meta.story();

export const AllPurchased = meta.story({ args: { remaining: 0 } });
