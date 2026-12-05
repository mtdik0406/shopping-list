/// <reference lib="dom" />
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import type { BrowserContext, Page } from '@playwright/test'
import { doc, getDoc, setDoc, type Firestore } from 'firebase/firestore'
import type { ClientEvent, ClientOptions, Write } from './client/protocol'

/** `firebase emulators:exec` が渡すプロジェクトと Emulator の場所。 */
function emulator() {
  const projectId = process.env.GCLOUD_PROJECT ?? ''
  const hostAndPort = process.env.FIRESTORE_EMULATOR_HOST ?? ''
  if (!projectId.startsWith('demo-')) {
    throw new Error(`demo- で始まるプロジェクトで実行すること: ${projectId}`)
  }
  const [host = '', port = ''] = hostAndPort.split(':')
  return { projectId, host, port: Number(port), origin: `http://${hostAndPort}` }
}

let env: Promise<RulesTestEnvironment> | undefined

function testEnv(): Promise<RulesTestEnvironment> {
  env ??= initializeTestEnvironment({ projectId: emulator().projectId })
  return env
}

export async function writeAsAdmin(path: string, data: Record<string, unknown>) {
  await (
    await testEnv()
  ).withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore() as unknown as Firestore, path), data)
  })
}

export async function readAsAdmin(path: string) {
  let data: Record<string, unknown> | undefined
  await (
    await testEnv()
  ).withSecurityRulesDisabled(async (context) => {
    data = (await getDoc(doc(context.firestore() as unknown as Firestore, path))).data()
  })
  return data
}

/** ブラウザ上の Web SDK の端末。オフラインは、ブラウザの通信の遮断と Emulator への接続の拒否で作る。 */
export class Device {
  constructor(
    readonly context: BrowserContext,
    readonly page: Page,
    readonly options: ClientOptions,
  ) {}

  static async open(context: BrowserContext, uid: string, persistent: boolean) {
    const { projectId, host, port } = emulator()
    const device = new Device(context, await context.newPage(), {
      uid,
      projectId,
      host,
      port,
      persistent,
    })
    await device.start()
    return device
  }

  async start() {
    await this.page.goto('/')
    await this.page.evaluate((options) => window.client.start(options), this.options)
  }

  async reload() {
    await this.page.reload()
    await this.page.evaluate((options) => window.client.start(options), this.options)
  }

  async goOffline() {
    await this.context.route(`${emulator().origin}/**`, (route) =>
      route.abort('internetdisconnected'),
    )
    await this.context.setOffline(true)
  }

  /** 再読み込みのためにページは取得できるが、Emulator には届かない状態。 */
  async restorePageNetwork() {
    await this.context.setOffline(false)
  }

  async goOnline() {
    await this.context.setOffline(false)
    await this.context.unrouteAll({ behavior: 'ignoreErrors' })
  }

  watch(path: string) {
    return this.page.evaluate((target) => {
      window.client.watch(target)
    }, path)
  }

  commit(label: string, writes: Write[]) {
    return this.page.evaluate(
      ([name, list]) => {
        window.client.commit(name, list)
      },
      [label, writes] as const,
    )
  }

  waitForPendingWrites() {
    return this.page.evaluate(() => {
      window.client.waitForPendingWrites()
    })
  }

  events(): Promise<ClientEvent[]> {
    return this.page.evaluate(() => window.client.events())
  }
}
