import { onMounted, onUnmounted } from "vue";
import preview from "../../../.storybook/preview";
import AppButton from "./AppButton.vue";
import ErrorNotice from "./ErrorNotice.vue";
import { clearError, showError } from "./error-notice";

function errorStory(title: string, description?: string) {
  return () => ({
    components: { AppButton, ErrorNotice },
    setup() {
      const show = () => {
        showError(title, description);
      };
      onMounted(show);
      // 失敗はモジュールの状態なので、次の Story に残さない。
      onUnmounted(clearError);
      return { show, clearError };
    },
    template: `
      <div style="display: grid; gap: var(--space-3); padding: var(--space-4)">
        <ErrorNotice :layer="0" />
        <div style="display: flex; gap: var(--space-2)">
          <AppButton variant="secondary" @click="show">もう一度出す</AppButton>
          <AppButton variant="ghost" @click="clearError">消す</AppButton>
        </div>
      </div>
    `,
  });
}

const meta = preview.meta({
  title: "共通部品/ErrorNotice",
  component: ErrorNotice,
});

export const WithDescription = meta.story({
  render: errorStory(
    "保存できませんでした",
    "通信できる場所で、もう一度お試しください",
  ),
});

export const WithoutDescription = meta.story({
  render: errorStory("削除できませんでした"),
});
