import preview from "../../../../.storybook/preview";
import MemberAvatar from "./MemberAvatar.vue";

const meta = preview.meta({
  title: "買い物リスト/MemberAvatar",
  component: MemberAvatar,
  decorators: [
    () => ({
      template: '<div style="padding: var(--space-4)"><story /></div>',
    }),
  ],
  args: { label: { type: "self" } },
});

export const Self = meta.story();

export const Partner = meta.story({
  args: { label: { type: "partner", nickname: "はなこ" } },
});

export const Former = meta.story({ args: { label: { type: "former" } } });
