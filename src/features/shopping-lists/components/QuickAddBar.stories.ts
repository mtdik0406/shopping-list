import { withScreenToast } from "../../../../.storybook/decorators";
import { argRef } from "../../../../.storybook/args";
import preview from "../../../../.storybook/preview";
import QuickAddBar from "./QuickAddBar.vue";
import type { ListItem } from "../domain/item";
import type { StapleChoice } from "../domain/quick-add";

const storeId = "store-1" as StapleChoice["storeId"];

const staples: StapleChoice[] = [
  { storeId, name: "牛乳", usualQty: 2 },
  { storeId, name: "納豆", usualQty: 1 },
  { storeId, name: "食パン", usualQty: 1 },
  { storeId, name: "卵", usualQty: 1 },
];

const items: ListItem[] = [
  {
    id: "item-1" as ListItem["id"],
    name: "卵",
    quantity: 1,
    assigneeUid: "uid-1" as ListItem["assigneeUid"],
    purchased: false,
    createdAt: null,
    lastOpId: "op-1",
  },
];

const meta = preview.meta({
  title: "買い物リスト/QuickAddBar",
  component: QuickAddBar,
  decorators: [withScreenToast],
  args: { text: "", storeId, storeName: "スーパー", staples, items },
  render: (args) => ({
    components: { QuickAddBar },
    setup() {
      return { args, text: argRef(() => args.text) };
    },
    template: '<QuickAddBar v-bind="args" v-model:text="text" />',
  }),
});

/** 入力欄を押すと、リストにない定番を候補に出す。 */
export const Default = meta.story();

export const Typed = meta.story({ args: { text: "牛" } });

/** 追加を送り、まだリストに届いていない定番は候補に出さない。 */
export const Sent = meta.story({ args: { sentKeys: new Set(["牛乳"]) } });

export const WithError = meta.story({
  args: { text: "牛乳", error: "追加できませんでした" },
});

/** 押すと理由をトーストで出す。 */
export const Unavailable = meta.story({
  args: { unavailableReason: "オフラインのため、今は追加できません" },
});
