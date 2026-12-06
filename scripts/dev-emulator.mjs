// scripts/with-emulator.mjs の中で、Emulator につないだ開発サーバーを起動する（pnpm run dev:emulator）。
// ログインは E2E と同じく、Auth Emulator をアプリと同じオリジンから使う（vite.config.ts）。
import { spawn } from "node:child_process";
import process from "node:process";

const {
  E2E_APP_PORT: port,
  GCLOUD_PROJECT: projectId,
  FIREBASE_AUTH_EMULATOR_HOST: authHost,
  FIRESTORE_EMULATOR_HOST: firestoreHost,
} = process.env;
if (!port || !projectId || !authHost || !firestoreHost) {
  console.error(
    "usage: pnpm run dev:emulator（scripts/with-emulator.mjs の中で実行する）",
  );
  process.exit(2);
}

const origin = `localhost:${port}`;
const child = spawn("vite", ["--port", port, "--strictPort"], {
  stdio: "inherit",
  env: {
    ...process.env,
    // .env.local の開発用プロジェクトの値を混ぜない。
    VITE_FIREBASE_API_KEY: "demo-api-key",
    VITE_FIREBASE_APP_ID: "",
    VITE_FIREBASE_PROJECT_ID: projectId,
    VITE_FIREBASE_AUTH_DOMAIN: origin,
    VITE_FIREBASE_AUTH_EMULATOR_HOST: origin,
    AUTH_EMULATOR_PROXY_TARGET: `http://${authHost}`,
    VITE_FIRESTORE_EMULATOR_HOST: firestoreHost,
  },
});
child.on("error", (error) => {
  console.error(
    `vite を起動できない（pnpm run から実行する）: ${error.message}`,
  );
  process.exit(1);
});
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(signal, () => child.kill(signal));
}
// Ctrl+C で止めるのは通常の終わり方なので、失敗として扱わない。
child.on("exit", (code) => process.exit(code ?? 0));
