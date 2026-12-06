import { onMounted } from "vue";
import { withScreenToast } from "../../../.storybook/decorators";
import preview from "../../../.storybook/preview";
import AppButton from "./AppButton.vue";
import AppToast from "./AppToast.vue";
import { showToast, type ToastAction } from "./toast";

function toastStory(message: string, action?: ToastAction) {
  return () => ({
    components: { AppButton },
    setup() {
      const show = () => {
        showToast(message, action);
      };
      onMounted(show);
      return { show };
    },
    template:
      '<AppButton variant="secondary" @click="show">もう一度出す</AppButton>',
  });
}

const meta = preview.meta({
  title: "共通部品/AppToast",
  component: AppToast,
  decorators: [withScreenToast],
});

export const Message = meta.story({
  render: toastStory("リストを削除しました"),
});

export const WithUndo = meta.story({
  render: toastStory("納豆 を追加", {
    label: "取り消す",
    run: () => {
      showToast("取り消しました");
    },
  }),
});
