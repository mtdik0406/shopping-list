// scripts/with-emulator.mjs の中で、Emulator につないだ開発サーバーを起動する（pnpm run dev:emulator）。
// ログインは E2E と同じく、Auth Emulator をアプリと同じオリジンから使う（vite.config.ts）。
import { spawn } from "node:child_process";
import process from "node:process";

const port = process.env.E2E_APP_PORT;
const origin = `localhost:${port}`;
const child = spawn("vite", ["--port", port, "--strictPort"], {
  stdio: "inherit",
  env: {
    ...process.env,
    VITE_FIREBASE_API_KEY: "demo-api-key",
    VITE_FIREBASE_PROJECT_ID: process.env.GCLOUD_PROJECT,
    VITE_FIREBASE_AUTH_DOMAIN: origin,
    VITE_FIREBASE_AUTH_EMULATOR_HOST: origin,
    AUTH_EMULATOR_PROXY_TARGET: `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`,
    VITE_FIRESTORE_EMULATOR_HOST: process.env.FIRESTORE_EMULATOR_HOST,
  },
});
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(signal, () => child.kill(signal));
}
child.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
