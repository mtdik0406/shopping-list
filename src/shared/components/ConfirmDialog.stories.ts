import { onMounted, ref } from "vue";
import { withScreenToast } from "../../../.storybook/decorators";
import preview from "../../../.storybook/preview";
import AppButton from "./AppButton.vue";
import ConfirmDialog from "./ConfirmDialog.vue";
import { showToast } from "./toast";

const meta = preview.meta({
  title: "共通部品/ConfirmDialog",
  component: ConfirmDialog,
  decorators: [withScreenToast],
  args: {
    open: true,
    title: "買い物を終えますか",
    message: "履歴に移り、変更できなくなります。",
    confirmLabel: "買い物を終える",
  },
  render: (args) => ({
    components: { AppButton, ConfirmDialog },
    setup() {
      const { open, ...rest } = args;
      return { rest, open: ref(open) };
    },
    template: `
      <AppButton variant="secondary" @click="open = true">開く</AppButton>
      <ConfirmDialog v-bind="rest" v-model:open="open" />
    `,
  }),
});

export const Confirm = meta.story();

export const Danger = meta.story({
  args: {
    title: "リストを削除しますか",
    message: "元に戻せません。",
    confirmLabel: "削除する",
    danger: true,
  },
});

/** モーダルの外側は操作できないので、トーストはモーダルの中に出す。 */
export const ToastInDialog = meta.story({
  render: (args) => ({
    components: { ConfirmDialog },
    setup() {
      onMounted(() => {
        showToast("オフラインのため、今は終えられません");
      });
      const { open, ...rest } = args;
      return { rest, open: ref(open) };
    },
    template: '<ConfirmDialog v-bind="rest" v-model:open="open" />',
  }),
});
