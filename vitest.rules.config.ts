import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["tests/security-rules/**/*.spec.ts"],
    // すべてのファイルが同じ Emulator のデータを消して作り直すので、並行して実行しない。
    fileParallelism: false,
    // 同時の操作を繰り返す試験があるので長めにする。
    testTimeout: 300_000,
  },
});
