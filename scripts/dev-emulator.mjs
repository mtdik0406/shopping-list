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

// Auth Emulator のログインの画面で選べるアカウントを1つ作り、グループを作れるよう許可リストに載せる。
// 画面で新しく足したアカウントは載らないので、作れないときの表示も試せる。
const creator = {
  localId: "dev-creator",
  email: "creator@example.com",
  displayName: "開発者",
};
async function asOwner(url, method, body) {
  const response = await fetch(url, {
    method,
    headers: {
      Authorization: "Bearer owner",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  // batchCreate は、アカウントごとの失敗を 200 の本文の error で返す。
  if (!response.ok || JSON.parse(text).error?.length) {
    console.error(`${method} ${url}: ${response.status} ${text}`);
    process.exit(1);
  }
}
await asOwner(
  `http://${authHost}/identitytoolkit.googleapis.com/v1/projects/${projectId}/accounts:batchCreate`,
  "POST",
  {
    users: [
      {
        ...creator,
        emailVerified: true,
        providerUserInfo: [
          {
            providerId: "google.com",
            rawId: creator.localId,
            email: creator.email,
            displayName: creator.displayName,
          },
        ],
      },
    ],
  },
);
await asOwner(
  `http://${firestoreHost}/v1/projects/${projectId}/databases/(default)/documents/allowedCreators/${creator.localId}`,
  "PATCH",
  { fields: {} },
);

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
