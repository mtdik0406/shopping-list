// Firestore と Authentication の Emulator を空いているポートで起動し、終わるまでコマンドを実行する。
// アプリのサーバーのポートも選び、E2E_APP_PORT・E2E_POC_CLIENT_PORT で渡す（playwright.config.ts と scripts/dev-emulator.mjs が読む）。
// worktree を並行して使っても、ポートを奪い合わず、ほかの worktree の Emulator に接続してデータを消すこともない。
// 使い方：node scripts/with-emulator.mjs <プロジェクトID> <コマンド> [コマンドに渡す引数...]
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import process from "node:process";

const [projectId, command, ...args] = process.argv.slice(2);
if (!projectId?.startsWith("demo-") || !command) {
  console.error(
    "usage: node scripts/with-emulator.mjs <demo-で始まるプロジェクトID> <コマンド> [引数...]",
  );
  process.exit(2);
}

// サーバーを同時に開いたまま番号を受け取り、同じ番号が返らないようにする。
async function freePorts(count) {
  const servers = await Promise.all(
    Array.from(
      { length: count },
      () =>
        new Promise((done, fail) => {
          const server = createServer();
          server.on("error", fail);
          server.listen(0, "127.0.0.1", () => done(server));
        }),
    ),
  );
  const ports = servers.map((server) => server.address().port);
  await Promise.all(
    servers.map((server) => new Promise((done) => server.close(done))),
  );
  return ports;
}

const base = JSON.parse(readFileSync("firebase.json", "utf8"));
const [firestore, auth, hub, logging, appPort, pocClientPort] =
  await freePorts(6);
const config = {
  ...base,
  firestore: { ...base.firestore, rules: resolve(base.firestore.rules) },
  emulators: {
    ...base.emulators,
    firestore: { ...base.emulators?.firestore, port: firestore },
    auth: { ...base.emulators?.auth, port: auth },
    hub: { port: hub },
    logging: { port: logging },
  },
};
const dir = mkdtempSync(join(tmpdir(), "shopping-list-emulator-"));
const configPath = join(dir, "firebase.json");
writeFileSync(configPath, JSON.stringify(config));

const quote = (arg) => `'${arg.replaceAll("'", `'\\''`)}'`;
const script = [command, ...args.map(quote)].join(" ");
const child = spawn(
  "firebase",
  [
    "emulators:exec",
    "--config",
    configPath,
    "--project",
    projectId,
    "--only",
    "firestore,auth",
    script,
  ],
  {
    stdio: "inherit",
    env: {
      ...process.env,
      E2E_APP_PORT: String(appPort),
      E2E_POC_CLIENT_PORT: String(pocClientPort),
    },
  },
);
child.on("error", (error) => {
  rmSync(dir, { recursive: true, force: true });
  console.error(
    `firebase を起動できない（pnpm run から実行する）: ${error.message}`,
  );
  process.exit(1);
});
// ラッパーだけにシグナルが届いても、Emulator と一時の設定が残らないように転送する。
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(signal, () => child.kill(signal));
}
child.on("exit", (code, signal) => {
  rmSync(dir, { recursive: true, force: true });
  process.exit(code ?? (signal ? 1 : 0));
});
