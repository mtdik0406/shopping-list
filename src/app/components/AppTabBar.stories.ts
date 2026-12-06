import { onMounted } from "vue";
import { useRouter } from "vue-router";
import preview from "../../../.storybook/preview";
import AppToast from "../../shared/components/AppToast.vue";
import { showToast } from "../../shared/components/toast";
import AppTabBar from "./AppTabBar.vue";

function at(path: string, toast?: string) {
  return () => ({
    components: { AppTabBar, AppToast },
    setup() {
      void useRouter().push(path);
      if (toast !== undefined) {
        onMounted(() => {
          showToast(toast);
        });
      }
    },
    // App.vue と同じく、トーストを下部タブの上に出す。
    template: `
      <div style="display: grid; grid-template-rows: 1fr auto; min-height: 100dvh">
        <div></div>
        <div style="position: sticky; bottom: 0">
          <AppToast :layer="0" />
          <AppTabBar />
        </div>
      </div>
    `,
  });
}

const meta = preview.meta({
  title: "アプリ/下部タブ",
  component: AppTabBar,
});

export const Lists = meta.story({ render: at("/lists") });

export const Staples = meta.story({ render: at("/staples") });

export const Settings = meta.story({ render: at("/settings") });

export const WithToast = meta.story({
  render: at("/lists", "リストを削除しました"),
});
