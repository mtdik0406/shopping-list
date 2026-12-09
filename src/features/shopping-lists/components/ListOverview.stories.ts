import { withScreenToast } from "../../../../.storybook/decorators";
import preview from "../../../../.storybook/preview";
import ListOverview, { type ListCardView } from "./ListOverview.vue";
import type { ListId } from "../domain/list";

const lists: ListCardView[] = [
  {
    id: "list-1" as ListId,
    name: "12月10日（木）",
    storeName: "スーパー",
    iconKey: "cart",
    progress: { total: 7, purchased: 3, remaining: 4 },
  },
  {
    id: "list-2" as ListId,
    name: "週末のまとめ買い",
    storeName: "ドラッグストア",
    iconKey: "pill",
    progress: { total: 2, purchased: 0, remaining: 2 },
    unsent: true,
  },
];

const meta = preview.meta({
  title: "買い物リスト/ListOverview",
  component: ListOverview,
  decorators: [
    withScreenToast,
    // 「＋ リスト」を、App.vue と同じく画面の右下に出す。
    (story) => ({
      components: { story },
      template: `
        <div style="padding-bottom: 72px">
          <story />
          <div style="position: fixed; right: var(--space-4); bottom: var(--space-4)">
            <div id="app-footer-action" />
          </div>
        </div>
      `,
    }),
  ],
  args: {
    today: { year: 2026, month: 12, day: 9 },
    tab: "active",
    lists,
    history: [
      {
        year: 2026,
        month: 12,
        lists: [
          {
            id: "list-3" as ListId,
            name: "12月5日（土）",
            storeName: "スーパー",
            iconKey: "cart",
            progress: { total: 5, purchased: 5, remaining: 0 },
          },
        ],
      },
    ],
    failed: false,
  },
});

export const Active = meta.story();

export const Loading = meta.story({
  args: { lists: undefined, history: undefined },
});

export const Empty = meta.story({ args: { lists: [], history: [] } });

/** 「＋ リスト」を押すと理由をトーストで出す。 */
export const Failed = meta.story({ args: { failed: true } });

export const History = meta.story({ args: { tab: "closed" } });

export const EmptyHistory = meta.story({
  args: { tab: "closed", history: [] },
});
