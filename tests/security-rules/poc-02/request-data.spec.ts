import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing'
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type Firestore,
} from 'firebase/firestore'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createEnv, HOUR, readAsAdmin, setInvitationAge } from './env'
import {
  approveRequest,
  issueInvitation,
  rejectRequest,
  requestJoin,
  revokeInvitation,
} from './operations'
import { groupWithInvitation } from './scenario'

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

const FINAL_KEYS = ['applicantUid', 'reason', 'status']

describe('P02-05 申請者の偽装', () => {
  it('Google のメールアドレスと違うメールアドレスでは申請できない', async () => {
    const s = await groupWithInvitation(env)
    await assertFails(
      requestJoin(s.db('B'), 'B', s.groupId, s.invitationId, 'B', 'someone-else@example.com'),
    )
  })

  it('確認されていないメールアドレスでは申請できない', async () => {
    const s = await groupWithInvitation(env)
    const db = env
      .authenticatedContext('B', {
        email: 'B@example.com',
        email_verified: false,
        firebase: { sign_in_provider: 'google.com' },
      })
      .firestore()
    await assertFails(requestJoin(db as unknown as Firestore, 'B', s.groupId, s.invitationId, 'B'))
  })

  it('Google 以外のログインでは申請できない', async () => {
    const s = await groupWithInvitation(env)
    const db = env
      .authenticatedContext('B', {
        email: 'B@example.com',
        email_verified: true,
        firebase: { sign_in_provider: 'password' },
      })
      .firestore()
    await assertFails(requestJoin(db as unknown as Firestore, 'B', s.groupId, s.invitationId, 'B'))
  })

  it('他人の UID の申請を作れない', async () => {
    const s = await groupWithInvitation(env)
    const db = s.db('B')
    const batch = writeBatch(db)
    batch.set(doc(db, `groups/${s.groupId}/invitations/${s.invitationId}/requests/C`), {
      applicantUid: 'C',
      nickname: 'C',
      email: 'B@example.com',
      requestedAt: serverTimestamp(),
      status: 'pending',
    })
    batch.update(doc(db, `groups/${s.groupId}/invitations/${s.invitationId}`), {
      requestCount: increment(1),
    })
    await assertFails(batch.commit())
    const own = writeBatch(db)
    own.set(doc(db, `groups/${s.groupId}/invitations/${s.invitationId}/requests/B`), {
      applicantUid: 'C',
      nickname: 'B',
      email: 'B@example.com',
      requestedAt: serverTimestamp(),
      status: 'pending',
    })
    own.update(doc(db, `groups/${s.groupId}/invitations/${s.invitationId}`), {
      requestCount: increment(1),
    })
    await assertFails(own.commit())
  })

  it('申請数を増やさない申請と、承認済みの状態での申請はできない', async () => {
    const s = await groupWithInvitation(env)
    await assertFails(
      setDoc(doc(s.db('B'), `groups/${s.groupId}/invitations/${s.invitationId}/requests/B`), {
        applicantUid: 'B',
        nickname: 'B',
        email: 'B@example.com',
        requestedAt: serverTimestamp(),
        status: 'pending',
      }),
    )
    const db = s.db('B')
    const batch = writeBatch(db)
    batch.set(doc(db, `groups/${s.groupId}/invitations/${s.invitationId}/requests/B`), {
      applicantUid: 'B',
      nickname: 'B',
      email: 'B@example.com',
      requestedAt: serverTimestamp(),
      status: 'approved',
    })
    batch.update(doc(db, `groups/${s.groupId}/invitations/${s.invitationId}`), {
      requestCount: increment(1),
    })
    await assertFails(batch.commit())
  })

  it('他人の申請と招待リンクの文書を読めない', async () => {
    const s = await groupWithInvitation(env)
    await requestJoin(s.db('B'), 'B', s.groupId, s.invitationId, 'B')
    await requestJoin(s.db('C'), 'C', s.groupId, s.invitationId, 'C')
    await assertFails(
      getDoc(doc(s.db('C'), `groups/${s.groupId}/invitations/${s.invitationId}/requests/B`)),
    )
    await assertFails(
      getDocs(collection(s.db('C'), `groups/${s.groupId}/invitations/${s.invitationId}/requests`)),
    )
    await assertFails(getDoc(doc(s.db('C'), `groups/${s.groupId}/invitations/${s.invitationId}`)))
    await assertFails(
      updateDoc(doc(s.db('C'), `groups/${s.groupId}/invitations/${s.invitationId}/requests/B`), {
        nickname: 'x',
      }),
    )
    await assertFails(
      deleteDoc(doc(s.db('C'), `groups/${s.groupId}/invitations/${s.invitationId}/requests/B`)),
    )
  })
})

describe('P02-12 確定した申請のデータ', () => {
  it('承認・拒否・無効（取消、他の人の承認、別の申請での参加）の後は、UID・状態・理由だけが残る', async () => {
    const s = await groupWithInvitation(env)
    await requestJoin(s.db('B'), 'B', s.groupId, s.invitationId, 'B')
    await requestJoin(s.db('C'), 'C', s.groupId, s.invitationId, 'C')
    await rejectRequest(s.db('A'), s.groupId, s.invitationId, 'C')
    await revokeInvitation(s.db('A'), s.groupId, s.invitationId)

    const second = await issueInvitation(s.db('A'), s.groupId)
    await requestJoin(s.db('B'), 'B', s.groupId, second, 'B')
    await setInvitationAge(env, s.groupId, second, 25 * HOUR)
    const third = await issueInvitation(s.db('A'), s.groupId)
    await requestJoin(s.db('B'), 'B', s.groupId, third, 'B')
    await requestJoin(s.db('D'), 'D', s.groupId, third, 'D')
    await approveRequest(s.db('A'), 'A', s.groupId, third, 'B')

    const expected: [string, string, string][] = [
      [s.invitationId, 'B', 'revoked'],
      [s.invitationId, 'C', 'rejected'],
      [second, 'B', 'joined-by-other-request'],
      [third, 'B', 'approved'],
      [third, 'D', 'other-member-joined'],
    ]
    for (const [invitationId, uid, reason] of expected) {
      const data = await readAsAdmin(
        env,
        `groups/${s.groupId}/invitations/${invitationId}/requests/${uid}`,
      )
      expect(Object.keys(data ?? {}).sort()).toEqual(FINAL_KEYS)
      expect(data?.reason).toBe(reason)
    }
    const member = await readAsAdmin(env, `groups/${s.groupId}/members/B`)
    expect(member).not.toHaveProperty('email')
  })

  it('メールアドレス・呼び名・申請日時のどれかを残したまま確定できない', async () => {
    const s = await groupWithInvitation(env)
    await requestJoin(s.db('B'), 'B', s.groupId, s.invitationId, 'B')
    const ref = doc(s.db('A'), `groups/${s.groupId}/invitations/${s.invitationId}/requests/B`)
    for (const extra of [
      { email: 'B@example.com' },
      { nickname: 'B' },
      { requestedAt: new Date() },
    ]) {
      await assertFails(
        setDoc(ref, { applicantUid: 'B', status: 'rejected', reason: 'rejected', ...extra }),
      )
      await assertFails(updateDoc(ref, { status: 'rejected', reason: 'rejected' }))
    }
  })

  it('メールアドレスを含むメンバー文書は書けない', async () => {
    const s = await groupWithInvitation(env)
    await requestJoin(s.db('B'), 'B', s.groupId, s.invitationId, 'B')
    await approveRequest(s.db('A'), 'A', s.groupId, s.invitationId, 'B')
    await assertFails(
      updateDoc(doc(s.db('B'), `groups/${s.groupId}/members/B`), { email: 'B@example.com' }),
    )
    await assertFails(
      updateDoc(doc(s.db('A'), `groups/${s.groupId}/members/A`), { email: 'A@example.com' }),
    )
  })

  it('承認の途中で失敗しても、確定済みなのにほかの項目が残る申請はない', async () => {
    const s = await groupWithInvitation(env)
    await requestJoin(s.db('B'), 'B', s.groupId, s.invitationId, 'B')
    const db = s.db('A')
    // メンバー文書にメールアドレスを入れて、同じトランザクションの途中の書き込みを拒否させる。
    await assertFails(
      runTransaction(db, async (tx) => {
        const ref = doc(db, `groups/${s.groupId}/invitations/${s.invitationId}/requests/B`)
        await tx.get(ref)
        tx.set(ref, { applicantUid: 'B', status: 'approved', reason: 'approved' })
        tx.update(doc(db, `groups/${s.groupId}`), {
          memberUids: ['A', 'B'],
          activeInvitationId: null,
          epoch: increment(1),
        })
        tx.update(doc(db, `groups/${s.groupId}/invitations/${s.invitationId}`), {
          status: 'consumed',
        })
        tx.update(doc(db, 'users/B'), { currentGroupId: s.groupId, joinCount: increment(1) })
        tx.set(doc(db, `groups/${s.groupId}/members/B`), {
          uid: 'B',
          role: 'member',
          nickname: 'B',
          email: 'B@example.com',
          joinedAt: serverTimestamp(),
          invitationId: s.invitationId,
        })
      }),
    )
    const request = await readAsAdmin(
      env,
      `groups/${s.groupId}/invitations/${s.invitationId}/requests/B`,
    )
    expect(request?.status).toBe('pending')
    expect(Object.keys(request ?? {}).sort()).toEqual([
      'applicantUid',
      'email',
      'joinCount',
      'nickname',
      'requestedAt',
      'status',
    ])
    expect((await readAsAdmin(env, `groups/${s.groupId}`))?.memberUids).toEqual(['A'])
  })

  it('確定した申請は、申請者本人と管理者が削除でき、承認待ちの申請と他人は削除できない', async () => {
    const s = await groupWithInvitation(env)
    await requestJoin(s.db('B'), 'B', s.groupId, s.invitationId, 'B')
    await requestJoin(s.db('C'), 'C', s.groupId, s.invitationId, 'C')
    await requestJoin(s.db('D'), 'D', s.groupId, s.invitationId, 'D')
    const path = (uid: string) =>
      `groups/${s.groupId}/invitations/${s.invitationId}/requests/${uid}`
    await assertFails(deleteDoc(doc(s.db('B'), path('B'))))
    await rejectRequest(s.db('A'), s.groupId, s.invitationId, 'B')
    await rejectRequest(s.db('A'), s.groupId, s.invitationId, 'C')
    await assertFails(deleteDoc(doc(s.db('B'), path('B'))))
    // 申請を受け付けるリンクの間は、消した後に申請し直せないよう削除を拒否する（FR-005）。
    await assertFails(deleteDoc(doc(s.db('A'), path('D'))))
    await revokeInvitation(s.db('A'), s.groupId, s.invitationId)
    await assertFails(deleteDoc(doc(s.db('D'), path('B'))))
    await assertSucceeds(deleteDoc(doc(s.db('B'), path('B'))))
    await assertSucceeds(deleteDoc(doc(s.db('A'), path('C'))))
  })
})
