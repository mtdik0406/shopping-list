import type { Decorator } from "@storybook/vue3-vite";
import AppToast from "../src/shared/components/AppToast.vue";

/** App.vue と同じく、画面の下端の上にトーストを出す。 */
export const withScreenToast: Decorator = (story) => ({
  components: { story, AppToast },
  template: `
    <div style="display: grid; grid-template-rows: 1fr auto; min-height: 100dvh">
      <div style="padding: var(--space-4)"><story /></div>
      <div style="position: sticky; bottom: 0"><AppToast :layer="0" /></div>
    </div>
  `,
});

export const withPadding: Decorator = (story) => ({
  components: { story },
  template: '<div style="padding: var(--space-4)"><story /></div>',
});
