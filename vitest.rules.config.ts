import { fileURLToPath, URL } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["tests/security-rules/**/*.spec.ts"],
    // --changed で絞るとき、import のつながりに現れないので、変えたら全件を流す。
    forceRerunTriggers: [
      ...configDefaults.forceRerunTriggers,
      "**/vitest.rules.config.ts",
      "**/firestore.rules",
      "**/firebase.json",
      "**/scripts/with-emulator.mjs",
      "**/pnpm-lock.yaml",
    ],
    // すべてのファイルが同じ Emulator のデータを消して作り直すので、並行して実行しない。
    fileParallelism: false,
    // 同時の操作を繰り返す試験があるので長めにする。
    testTimeout: 300_000,
  },
});
