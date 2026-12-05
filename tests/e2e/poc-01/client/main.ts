import { initializeApp } from 'firebase/app'
import {
  connectFirestoreEmulator,
  doc,
  initializeFirestore,
  memoryLocalCache,
  onSnapshot,
  persistentLocalCache,
  writeBatch,
  waitForPendingWrites,
  type Firestore,
} from 'firebase/firestore'
import type { ClientEvent, ClientOptions } from './protocol'

let db: Firestore | undefined
const log: ClientEvent[] = []

function firestore(): Firestore {
  if (!db) throw new Error('start() を先に呼ぶ')
  return db
}

function codeOf(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code
  return typeof code === 'string' ? code : String(error)
}

window.client = {
  start(options: ClientOptions) {
    if (!options.projectId.startsWith('demo-')) {
      return Promise.reject(
        new Error(`demo- で始まるプロジェクトで実行すること: ${options.projectId}`),
      )
    }
    const app = initializeApp({ projectId: options.projectId, apiKey: 'demo' })
    db = initializeFirestore(app, {
      localCache: options.persistent ? persistentLocalCache() : memoryLocalCache(),
    })
    connectFirestoreEmulator(db, options.host, options.port, {
      mockUserToken: {
        user_id: options.uid,
        email: `${options.uid}@example.com`,
        email_verified: true,
        firebase: { sign_in_provider: 'google.com', identities: {} },
      },
    })
    return Promise.resolve()
  },
  watch(path) {
    onSnapshot(
      doc(firestore(), path),
      { includeMetadataChanges: true },
      (snapshot) => {
        log.push({
          kind: 'snapshot',
          path,
          exists: snapshot.exists(),
          data: snapshot.data() ?? null,
          hasPendingWrites: snapshot.metadata.hasPendingWrites,
          fromCache: snapshot.metadata.fromCache,
        })
      },
      (error) => {
        log.push({ kind: 'listen-error', path, code: codeOf(error) })
      },
    )
  },
  commit(label, writes) {
    const batch = writeBatch(firestore())
    for (const write of writes) {
      const ref = doc(firestore(), write.path)
      if (write.type === 'update') batch.update(ref, write.data)
      else batch.delete(ref)
    }
    batch.commit().then(
      () => log.push({ kind: 'commit-settled', label, ok: true, code: null }),
      (error: unknown) =>
        log.push({ kind: 'commit-settled', label, ok: false, code: codeOf(error) }),
    )
  },
  waitForPendingWrites() {
    waitForPendingWrites(firestore()).then(
      () => log.push({ kind: 'pending-writes-settled', ok: true, code: null }),
      (error: unknown) =>
        log.push({ kind: 'pending-writes-settled', ok: false, code: codeOf(error) }),
    )
  },
  events: () => structuredClone(log),
}
