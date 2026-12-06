import { defineConfig, devices } from "@playwright/test";

function port(name: string, fallback: number): number {
  const value = process.env[name];
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`${name} がポート番号ではない: "${value}"`);
  }
  return parsed;
}

const APP_PORT = port("E2E_APP_PORT", 4173);
const POC_CLIENT_PORT = port("E2E_POC_CLIENT_PORT", 4174);

export default defineConfig({
  testDir: "tests/e2e",
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    trace: "on-first-retry",
  },
  projects: [
    ...(["chromium", "webkit"] as const).map((browser) => ({
      name: browser,
      testIgnore: "poc-01/**",
      use: {
        ...devices[
          browser === "chromium" ? "Desktop Chrome" : "Desktop Safari"
        ],
        baseURL: `http://localhost:${String(APP_PORT)}`,
        // Service Worker が返す応答は page.route で止められない。
        serviceWorkers: "block" as const,
      },
    })),
    ...(["chromium", "webkit"] as const).map((browser) => ({
      name: `poc-01-${browser}`,
      testMatch: "poc-01/**/*.spec.ts",
      // 「何度実行しても同じ結果」を判定するので、再試行で通った試験を成功にしない。
      retries: 0,
      timeout: 120_000,
      expect: { timeout: 15_000 },
      use: {
        ...devices[
          browser === "chromium" ? "Desktop Chrome" : "Desktop Safari"
        ],
        baseURL: `http://localhost:${String(POC_CLIENT_PORT)}`,
      },
    })),
  ],
  webServer: [
    {
      command: `pnpm run build && pnpm exec vite preview --port ${String(APP_PORT)} --strictPort`,
      url: `http://localhost:${String(APP_PORT)}`,
      reuseExistingServer: false,
      // scripts/with-emulator.mjs が選んだ Emulator の場所を、ビルドしたアプリに埋め込む。
      env: {
        VITE_FIREBASE_API_KEY: "demo-api-key",
        VITE_FIREBASE_PROJECT_ID: process.env.GCLOUD_PROJECT ?? "",
        VITE_FIREBASE_AUTH_DOMAIN: `localhost:${String(APP_PORT)}`,
        VITE_FIREBASE_AUTH_EMULATOR_HOST: `localhost:${String(APP_PORT)}`,
        AUTH_EMULATOR_PROXY_TARGET: `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST ?? ""}`,
        VITE_FIRESTORE_EMULATOR_HOST: process.env.FIRESTORE_EMULATOR_HOST ?? "",
      },
    },
    {
      command: `pnpm exec vite --config vite.e2e.config.ts --port ${String(POC_CLIENT_PORT)} --strictPort`,
      url: `http://localhost:${String(POC_CLIENT_PORT)}`,
      reuseExistingServer: false,
    },
  ],
});
