import {
  assertFails,
  initializeTestEnvironment,
  type RulesTestContext,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing'
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  type Firestore,
} from 'firebase/firestore'
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest'

const PATHS = ['groups/g1', 'groups/g1/lists/l1', 'users/u1', 'anything/x/nested/y']

let env: RulesTestEnvironment

beforeAll(async () => {
  // Rules は渡さず、Emulator が firebase.json から読み込んだものを検証する。
  const projectId = process.env.GCLOUD_PROJECT ?? ''
  if (!projectId.startsWith('demo-')) {
    throw new Error(`demo- で始まるプロジェクトで実行すること: ${projectId}`)
  }
  env = await initializeTestEnvironment({ projectId })
})

beforeEach(async () => {
  await env.clearFirestore()
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore() as unknown as Firestore
    for (const path of PATHS) {
      await setDoc(doc(db, path), { value: 1 })
    }
  })
})

afterAll(async () => {
  await env.cleanup()
})

const contexts: [string, () => RulesTestContext][] = [
  ['認証なし', () => env.unauthenticatedContext()],
  ['認証あり', () => env.authenticatedContext('u1')],
]

describe.each(contexts)('%s', (_, context) => {
  const db = () => context().firestore() as unknown as Firestore

  it.each(PATHS)('%s の読み取りを拒否する', async (path) => {
    await assertFails(getDoc(doc(db(), path)))
  })

  it.each(PATHS)('%s を含むコレクションの一覧を拒否する', async (path) => {
    const collectionPath = path.slice(0, path.lastIndexOf('/'))
    await assertFails(getDocs(collection(db(), collectionPath)))
  })

  it.each(PATHS)('%s の作成・更新・削除を拒否する', async (path) => {
    await assertFails(setDoc(doc(db(), `${path}-new`), { value: 1 }))
    await assertFails(updateDoc(doc(db(), path), { value: 2 }))
    await assertFails(deleteDoc(doc(db(), path)))
  })
})
