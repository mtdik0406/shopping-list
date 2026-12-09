import { withPadding } from "../../../../.storybook/decorators";
import preview from "../../../../.storybook/preview";
import GroupDataLeftBanner from "./GroupDataLeftBanner.vue";

const meta = preview.meta({
  title: "グループ/GroupDataLeftBanner",
  component: GroupDataLeftBanner,
  decorators: [withPadding],
});

export const Default = meta.story();
