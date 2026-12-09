import preview from "../../../../.storybook/preview";
import GroupDataLeftBanner from "./GroupDataLeftBanner.vue";

const meta = preview.meta({
  title: "グループ/GroupDataLeftBanner",
  component: GroupDataLeftBanner,
  decorators: [
    () => ({
      template: '<div style="padding: var(--space-4)"><story /></div>',
    }),
  ],
});

export const Default = meta.story();
