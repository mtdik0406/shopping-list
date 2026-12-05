import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing'
import { collection, doc, getDoc, getDocs, setDoc, updateDoc } from 'firebase/firestore'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createEnv, readAsAdmin, writeAsAdmin } from './env'
import {
  clearMembership,
  createGroup,
  createInvitation,
  joinByInvitation,
  removeMember,
} from './operations'
import { groupWithInvitation, type Scenario } from './scenario'

let env: RulesTestEnvironment

beforeAll(async () => {
  env = await createEnv()
})

beforeEach(async () => {
  await env.clearFirestore()
})

afterAll(async () => {
  await env.cleanup()
})

/** A と B のグループ。利用中のリスト L1 に A・B の担当の商品、終了済みのリスト L2 に B の担当の商品がある。 */
async function twoMembersWithLists(): Promise<Scenario> {
  const s = await groupWithInvitation(env)
  await joinByInvitation(s.db('B'), 'B', s.groupId, s.invitationId, 'B')
  await writeAsAdmin(env, `groups/${s.groupId}/lists/L1`, { status: 'active' })
  await writeAsAdmin(env, `groups/${s.groupId}/lists/L1/items/a`, { assigneeUid: 'A' })
  await writeAsAdmin(env, `groups/${s.groupId}/lists/L1/items/b1`, { assigneeUid: 'B' })
  await writeAsAdmin(env, `groups/${s.groupId}/lists/L1/items/b2`, { assigneeUid: 'B' })
  await writeAsAdmin(env, `groups/${s.groupId}/lists/L2`, { status: 'closed' })
  await writeAsAdmin(env, `groups/${s.groupId}/lists/L2/items/h`, { assigneeUid: 'B' })
  return s
}

async function expectReassigned(s: Scenario) {
  for (const id of ['a', 'b1', 'b2']) {
    expect((await readAsAdmin(env, `groups/${s.groupId}/lists/L1/items/${id}`))?.assigneeUid).toBe(
      'A',
    )
  }
  expect((await readAsAdmin(env, `groups/${s.groupId}/lists/L2/items/h`))?.assigneeUid).toBe('B')
  expect((await readAsAdmin(env, `groups/${s.groupId}`))?.memberUids).toEqual(['A'])
  expect(await readAsAdmin(env, `groups/${s.groupId}/members/B`)).toBeUndefined()
}

async function expectNoAccess(s: Scenario) {
  const db = s.db('B')
  await assertFails(getDoc(doc(db, `groups/${s.groupId}`)))
  await assertFails(getDocs(collection(db, `groups/${s.groupId}/members`)))
  await assertFails(getDocs(collection(db, `groups/${s.groupId}/lists/L1/items`)))
  await assertFails(
    updateDoc(doc(db, `groups/${s.groupId}/lists/L1/items/a`), { assigneeUid: 'A' }),
  )
}

describe('P02-07 脱退・除外', () => {
  it('B が脱退すると、B はアクセスできず、利用中の商品の担当は A、履歴の担当は B のまま', async () => {
    const s = await twoMembersWithLists()
    await removeMember(s.db('B'), 'B', s.groupId, 'B')
    await expectReassigned(s)
    await expectNoAccess(s)
    expect((await readAsAdmin(env, 'users/B'))?.currentGroupId).toBeNull()
  })

  it('A が B を除外すると、B はアクセスできず、B が所属を消した後は新しいグループを作れる', async () => {
    const s = await twoMembersWithLists()
    await removeMember(s.db('A'), 'A', s.groupId, 'B')
    await expectReassigned(s)
    await expectNoAccess(s)
    await assertSucceeds(clearMembership(s.db('B'), 'B'))
    await assertSucceeds(createGroup(s.db('B'), 'B', 'B'))
  })

  it('除外の直後に同じグループへ招待し直されたら、残った所属の印を消して参加できる', async () => {
    const s = await twoMembersWithLists()
    await removeMember(s.db('A'), 'A', s.groupId, 'B')
    const fresh = await createInvitation(s.db('A'), s.groupId, 'b@example.com')
    expect(await joinByInvitation(s.db('B'), 'B', s.groupId, fresh, 'B')).toBe('joined')
    expect((await readAsAdmin(env, `groups/${s.groupId}`))?.memberUids).toEqual(['A', 'B'])
  })

  it('所属しているうちは、本人が所属を消せない', async () => {
    const s = await twoMembersWithLists()
    await assertFails(clearMembership(s.db('B'), 'B'))
  })

  it('脱退した利用者を担当にした商品は書けない', async () => {
    const s = await twoMembersWithLists()
    await removeMember(s.db('A'), 'A', s.groupId, 'B')
    await assertFails(
      setDoc(doc(s.db('A'), `groups/${s.groupId}/lists/L1/items/n`), { assigneeUid: 'B' }),
    )
    await assertFails(
      updateDoc(doc(s.db('A'), `groups/${s.groupId}/lists/L1/items/a`), { assigneeUid: 'B' }),
    )
  })

  it('メンバーの文書を消さずに、グループのメンバーの一覧だけを減らせない', async () => {
    const s = await twoMembersWithLists()
    const db = s.db('A')
    await assertFails(updateDoc(doc(db, `groups/${s.groupId}`), { memberUids: ['A'] }))
    expect((await readAsAdmin(env, `groups/${s.groupId}`))?.memberUids).toEqual(['A', 'B'])
  })
})
