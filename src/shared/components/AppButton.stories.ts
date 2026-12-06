import { withScreenToast } from "../../../.storybook/decorators";
import preview from "../../../.storybook/preview";
import AppButton from "./AppButton.vue";

const meta = preview.meta({
  title: "共通部品/AppButton",
  component: AppButton,
  decorators: [withScreenToast],
  args: { variant: "primary" },
  render: (args) => ({
    components: { AppButton },
    setup: () => ({ args }),
    template: '<AppButton v-bind="args">追加する</AppButton>',
  }),
});

export const Primary = meta.story();

export const Secondary = meta.story({ args: { variant: "secondary" } });

export const Danger = meta.story({ args: { variant: "danger" } });

export const Ghost = meta.story({ args: { variant: "ghost" } });

export const Block = meta.story({ args: { block: true } });

/** 押すと理由をトーストで出す。 */
export const Unavailable = meta.story({
  args: { unavailableReason: "オフラインのため、今は追加できません" },
});
