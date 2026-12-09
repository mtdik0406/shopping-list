import { existsSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";
import vue from "@vitejs/plugin-vue";
import { VitePWA } from "vite-plugin-pwa";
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

// 開発用プロジェクトへのデプロイ（deploy-dev.yml）では、ホーム画面・タブ・画面の見出しで本番用と見分けられる名前にする。
// ホーム画面の名前は端末が末尾を切ることがあるので、見分ける語を先頭に置く。
const variant = process.env.APP_VARIANT ?? "";
if (variant !== "" && variant !== "dev")
  throw new Error(`APP_VARIANT は dev か空にする：${variant}`);
const appName = variant === "dev" ? "買い物リスト（開発）" : "買い物リスト";
const appShortName = variant === "dev" ? "開発 買い物リスト" : "買い物リスト";
const TITLE = /<title>[^<]*<\/title>/;

// 画面反映の時間の計測（validation.md PoC-03）は開発用のビルドだけに含める。本番用のビルドに、次のファイルのコードが
// 入っていたら失敗にする。ファイルの名前が変わると確かめが空振りするので、ないときも失敗にする。
const devTiming = variant === "dev";
const DEV_TIMING_SOURCES = [
  "src/app/providers/render-timing.ts",
  "src/app/pages/RenderTimingPage.vue",
  "src/app/components/RenderTimingLink.vue",
  "src/app/composables/render-timing-summary.ts",
  "src/app/components/RenderTimingScreen.vue",
].map((source) => fileURLToPath(new URL(`./${source}`, import.meta.url)));

export default defineConfig({
  define: {
    __APP_NAME__: JSON.stringify(appName),
    __DEV_TIMING__: JSON.stringify(devTiming),
  },
  server: authEmulatorProxy,
  preview: authEmulatorProxy,
  plugins: [
    vue(),
    {
      name: "app-name",
      transformIndexHtml(html) {
        if (!TITLE.test(html)) throw new Error("index.html に <title> がない");
        return html.replace(TITLE, `<title>${appName}</title>`);
      },
    },
    {
      name: "dev-timing-excluded",
      apply: "build",
      generateBundle(_, bundle) {
        if (devTiming) return;
        for (const source of DEV_TIMING_SOURCES)
          if (!existsSync(source)) this.error(`${source} がない`);
        for (const file of Object.values(bundle))
          if (file.type === "chunk")
            for (const [id, module] of Object.entries(file.modules))
              if (
                DEV_TIMING_SOURCES.includes(id.split("?")[0] ?? "") &&
                module.renderedLength > 0
              )
                this.error(
                  `本番用のビルドに開発用の計測が入っている：${file.fileName}（${id}）`,
                );
      },
    },
    VitePWA({
      // autoUpdate は表示中の画面も再読み込みする。反映の時機は src/app/providers/service-worker.ts で決める。
      registerType: "prompt",
      manifest: {
        name: appName,
        short_name: appShortName,
        lang: "ja",
        start_url: "/",
        scope: "/",
        display: "standalone",
        // tokens.css の --color-bg
        background_color: "#F8F6F1",
        theme_color: "#F8F6F1",
        icons: [
          { src: "pwa-64x64.png", sizes: "64x64", type: "image/png" },
          { src: "pwa-192x192.png", sizes: "192x192", type: "image/png" },
          { src: "pwa-512x512.png", sizes: "512x512", type: "image/png" },
          {
            src: "pwa-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      includeAssets: ["favicon.ico", "apple-touch-icon-180x180.png"],
      workbox: {
        // Redirect のログインが開くページ（Hosting の /__/auth/、Auth Emulator の /emulator/auth/）を
        // index.html で置き換えない。
        navigateFallbackDenylist: [/^\/__\//, /^\/emulator\//],
        runtimeCaching: [
          {
            // 丸ゴシックは 120 余りのファイル（計 2 MB 余り）に分かれるので、事前に全部は保存せず、読み込んだ分を保存する。
            urlPattern: /\/assets\/.+\.woff2$/,
            handler: "CacheFirst",
            options: {
              cacheName: "fonts",
              expiration: { maxEntries: 200, purgeOnQuotaError: true },
            },
          },
        ],
      },
    }),
  ],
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
    setupFiles: ["tests/unit/setup.ts"],
  },
});
