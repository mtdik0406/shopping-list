export interface ClientOptions {
  uid: string
  projectId: string
  host: string
  port: number
  persistent: boolean
}

export type Write =
  { type: 'update'; path: string; data: Record<string, unknown> } | { type: 'delete'; path: string }

export type ClientEvent =
  | {
      kind: 'snapshot'
      path: string
      exists: boolean
      data: Record<string, unknown> | null
      hasPendingWrites: boolean
      fromCache: boolean
    }
  | { kind: 'listen-error'; path: string; code: string }
  | { kind: 'commit-settled'; label: string; ok: boolean; code: string | null }
  | { kind: 'pending-writes-settled'; ok: boolean; code: string | null }

interface Client {
  start(options: ClientOptions): Promise<void>
  watch(path: string): void
  commit(label: string, writes: Write[]): void
  waitForPendingWrites(): void
  events(): ClientEvent[]
}

declare global {
  interface Window {
    client: Client
  }
}
