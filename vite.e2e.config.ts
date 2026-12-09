import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vite";

export default defineConfig({
  root: fileURLToPath(new URL("./tests/e2e/poc-01/client", import.meta.url)),
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  server: {
    // 端末のページは、root の外にある PoC-01 の操作（tests/support/operations/lists.ts）を読み込む。
    fs: { allow: [fileURLToPath(new URL(".", import.meta.url))] },
    // オフラインの試験では SDK の接続失敗の警告が大量に出て、試験の結果が読みにくくなる。
    forwardConsole: false,
  },
});
