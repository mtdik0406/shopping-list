import preview from "../../../.storybook/preview";
import SubPageHeader from "./SubPageHeader.vue";

const meta = preview.meta({
  title: "共通部品/SubPageHeader",
  component: SubPageHeader,
  decorators: [
    () => ({
      template: '<div style="padding: 0 var(--space-4)"><story /></div>',
    }),
  ],
  args: { title: "購入先", backLabel: "設定に戻る" },
});

export const Default = meta.story();

export const LongTitle = meta.story({
  args: { title: "グループとアカウントのデータを書き出す" },
});
