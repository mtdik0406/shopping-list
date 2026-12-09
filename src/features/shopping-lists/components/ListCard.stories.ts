import preview from "../../../../.storybook/preview";
import ListCard from "./ListCard.vue";

const meta = preview.meta({
  title: "買い物リスト/ListCard",
  component: ListCard,
  decorators: [
    () => ({
      template: '<div style="padding: var(--space-4)"><story /></div>',
    }),
  ],
  args: {
    name: "12月10日（木）",
    storeName: "スーパー",
    iconKey: "cart",
    progress: { total: 7, purchased: 3, remaining: 4 },
  },
});

export const InProgress = meta.story();

export const Loading = meta.story({ args: { progress: undefined } });

export const Empty = meta.story({
  args: { progress: { total: 0, purchased: 0, remaining: 0 } },
});

export const Unsent = meta.story({ args: { unsent: true } });

export const History = meta.story({ args: { history: true } });

export const LongName = meta.story({
  args: {
    name: "年末年始の帰省のための手土産とおせちの材料",
    storeName: "商店街の八百屋さんとその隣の魚屋さん",
    iconKey: null,
  },
});
