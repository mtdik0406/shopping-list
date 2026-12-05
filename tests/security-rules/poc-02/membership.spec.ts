import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing'
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  type Firestore,
} from 'firebase/firestore'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createEnv, writeAsAdmin } from './env'
import {
  approveRequest,
  createGroup,
  issueInvitation,
  removeMember,
  requestJoin,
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

async function withList(s: Scenario) {
  await writeAsAdmin(env, `groups/${s.groupId}/lists/L`, { status: 'active' })
  await writeAsAdmin(env, `groups/${s.groupId}/lists/L/items/x`, { assigneeUid: 'A' })
}

/** 共有データへの読み書きをすべて拒否されることを確かめる。 */
async function expectNoSharedAccess(db: Firestore, groupId: string) {
  await assertFails(getDoc(doc(db, `groups/${groupId}`)))
  await assertFails(getDocs(collection(db, `groups/${groupId}/members`)))
  await assertFails(getDoc(doc(db, `groups/${groupId}/members/A`)))
  await assertFails(getDocs(collection(db, `groups/${groupId}/invitations`)))
  await assertFails(getDoc(doc(db, `groups/${groupId}/lists/L`)))
  await assertFails(getDocs(collection(db, `groups/${groupId}/lists/L/items`)))
  await assertFails(setDoc(doc(db, `groups/${groupId}/lists/M`), { status: 'active' }))
  await assertFails(updateDoc(doc(db, `groups/${groupId}/lists/L/items/x`), { assigneeUid: 'A' }))
  await assertFails(deleteDoc(doc(db, `groups/${groupId}/lists/L`)))
}

describe('P02-01 承認前の申請者', () => {
  it('承認前は共有データにアクセスできず、B と C の申請は独立している', async () => {
    const s = await groupWithInvitation(env)
    await withList(s)
    await requestJoin(s.db('B'), 'B', s.groupId, s.invitationId, 'B')
    await requestJoin(s.db('C'), 'C', s.groupId, s.invitationId, 'C')
    for (const uid of ['B', 'C']) await expectNoSharedAccess(s.db(uid), s.groupId)
    await assertSucceeds(
      getDoc(doc(s.db('B'), `groups/${s.groupId}/invitations/${s.invitationId}/requests/B`)),
    )
    await assertFails(
      getDoc(doc(s.db('B'), `groups/${s.groupId}/invitations/${s.invitationId}/requests/C`)),
    )
    const pending = await getDocs(
      collection(s.db('A'), `groups/${s.groupId}/invitations/${s.invitationId}/requests`),
    )
    expect(pending.docs.map((d) => d.id).sort()).toEqual(['B', 'C'])
  })

  it('同じ利用者は同じリンクで2回申請できない', async () => {
    const s = await groupWithInvitation(env)
    await requestJoin(s.db('B'), 'B', s.groupId, s.invitationId, 'B')
    await assertFails(requestJoin(s.db('B'), 'B', s.groupId, s.invitationId, 'B'))
  })
})

describe('P02-06 所属と管理者の偽装', () => {
  it('別のグループに所属している利用者は申請できず、2つ目のグループも作れない', async () => {
    const s = await groupWithInvitation(env)
    await createGroup(s.db('B'), 'B', 'B')
    await assertFails(requestJoin(s.db('B'), 'B', s.groupId, s.invitationId, 'B'))
    await assertFails(createGroup(s.db('B'), 'B', 'B', { clientChecks: false }))
    await assertFails(updateDoc(doc(s.db('B'), 'users/B'), { currentGroupId: s.groupId }))
  })

  it('承認された利用者は、2つ目のグループを作れない', async () => {
    const s = await groupWithInvitation(env)
    await requestJoin(s.db('B'), 'B', s.groupId, s.invitationId, 'B')
    await approveRequest(s.db('A'), 'A', s.groupId, s.invitationId, 'B')
    await assertFails(createGroup(s.db('B'), 'B', 'B', { clientChecks: false }))
    await assertFails(updateDoc(doc(s.db('B'), 'users/B'), { currentGroupId: null }))
  })

  it('一般メンバーは管理者の操作をできない', async () => {
    const s = await groupWithInvitation(env)
    await requestJoin(s.db('B'), 'B', s.groupId, s.invitationId, 'B')
    await approveRequest(s.db('A'), 'A', s.groupId, s.invitationId, 'B')
    const db = s.db('B')
    await assertFails(updateDoc(doc(db, `groups/${s.groupId}`), { adminUid: 'B' }))
    await assertFails(updateDoc(doc(db, `groups/${s.groupId}/members/B`), { role: 'admin' }))
    await assertFails(getDocs(collection(db, `groups/${s.groupId}/invitations`)))
    await assertFails(removeMember(db, 'B', s.groupId, 'A'))
    await assertFails(deleteDoc(doc(db, `groups/${s.groupId}/members/A`)))
    await assertFails(updateDoc(doc(db, `groups/${s.groupId}`), { memberUids: ['B'] }))
  })

  it('一般メンバーは、1人に戻ったグループでも発行・承認できない', async () => {
    const s = await groupWithInvitation(env)
    await requestJoin(s.db('B'), 'B', s.groupId, s.invitationId, 'B')
    await approveRequest(s.db('A'), 'A', s.groupId, s.invitationId, 'B')
    await removeMember(s.db('A'), 'A', s.groupId, 'B')
    const fresh = await issueInvitation(s.db('A'), s.groupId)
    await requestJoin(s.db('C'), 'C', s.groupId, fresh, 'C')
    await assertFails(issueInvitation(s.db('B'), s.groupId))
    // グループを読めないことで止まらないよう、読まずに直接書き込んでも拒否する。
    await assertFails(updateDoc(doc(s.db('B'), `groups/${s.groupId}`), { activeInvitationId: 'x' }))
    await assertFails(
      updateDoc(doc(s.db('B'), `groups/${s.groupId}/invitations/${fresh}/requests/C`), {
        applicantUid: 'C',
        status: 'rejected',
        reason: 'rejected',
        nickname: deleteField(),
        email: deleteField(),
        requestedAt: deleteField(),
        joinCount: deleteField(),
      }),
    )
    await assertFails(
      approveRequest(s.db('B'), 'A', s.groupId, fresh, 'C', { clientChecks: false }),
    )
  })

  it('所属していない利用者は、SDK で直接読み書きできない', async () => {
    const s = await groupWithInvitation(env)
    await withList(s)
    const db = s.db('D')
    await expectNoSharedAccess(db, s.groupId)
    await assertFails(getDoc(doc(db, 'users/A')))
    await assertFails(updateDoc(doc(db, 'users/A'), { currentGroupId: null }))
    await assertFails(
      setDoc(doc(db, `groups/${s.groupId}/members/D`), {
        uid: 'D',
        role: 'member',
        nickname: 'D',
        joinedAt: new Date(),
        invitationId: s.invitationId,
      }),
    )
    await assertFails(updateDoc(doc(db, `groups/${s.groupId}`), { memberUids: ['A', 'D'] }))
    await assertFails(
      updateDoc(doc(db, `groups/${s.groupId}/invitations/${s.invitationId}`), { requestCount: 1 }),
    )
  })

  it('管理者は脱退できない（FR-008）', async () => {
    const s = await groupWithInvitation(env)
    await requestJoin(s.db('B'), 'B', s.groupId, s.invitationId, 'B')
    await approveRequest(s.db('A'), 'A', s.groupId, s.invitationId, 'B')
    await assertFails(deleteDoc(doc(s.db('A'), `groups/${s.groupId}/members/A`)))
  })
})

describe('P02-09 呼び名の参照範囲', () => {
  it('申請者の呼び名とメールアドレスは管理者だけが読め、メンバー同士は呼び名を読める', async () => {
    const s = await groupWithInvitation(env)
    await requestJoin(s.db('B'), 'B', s.groupId, s.invitationId, 'B')
    await approveRequest(s.db('A'), 'A', s.groupId, s.invitationId, 'B')
    await removeMember(s.db('A'), 'A', s.groupId, 'B')
    const fresh = await issueInvitation(s.db('A'), s.groupId)
    await requestJoin(s.db('B'), 'B', s.groupId, fresh, 'B').catch(() => undefined)
    await requestJoin(s.db('C'), 'C', s.groupId, fresh, 'C')
    await approveRequest(s.db('A'), 'A', s.groupId, fresh, 'C')
    await requestJoin(s.db('D'), 'D', s.groupId, fresh, 'D').catch(() => undefined)

    // C はメンバーになったが、管理者ではないので申請を読めない。
    await assertFails(
      getDocs(collection(s.db('C'), `groups/${s.groupId}/invitations/${fresh}/requests`)),
    )
    await assertFails(
      getDoc(doc(s.db('C'), `groups/${s.groupId}/invitations/${s.invitationId}/requests/B`)),
    )
    // 所属していない B・D は呼び名を読めない。
    for (const uid of ['B', 'D']) {
      await assertFails(getDocs(collection(s.db(uid), `groups/${s.groupId}/members`)))
    }
    const members = await getDocs(collection(s.db('C'), `groups/${s.groupId}/members`))
    expect(members.docs.map((d) => d.get('nickname') as string).sort()).toEqual(['C', '太郎'])
    await assertSucceeds(getDoc(doc(s.db('A'), `groups/${s.groupId}/members/C`)))
  })
})
