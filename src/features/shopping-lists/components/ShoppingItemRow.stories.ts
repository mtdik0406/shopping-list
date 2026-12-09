import preview from "../../../../.storybook/preview";
import ShoppingItemRow from "./ShoppingItemRow.vue";
import type { ListItem } from "../domain/item";

const item: ListItem = {
  id: "item-1" as ListItem["id"],
  name: "牛乳",
  quantity: 2,
  assigneeUid: "uid-1" as ListItem["assigneeUid"],
  purchased: false,
  createdAt: null,
  lastOpId: "op-1",
};

const meta = preview.meta({
  title: "買い物リスト/ShoppingItemRow",
  component: ShoppingItemRow,
  decorators: [
    () => ({
      template:
        '<ul style="margin: 0; padding: var(--space-4); list-style: none"><story /></ul>',
    }),
  ],
  args: { item, locked: false },
});

export const Unpurchased = meta.story();

export const Purchased = meta.story({
  args: { item: { ...item, purchased: true } },
});

export const SingleQuantity = meta.story({
  args: { item: { ...item, quantity: 1 } },
});

export const WithAssignee = meta.story({
  args: { assignee: { type: "partner", nickname: "はなこ" } },
});

export const FormerAssignee = meta.story({
  args: { assignee: { type: "former" } },
});

export const Unsent = meta.story({
  args: { item: { ...item, purchased: true }, unsent: true },
});

export const Locked = meta.story({
  args: { item: { ...item, purchased: true }, locked: true },
});

export const Flash = meta.story({ args: { flash: 1 } });

export const LongName = meta.story({
  args: {
    item: { ...item, name: "国産大豆100%使用のひきわり納豆（からし付き）" },
    assignee: { type: "self" },
  },
});
