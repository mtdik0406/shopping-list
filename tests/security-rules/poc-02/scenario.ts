import type { RulesTestEnvironment } from '@firebase/rules-unit-testing'
import type { Firestore } from 'firebase/firestore'
import { device } from './env'
import { createGroup, issueInvitation, registerUser } from './operations'

export interface Scenario {
  groupId: string
  invitationId: string
  db: (uid: string, slot?: number) => Firestore
}

/** 管理者 A のグループと有効なリンクを作り、B・C・D を登録する。 */
export async function groupWithInvitation(env: RulesTestEnvironment): Promise<Scenario> {
  const db = (uid: string, slot?: number) => device(env, uid, slot)
  for (const uid of ['A', 'B', 'C', 'D']) await registerUser(db(uid), uid)
  const groupId = await createGroup(db('A'), 'A', '太郎')
  const invitationId = await issueInvitation(db('A'), groupId)
  return { groupId, invitationId, db }
}
