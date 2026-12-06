import { fileURLToPath, URL } from "node:url";
import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  build: {
    // 丸ゴシックは unicode-range で分けたファイルを、使う文字の分だけ読み込む。
    // 小さいファイルを CSS に埋め込むと、使わない分（woff の代わりの形式も含む）まで起動時に読み込む。
    assetsInlineLimit: (file) => (/\.woff2?$/.test(file) ? false : undefined),
  },
  test: {
    environment: "jsdom",
    include: ["tests/unit/**/*.spec.ts"],
  },
});
