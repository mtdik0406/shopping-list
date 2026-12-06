import "@fontsource/zen-maru-gothic/700.css";
import "../src/shared/styles/tokens.css";
import "../src/shared/styles/base.css";
import { definePreview, setup } from "@storybook/vue3-vite";
import { createMemoryHistory, createRouter } from "vue-router";
import { currentToast, dismissToast } from "../src/shared/components/toast";

// AC-N04 の画面幅。高さは同じ幅の代表的な端末に合わせる。
const viewports = Object.fromEntries(
  (
    [
      [320, 568],
      [375, 667],
      [390, 844],
      [414, 896],
    ] as const
  ).map(([width, height]) => [
    `w${String(width)}`,
    {
      name: `${String(width)}px`,
      styles: { width: `${String(width)}px`, height: `${String(height)}px` },
      type: "mobile" as const,
    },
  ]),
);

// アプリの router は URL を書き換え、ログインの状態を読むので、下部タブの行き先だけを持つ router を使う。
setup((app) => {
  app.use(
    createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: "/", redirect: "/lists" },
        ...["/lists", "/staples", "/settings"].map((path) => ({
          path,
          component: { render: () => null },
        })),
      ],
    }),
  );
});

export default definePreview({
  addons: [],
  parameters: {
    layout: "fullscreen",
    viewport: { options: viewports },
  },
  initialGlobals: {
    viewport: { value: "w390", isRotated: false },
  },
  // トーストはモジュールの状態なので、前の Story のものを残さない。
  beforeEach() {
    return () => {
      const toast = currentToast.value;
      if (toast) dismissToast(toast.id);
    };
  },
});
