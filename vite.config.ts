import { fileURLToPath, URL } from "node:url";
import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vitest/config";

// E2E と dev:emulator では、Auth Emulator をアプリと同じオリジンから使う。オリジンが違うと、WebKit が
// ログインの結果を受け渡す iframe のストレージを分け、Redirect のログインが完了しない。
// 本番で authDomain をアプリのドメインにする（redirect-best-practices）のと同じ形にする。
const authEmulator = process.env.AUTH_EMULATOR_PROXY_TARGET;
const authEmulatorProxy = authEmulator
  ? {
      proxy: Object.fromEntries(
        [
          "/emulator/auth",
          "/identitytoolkit.googleapis.com",
          "/securetoken.googleapis.com",
        ].map((path) => [path, authEmulator]),
      ),
    }
  : {};

export default defineConfig({
  server: authEmulatorProxy,
  preview: authEmulatorProxy,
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
    rolldownOptions: {
      output: {
        codeSplitting: {
          // Firebase の SDK は1つにまとめると 500 kB を超えるので、Auth と Firestore を分ける。
          groups: [
            {
              name: "firebase-auth",
              test: /node_modules[\\/]@firebase[\\/]auth/,
            },
            {
              name: "firebase-firestore",
              test: /node_modules[\\/]@firebase[\\/]firestore/,
            },
          ],
        },
      },
    },
  },
  test: {
    environment: "jsdom",
    include: ["tests/unit/**/*.spec.ts"],
  },
});
