import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { doc, getDoc, setDoc, Timestamp, type Firestore } from 'firebase/firestore'

export async function createEnv(): Promise<RulesTestEnvironment> {
  // Rules は渡さず、Emulator が firebase.json から読み込んだものを検証する。
  const projectId = process.env.GCLOUD_PROJECT ?? ''
  if (!projectId.startsWith('demo-')) {
    throw new Error(`demo- で始まるプロジェクトで実行すること: ${projectId}`)
  }
  return initializeTestEnvironment({ projectId })
}

/** 利用者ごとに別の端末（Firestore のインスタンス）を作る。同じ利用者の2台の端末も表せる。 */
export function device(
  env: RulesTestEnvironment,
  uid: string,
  email = `${uid}@example.com`,
): Firestore {
  return env
    .authenticatedContext(uid, { email, email_verified: true })
    .firestore() as unknown as Firestore
}

export async function readAsAdmin(env: RulesTestEnvironment, path: string) {
  let data: Record<string, unknown> | undefined
  await env.withSecurityRulesDisabled(async (context) => {
    const snapshot = await getDoc(doc(context.firestore() as unknown as Firestore, path))
    data = snapshot.data()
  })
  return data
}

export async function writeAsAdmin(
  env: RulesTestEnvironment,
  path: string,
  data: Record<string, unknown>,
) {
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore() as unknown as Firestore, path), data, { merge: true })
  })
}

/** Emulator の時刻を操作できないので、発行時刻を書き換えて期限の前後を作る。 */
export async function setInvitationAge(
  env: RulesTestEnvironment,
  groupId: string,
  invitationId: string,
  ageMs: number,
) {
  await writeAsAdmin(env, `groups/${groupId}/invitations/${invitationId}`, {
    createdAt: Timestamp.fromMillis(Date.now() - ageMs),
  })
}

export const HOUR = 60 * 60 * 1000

/** 同時に送った操作の成否を数える。 */
export async function settle(operations: Promise<unknown>[]): Promise<boolean[]> {
  const results = await Promise.allSettled(operations)
  return results.map((result) => result.status === 'fulfilled')
}
