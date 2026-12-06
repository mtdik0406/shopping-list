import { onMounted, ref } from "vue";
import { withScreenToast } from "../../../.storybook/decorators";
import { argRef } from "../../../.storybook/args";
import preview from "../../../.storybook/preview";
import AppButton from "./AppButton.vue";
import AppTextField from "./AppTextField.vue";
import BottomSheet from "./BottomSheet.vue";
import { showToast } from "./toast";

const meta = preview.meta({
  title: "共通部品/BottomSheet",
  component: BottomSheet,
  decorators: [withScreenToast],
  args: { open: true, title: "購入先を追加" },
  render: (args) => ({
    components: { AppButton, AppTextField, BottomSheet },
    setup() {
      return { args, open: argRef(() => args.open), name: ref("") };
    },
    template: `
      <AppButton variant="secondary" @click="open = true">開く</AppButton>
      <BottomSheet v-bind="args" v-model:open="open">
        <AppTextField v-model="name" label="名前" />
        <AppButton variant="primary" block style="margin-top: var(--space-5)">
          追加する
        </AppButton>
      </BottomSheet>
    `,
  }),
});

export const Default = meta.story();

/** 押せないボタンを押すと、シートの中の上にトーストを出す。 */
export const ToastInSheet = meta.story({
  render: (args) => ({
    components: { AppButton, AppTextField, BottomSheet },
    setup() {
      onMounted(() => {
        showToast("名前を入れてください");
      });
      return { args, open: argRef(() => args.open), name: ref("") };
    },
    template: `
      <BottomSheet v-bind="args" v-model:open="open">
        <AppTextField v-model="name" label="名前" error="名前を入れてください" />
        <AppButton
          variant="primary"
          block
          unavailable-reason="名前を入れてください"
          style="margin-top: var(--space-5)"
        >
          追加する
        </AppButton>
      </BottomSheet>
    `,
  }),
});
