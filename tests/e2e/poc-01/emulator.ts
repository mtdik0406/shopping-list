/// <reference lib="dom" />
import {
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import type { BrowserContext, Page } from "@playwright/test";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  type Firestore,
} from "firebase/firestore";
import { expect } from "@playwright/test";
import type {
  ClientEvent,
  ClientOptions,
  Operation,
  Write,
} from "./client/protocol";

/** `firebase emulators:exec` が渡すプロジェクトと Emulator の場所。 */
function emulator() {
  const projectId = process.env.GCLOUD_PROJECT ?? "";
  const hostAndPort = process.env.FIRESTORE_EMULATOR_HOST ?? "";
  if (!projectId.startsWith("demo-")) {
    throw new Error(`demo- で始まるプロジェクトで実行すること: ${projectId}`);
  }
  const [host = "", port = ""] = hostAndPort.split(":");
  return {
    projectId,
    host,
    port: Number(port),
    origin: `http://${hostAndPort}`,
  };
}

let env: Promise<RulesTestEnvironment> | undefined;

function testEnv(): Promise<RulesTestEnvironment> {
  env ??= initializeTestEnvironment({ projectId: emulator().projectId });
  return env;
}

export async function writeAsAdmin(
  path: string,
  data: Record<string, unknown>,
) {
  await (
    await testEnv()
  ).withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore() as unknown as Firestore, path), data);
  });
}

export async function readAsAdmin(path: string) {
  let data: Record<string, unknown> | undefined;
  await (
    await testEnv()
  ).withSecurityRulesDisabled(async (context) => {
    data = (
      await getDoc(doc(context.firestore() as unknown as Firestore, path))
    ).data();
  });
  return data;
}

export async function countAsAdmin(collectionPath: string) {
  let count = 0;
  await (
    await testEnv()
  ).withSecurityRulesDisabled(async (context) => {
    count = (
      await getDocs(
        collection(context.firestore() as unknown as Firestore, collectionPath),
      )
    ).size;
  });
  return count;
}

/** ブラウザ上の Web SDK の端末。オフラインは、ブラウザの通信の遮断と Emulator への接続の拒否で作る。 */
export class Device {
  constructor(
    readonly context: BrowserContext,
    readonly page: Page,
    readonly options: ClientOptions,
  ) {}

  static async open(context: BrowserContext, uid: string, persistent: boolean) {
    const { projectId, host, port } = emulator();
    const device = new Device(context, await context.newPage(), {
      uid,
      projectId,
      host,
      port,
      persistent,
    });
    await device.start();
    return device;
  }

  async start() {
    await this.page.goto("/");
    await this.page.evaluate(
      (options) => window.client.start(options),
      this.options,
    );
  }

  async reload() {
    await this.page.reload();
    await this.page.evaluate(
      (options) => window.client.start(options),
      this.options,
    );
  }

  async goOffline() {
    await this.context.route(`${emulator().origin}/**`, (route) =>
      route.abort("internetdisconnected"),
    );
    await this.context.setOffline(true);
  }

  /** 再読み込みのためにページは取得できるが、Emulator には届かない状態。 */
  async restorePageNetwork() {
    await this.context.setOffline(false);
  }

  async goOnline() {
    await this.context.setOffline(false);
    await this.context.unrouteAll({ behavior: "ignoreErrors" });
  }

  watch(path: string) {
    return this.page.evaluate((target) => {
      window.client.watch(target);
    }, path);
  }

  commit(label: string, writes: Write[]) {
    return this.page.evaluate(
      ([name, list]) => {
        window.client.commit(name, list);
      },
      [label, writes] as const,
    );
  }

  run(label: string, operation: Operation) {
    return this.page.evaluate(
      ([name, op]) => {
        window.client.run(name, op);
      },
      [label, operation] as const,
    );
  }

  /** 操作の結果を待つ。 */
  async settled(label: string, timeout = 10_000) {
    let found: Extract<ClientEvent, { kind: "settled" }> | undefined;
    await expect
      .poll(
        async () => {
          found = (await this.events()).find(
            (event): event is Extract<ClientEvent, { kind: "settled" }> =>
              event.kind === "settled" && event.label === label,
          );
          return found !== undefined;
        },
        { timeout },
      )
      .toBe(true);
    if (!found) throw new Error(label);
    return found;
  }

  check(groupId: string, listId: string, itemId: string, purchased: boolean) {
    return this.page.evaluate(
      ([g, l, i, p]) => {
        window.client.check(g, l, i, p);
      },
      [groupId, listId, itemId, purchased] as const,
    );
  }

  /** 送信待ちがなくなるのを待ち、操作記録の結果が決まるまで照合を繰り返す。 */
  async reconcile() {
    await this.page.evaluate(() => {
      window.client.reconcile();
    });
    let records:
      Extract<ClientEvent, { kind: "reconciled" }>["records"] | undefined;
    await expect
      .poll(async () => {
        const events = await this.events();
        const failure = events.find(
          (e) => e.kind === "settled" && e.label === "照合",
        );
        if (failure) throw new Error(JSON.stringify(failure));
        records = events.findLast((e) => e.kind === "reconciled")?.records;
        if (records?.some((r) => r.state === "pending")) {
          await this.page.evaluate(() => {
            window.client.reconcile();
          });
          return false;
        }
        return records !== undefined;
      })
      .toBe(true);
    return records ?? [];
  }

  records() {
    return this.page.evaluate(() => window.client.records());
  }

  waitForPendingWrites() {
    return this.page.evaluate(() => {
      window.client.waitForPendingWrites();
    });
  }

  events(): Promise<ClientEvent[]> {
    return this.page.evaluate(() => window.client.events());
  }
}
