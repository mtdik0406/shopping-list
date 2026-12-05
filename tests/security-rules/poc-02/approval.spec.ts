import { assertFails, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { collection, collectionGroup, getDocs, type Firestore } from 'firebase/firestore'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createEnv, HOUR, readAsAdmin, setInvitationAge, settle } from './env'
import {
  approveRequest,
  createGroup,
  issueInvitation,
  rejectRequest,
  removeMember,
  requestJoin,
} from './operations'
import { groupWithInvitation, type Scenario } from './scenario'

// validation.md「実施方法」：同時操作の競合は100回以上。
const REPEAT = 100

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

async function requestsOf(groupId: string) {
  let docs: { path: string; data: Record<string, unknown> }[] = []
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore() as unknown as Firestore
    const snapshot = await getDocs(collectionGroup(db, 'requests'))
    docs = snapshot.docs
      .filter((d) => d.ref.path.startsWith(`groups/${groupId}/`))
      .map((d) => ({ path: d.ref.path, data: d.data() }))
  })
  return docs
}

async function invitationsOf(groupId: string) {
  let docs: { id: string; data: Record<string, unknown> }[] = []
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore() as unknown as Firestore
    const snapshot = await getDocs(collection(db, `groups/${groupId}/invitations`))
    docs = snapshot.docs.map((d) => ({ id: d.id, data: d.data() }))
  })
  return docs
}

/** 参加成立の直後の不変条件（P02-02・P02-11）。 */
async function expectJoinedOnce(groupId: string) {
  const group = await readAsAdmin(env, `groups/${groupId}`)
  const memberUids = group?.memberUids as string[]
  expect(memberUids).toHaveLength(2)
  expect(group?.activeInvitationId).toBeNull()
  const joined = memberUids[1] ?? ''
  expect((await readAsAdmin(env, `users/${joined}`))?.currentGroupId).toBe(groupId)
  const invitations = await invitationsOf(groupId)
  expect(invitations.filter((i) => i.data.status === 'active')).toEqual([])
  const requests = await requestsOf(groupId)
  expect(requests.filter((r) => r.data.status === 'pending')).toEqual([])
  expect(requests.filter((r) => r.data.status === 'approved')).toHaveLength(1)
  for (const r of requests) {
    expect(Object.keys(r.data).sort()).toEqual(['applicantUid', 'reason', 'status'])
  }
  return joined
}

/** 2人の間は、発行・申請・承認のどれも成立しない（P02-11）。 */
async function expectClosedWhileTwo(s: Scenario, joined: string) {
  await assertFails(issueInvitation(s.db('A'), s.groupId))
  await assertFails(requestJoin(s.db('D'), 'D', s.groupId, s.invitationId, 'D'))
  for (const r of await requestsOf(s.groupId)) {
    const [, , , invitationId = '', , uid = ''] = r.path.split('/')
    if (uid === joined) continue
    await assertFails(
      approveRequest(s.db('A'), 'A', s.groupId, invitationId, uid, { clientChecks: false }),
    )
  }
}

/** 参加者を除外した後：無効にしたリンクと申請は使えず、新しいリンクは発行できる（P02-11 (e)）。 */
async function expectAfterRemoval(s: Scenario, joined: string) {
  await removeMember(s.db('A'), 'A', s.groupId, joined)
  for (const invitation of await invitationsOf(s.groupId)) {
    await assertFails(requestJoin(s.db('D'), 'D', s.groupId, invitation.id, 'D'))
  }
  for (const r of await requestsOf(s.groupId)) {
    const [, , , invitationId = '', , uid = ''] = r.path.split('/')
    await assertFails(
      approveRequest(s.db('A'), 'A', s.groupId, invitationId, uid, { clientChecks: false }),
    )
  }
  const fresh = await issueInvitation(s.db('A'), s.groupId)
  await requestJoin(s.db('D'), 'D', s.groupId, fresh, 'D')
}

describe('P02-02 同時の承認', () => {
  it(`B と C の承認を2台の端末から同時に送ると、参加は1人だけ（${REPEAT.toString()}回）`, async () => {
    for (let i = 0; i < REPEAT; i++) {
      await env.clearFirestore()
      const s = await groupWithInvitation(env)
      await requestJoin(s.db('B'), 'B', s.groupId, s.invitationId, 'B')
      await requestJoin(s.db('C'), 'C', s.groupId, s.invitationId, 'C')
      const results = await settle('B と C の承認を2台の端末から同時に送ると、参加は1人だけ', [
        approveRequest(s.db('A'), 'A', s.groupId, s.invitationId, 'B'),
        approveRequest(s.db('A', 1), 'A', s.groupId, s.invitationId, 'C'),
      ])
      expect(results.filter(Boolean)).toHaveLength(1)
      const joined = await expectJoinedOnce(s.groupId)
      const other = joined === 'B' ? 'C' : 'B'
      expect(
        await readAsAdmin(
          env,
          `groups/${s.groupId}/invitations/${s.invitationId}/requests/${other}`,
        ),
      ).toEqual({
        applicantUid: other,
        status: 'invalidated',
        reason: 'other-member-joined',
      })
    }
  })

  it('使ったリンクは再利用できない', async () => {
    const s = await groupWithInvitation(env)
    await requestJoin(s.db('B'), 'B', s.groupId, s.invitationId, 'B')
    await approveRequest(s.db('A'), 'A', s.groupId, s.invitationId, 'B')
    await removeMember(s.db('A'), 'A', s.groupId, 'B')
    await assertFails(requestJoin(s.db('C'), 'C', s.groupId, s.invitationId, 'C'))
  })
})

describe('P02-11 参加成立時の無効化', () => {
  /** 期限切れの旧リンクに B、新リンクに C の申請がある状態。 */
  async function oldAndNew(): Promise<Scenario & { oldId: string }> {
    const s = await groupWithInvitation(env)
    await requestJoin(s.db('B'), 'B', s.groupId, s.invitationId, 'B')
    await setInvitationAge(env, s.groupId, s.invitationId, 25 * HOUR)
    const newId = await issueInvitation(s.db('A'), s.groupId)
    await requestJoin(s.db('C'), 'C', s.groupId, newId, 'C')
    return { ...s, oldId: s.invitationId, invitationId: newId }
  }

  it('(a) 旧リンクの申請だけを承認する', async () => {
    const s = await oldAndNew()
    await approveRequest(s.db('A'), 'A', s.groupId, s.oldId, 'B')
    expect(await expectJoinedOnce(s.groupId)).toBe('B')
    await expectClosedWhileTwo(s, 'B')
    await expectAfterRemoval(s, 'B')
  })

  it('(a) 新リンクの申請だけを承認する', async () => {
    const s = await oldAndNew()
    await approveRequest(s.db('A'), 'A', s.groupId, s.invitationId, 'C')
    expect(await expectJoinedOnce(s.groupId)).toBe('C')
    await expectClosedWhileTwo(s, 'C')
    await expectAfterRemoval(s, 'C')
  })

  it(`(a) 新旧の申請を同時に承認する（${REPEAT.toString()}回）`, async () => {
    for (let i = 0; i < REPEAT; i++) {
      await env.clearFirestore()
      const s = await oldAndNew()
      const results = await settle('(a) 新旧の申請を同時に承認する', [
        approveRequest(s.db('A'), 'A', s.groupId, s.oldId, 'B'),
        approveRequest(s.db('A', 1), 'A', s.groupId, s.invitationId, 'C'),
      ])
      expect(results.filter(Boolean)).toHaveLength(1)
      await expectJoinedOnce(s.groupId)
    }
  })

  it(`(b) 期限切れのリンクの申請の承認と、新しいリンクの発行を同時に行う（${REPEAT.toString()}回）`, async () => {
    for (let i = 0; i < REPEAT; i++) {
      await env.clearFirestore()
      const s = await groupWithInvitation(env)
      await requestJoin(s.db('B'), 'B', s.groupId, s.invitationId, 'B')
      await setInvitationAge(env, s.groupId, s.invitationId, 25 * HOUR)
      const [approved] = await settle(
        '(b) 期限切れのリンクの申請の承認と、新しいリンクの発行を同時に行う',
        [
          approveRequest(s.db('A'), 'A', s.groupId, s.invitationId, 'B'),
          issueInvitation(s.db('A', 1), s.groupId),
        ],
      )
      expect(approved).toBe(true)
      await expectJoinedOnce(s.groupId)
    }
  })

  it(`(c) 有効なリンクの申請の承認と、別の利用者の申請を同時に行う（${REPEAT.toString()}回）`, async () => {
    for (let i = 0; i < REPEAT; i++) {
      await env.clearFirestore()
      const s = await groupWithInvitation(env)
      await requestJoin(s.db('B'), 'B', s.groupId, s.invitationId, 'B')
      const [approved] = await settle(
        '(c) 有効なリンクの申請の承認と、別の利用者の申請を同時に行う',
        [
          approveRequest(s.db('A'), 'A', s.groupId, s.invitationId, 'B'),
          requestJoin(s.db('C'), 'C', s.groupId, s.invitationId, 'C'),
        ],
      )
      expect(approved).toBe(true)
      expect(await expectJoinedOnce(s.groupId)).toBe('B')
    }
  })

  describe('(d) 同じ利用者が新旧両方のリンクで申請した', () => {
    async function bothLinks() {
      const s = await groupWithInvitation(env)
      await requestJoin(s.db('B'), 'B', s.groupId, s.invitationId, 'B')
      await setInvitationAge(env, s.groupId, s.invitationId, 25 * HOUR)
      const newId = await issueInvitation(s.db('A'), s.groupId)
      await requestJoin(s.db('B'), 'B', s.groupId, newId, 'B')
      return { ...s, oldId: s.invitationId, invitationId: newId }
    }

    it('一方を承認すると、残りの申請の理由は「別の申請で参加済み」', async () => {
      const s = await bothLinks()
      await approveRequest(s.db('A'), 'A', s.groupId, s.invitationId, 'B')
      await expectJoinedOnce(s.groupId)
      expect(
        await readAsAdmin(env, `groups/${s.groupId}/invitations/${s.oldId}/requests/B`),
      ).toEqual({
        applicantUid: 'B',
        status: 'invalidated',
        reason: 'joined-by-other-request',
      })
      await expectClosedWhileTwo(s, 'B')
      await expectAfterRemoval(s, 'B')
    })

    it(`両方を同時に承認する（${REPEAT.toString()}回）`, async () => {
      for (let i = 0; i < REPEAT; i++) {
        await env.clearFirestore()
        const s = await bothLinks()
        const results = await settle('両方を同時に承認する', [
          approveRequest(s.db('A'), 'A', s.groupId, s.oldId, 'B'),
          approveRequest(s.db('A', 1), 'A', s.groupId, s.invitationId, 'B'),
        ])
        expect(results.filter(Boolean)).toHaveLength(1)
        await expectJoinedOnce(s.groupId)
      }
    })

    it('旧リンクの申請を拒否した後に新リンクの申請を承認しても、拒否済みの申請は変わらない', async () => {
      const s = await bothLinks()
      await rejectRequest(s.db('A'), s.groupId, s.oldId, 'B')
      await approveRequest(s.db('A'), 'A', s.groupId, s.invitationId, 'B')
      await expectJoinedOnce(s.groupId)
      expect(
        await readAsAdmin(env, `groups/${s.groupId}/invitations/${s.oldId}/requests/B`),
      ).toEqual({
        applicantUid: 'B',
        status: 'rejected',
        reason: 'rejected',
      })
    })
  })
})

describe('1利用者1グループ（FR-002）', () => {
  it(`承認と、申請者自身のグループの作成を同時に行っても、所属は1つだけ（${REPEAT.toString()}回）`, async () => {
    for (let i = 0; i < REPEAT; i++) {
      await env.clearFirestore()
      const s = await groupWithInvitation(env)
      await requestJoin(s.db('B'), 'B', s.groupId, s.invitationId, 'B')
      const results = await settle(
        '承認と、申請者自身のグループの作成を同時に行っても、所属は1つだけ',
        [
          approveRequest(s.db('A'), 'A', s.groupId, s.invitationId, 'B'),
          createGroup(s.db('B'), 'B', 'B'),
        ],
      )
      expect(results.filter(Boolean)).toHaveLength(1)
      const user = await readAsAdmin(env, 'users/B')
      const group = await readAsAdmin(env, `groups/${String(user?.currentGroupId)}`)
      expect(group?.memberUids).toContain('B')
      const joinedA = (
        (await readAsAdmin(env, `groups/${s.groupId}`))?.memberUids as string[]
      ).includes('B')
      expect(joinedA).toBe(results[0])
    }
  })
})
