import { withPadding } from "../../../.storybook/decorators";
import preview from "../../../.storybook/preview";
import ErrorBanner from "./ErrorBanner.vue";

const meta = preview.meta({
  title: "共通部品/ErrorBanner",
  component: ErrorBanner,
  decorators: [withPadding],
});

export const CannotCreateGroup = meta.story({
  args: {
    title: "このアカウントではグループを作成できません",
    description: "招待を受けて参加してください",
  },
});

export const WithoutDescription = meta.story({
  args: { title: "保存できませんでした" },
});
