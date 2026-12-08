import preview from "../../../.storybook/preview";
import StoreIcon from "./StoreIcon.vue";
import { STORE_ICONS } from "./store-icons";

const meta = preview.meta({
  title: "共通部品/StoreIcon",
  component: StoreIcon,
  decorators: [
    () => ({
      template: '<div style="padding: var(--space-4)"><story /></div>',
    }),
  ],
  args: { iconKey: "cart" },
});

export const Default = meta.story();

/** 未設定のときは、お店のアイコンを出す。 */
export const Unset = meta.story({ args: { iconKey: null } });

export const Plain = meta.story({ args: { plain: true } });

export const AllIcons = meta.story({
  render: () => ({
    components: { StoreIcon },
    setup: () => ({ keys: Object.keys(STORE_ICONS) }),
    template: `
      <div style="display: flex; flex-wrap: wrap; gap: var(--space-2)">
        <StoreIcon v-for="key in keys" :key="key" :icon-key="key" />
      </div>
    `,
  }),
});
