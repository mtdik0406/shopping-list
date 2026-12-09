import preview from "../../../../.storybook/preview";
import UnreflectedBar from "./UnreflectedBar.vue";
import type { UnreflectedCheck } from "../domain/unreflected";

const checks: UnreflectedCheck[] = [
  { listName: "12月10日（木）", itemName: "牛乳", reason: "closed" },
  { listName: "週末のまとめ買い", itemName: "納豆", reason: "deleted" },
  { listName: "12月8日（火）", itemName: "食パン", reason: null },
];

const meta = preview.meta({
  title: "買い物リスト/UnreflectedBar",
  component: UnreflectedBar,
  decorators: [
    () => ({
      template: '<div style="padding: var(--space-4)"><story /></div>',
    }),
  ],
  args: { checks },
});

/** 「確認」で一覧を開き、閉じると確認したものとする。 */
export const Unreflected = meta.story();

export const Unknown = meta.story({ args: { kind: "unknown" } });
