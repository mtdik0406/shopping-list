import type { RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { collection, doc, getDoc, getDocs, type Firestore, Timestamp } from 'firebase/firestore'
import { expect } from 'vitest'
import { HOUR } from './env'

/**
 * 同時の操作の後に、グループについて常に成り立つべきことを確かめる（FR-003〜006）。
 * - メンバーは2人以下で、全員の所属の印がこのグループを指す。
 * - 状態が active で期限内の招待は1件以下。
 * - 使用済み・取り消した招待に宛先が残っていない。
 */
export async function expectGroupInvariants(env: RulesTestEnvironment, groupId: string) {
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore() as unknown as Firestore
    const group = await getDoc(doc(db, `groups/${groupId}`))
    const memberUids = group.get('memberUids') as string[]
    expect(memberUids.length).toBeLessThanOrEqual(2)
    for (const uid of memberUids) {
      expect((await getDoc(doc(db, `users/${uid}`))).get('currentGroupId')).toBe(groupId)
      expect((await getDoc(doc(db, `groups/${groupId}/members/${uid}`))).exists()).toBe(true)
    }
    const invitations = await getDocs(collection(db, `groups/${groupId}/invitations`))
    const active = invitations.docs.filter((d) => {
      const createdAt = d.get('createdAt') as Timestamp
      return d.get('status') === 'active' && createdAt.toMillis() + 24 * HOUR > Date.now()
    })
    expect(active.length).toBeLessThanOrEqual(1)
    for (const invitation of invitations.docs) {
      if (invitation.get('status') !== 'active') {
        expect(invitation.get('inviteeEmail')).toBeUndefined()
      }
    }
  })
}
