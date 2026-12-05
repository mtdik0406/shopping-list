import { defineConfig, devices } from '@playwright/test'

const APP_PORT = 4173
const POC_CLIENT_PORT = 4174

export default defineConfig({
  testDir: 'tests/e2e',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      testIgnore: 'poc-01/**',
      use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${String(APP_PORT)}` },
    },
    ...(['chromium', 'webkit'] as const).map((browser) => ({
      name: `poc-01-${browser}`,
      testMatch: 'poc-01/**/*.spec.ts',
      use: {
        ...devices[browser === 'chromium' ? 'Desktop Chrome' : 'Desktop Safari'],
        baseURL: `http://localhost:${String(POC_CLIENT_PORT)}`,
      },
    })),
  ],
  webServer: [
    {
      command: `pnpm run build && pnpm exec vite preview --port ${String(APP_PORT)} --strictPort`,
      url: `http://localhost:${String(APP_PORT)}`,
      reuseExistingServer: false,
    },
    {
      command: `pnpm exec vite --config vite.e2e.config.ts --port ${String(POC_CLIENT_PORT)} --strictPort`,
      url: `http://localhost:${String(POC_CLIENT_PORT)}`,
      reuseExistingServer: false,
    },
  ],
})
