import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing'
import {
  collection,
  doc,
  getDocs,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
  type Firestore,
  increment,
  serverTimestamp,
} from 'firebase/firestore'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createEnv, HOUR, readAsAdmin, setInvitationAge, settle } from './env'
import { approveRequest, issueInvitation, requestJoin, revokeInvitation } from './operations'
import { groupWithInvitation } from './scenario'

// validation.md「実施方法」：CI では10回。結果を記録するときは POC_REPEAT=100 で実行する。
const REPEAT = Number(process.env.POC_REPEAT ?? '10')
// Emulator の時刻を操作できないので、期限の前後は通信の遅れより十分に大きい幅で作る。
const MARGIN = 10_000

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

async function activeInvitations(groupId: string) {
  let ids: string[] = []
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore() as unknown as Firestore
    const snapshot = await getDocs(collection(db, `groups/${groupId}/invitations`))
    ids = snapshot.docs
      .filter((d) => {
        const createdAt = d.get('createdAt') as Timestamp
        return d.get('status') === 'active' && createdAt.toMillis() + 24 * HOUR > Date.now()
      })
      .map((d) => d.id)
  })
  return ids
}

describe('P02-03 期限（サーバーの時刻）', () => {
  it('期限の直前は、申請と取消ができる', async () => {
    const s = await groupWithInvitation(env)
    await setInvitationAge(env, s.groupId, s.invitationId, 24 * HOUR - MARGIN)
    await assertSucceeds(requestJoin(s.db('B'), 'B', s.groupId, s.invitationId, 'B'))
    await assertSucceeds(revokeInvitation(s.db('A'), s.groupId, s.invitationId))
  })

  it('期限の直前は、新しいリンクを発行できない', async () => {
    const s = await groupWithInvitation(env)
    await setInvitationAge(env, s.groupId, s.invitationId, 24 * HOUR - MARGIN)
    await assertFails(issueInvitation(s.db('A'), s.groupId))
  })

  it('期限の直後は、申請と取消ができず、新しいリンクを発行できる', async () => {
    const s = await groupWithInvitation(env)
    await setInvitationAge(env, s.groupId, s.invitationId, 24 * HOUR + MARGIN)
    await assertFails(requestJoin(s.db('B'), 'B', s.groupId, s.invitationId, 'B'))
    await assertFails(revokeInvitation(s.db('A'), s.groupId, s.invitationId))
    await assertSucceeds(issueInvitation(s.db('A'), s.groupId))
  })

  it('期限内の申請は、期限が切れた後も承認できる', async () => {
    const s = await groupWithInvitation(env)
    await requestJoin(s.db('B'), 'B', s.groupId, s.invitationId, 'B')
    await setInvitationAge(env, s.groupId, s.invitationId, 25 * HOUR)
    await assertSucceeds(approveRequest(s.db('A'), 'A', s.groupId, s.invitationId, 'B'))
  })

  it('端末の時計の値を発行時刻・申請時刻にできない', async () => {
    const s = await groupWithInvitation(env)
    const db = s.db('A')
    const future = Timestamp.fromMillis(Date.now() + 24 * HOUR)
    await setInvitationAge(env, s.groupId, s.invitationId, 25 * HOUR)
    // 時刻のほかは成立する書き込みにして、時刻の検査だけで拒否されることを確かめる。
    const issue = (createdAt: unknown) => {
      const ref = doc(collection(db, `groups/${s.groupId}/invitations`))
      const batch = writeBatch(db)
      batch.set(ref, { createdAt, status: 'active', requestCount: 0, epoch: 0 })
      batch.update(doc(db, `groups/${s.groupId}`), { activeInvitationId: ref.id })
      return batch.commit().then(() => ref.id)
    }
    await assertFails(issue(future))
    const invitationId = await assertSucceeds(issue(serverTimestamp()))
    const apply = (requestedAt: unknown) => {
      const applicant = s.db('B')
      const batch = writeBatch(applicant)
      batch.set(doc(applicant, `groups/${s.groupId}/invitations/${invitationId}/requests/B`), {
        applicantUid: 'B',
        nickname: 'B',
        email: 'B@example.com',
        requestedAt,
        status: 'pending',
        joinCount: 0,
      })
      batch.update(doc(applicant, `groups/${s.groupId}/invitations/${invitationId}`), {
        requestCount: increment(1),
      })
      return batch.commit()
    }
    await assertFails(apply(future))
    await assertSucceeds(apply(serverTimestamp()))
  })
})

describe('P02-04 取消', () => {
  it('取消の後は、承認も新規の申請もできず、承認待ちの申請は残らない', async () => {
    const s = await groupWithInvitation(env)
    await requestJoin(s.db('B'), 'B', s.groupId, s.invitationId, 'B')
    await revokeInvitation(s.db('A'), s.groupId, s.invitationId)
    expect(
      await readAsAdmin(env, `groups/${s.groupId}/invitations/${s.invitationId}/requests/B`),
    ).toEqual({
      applicantUid: 'B',
      status: 'invalidated',
      reason: 'revoked',
    })
    await assertFails(
      approveRequest(s.db('A'), 'A', s.groupId, s.invitationId, 'B', { clientChecks: false }),
    )
    await assertFails(requestJoin(s.db('C'), 'C', s.groupId, s.invitationId, 'C'))
  })

  it(`取消と申請を同時に行っても、取り消したリンクに承認待ちの申請が残らない（${REPEAT.toString()}回）`, async () => {
    for (let i = 0; i < REPEAT; i++) {
      await env.clearFirestore()
      const s = await groupWithInvitation(env)
      const [revoked] = await settle(
        '取消と申請を同時に行っても、取り消したリンクに承認待ちの申請が残らない',
        [
          revokeInvitation(s.db('A'), s.groupId, s.invitationId, { clientChecks: false }),
          requestJoin(s.db('B'), 'B', s.groupId, s.invitationId, 'B'),
        ],
      )
      expect(revoked).toBe(true)
      const request = await readAsAdmin(
        env,
        `groups/${s.groupId}/invitations/${s.invitationId}/requests/B`,
      )
      expect(request?.status).not.toBe('pending')
    }
  })

  it(`取消と承認を同時に行うと、どちらか一方だけが成立する（${REPEAT.toString()}回）`, async () => {
    for (let i = 0; i < REPEAT; i++) {
      await env.clearFirestore()
      const s = await groupWithInvitation(env)
      await requestJoin(s.db('B'), 'B', s.groupId, s.invitationId, 'B')
      await requestJoin(s.db('C'), 'C', s.groupId, s.invitationId, 'C')
      const [revoked, approved] = await settle(
        '取消と承認を同時に行うと、どちらか一方だけが成立する',
        [
          revokeInvitation(s.db('A'), s.groupId, s.invitationId, { clientChecks: false }),
          approveRequest(s.db('A', 1), 'A', s.groupId, s.invitationId, 'B', {
            clientChecks: false,
          }),
        ],
      )
      expect(revoked).not.toBe(approved)
      const group = await readAsAdmin(env, `groups/${s.groupId}`)
      const invitation = await readAsAdmin(env, `groups/${s.groupId}/invitations/${s.invitationId}`)
      expect(group?.memberUids).toEqual(approved ? ['A', 'B'] : ['A'])
      expect(invitation?.status).toBe(approved ? 'consumed' : 'revoked')
      for (const uid of ['B', 'C']) {
        const request = await readAsAdmin(
          env,
          `groups/${s.groupId}/invitations/${s.invitationId}/requests/${uid}`,
        )
        expect(request?.status).not.toBe('pending')
      }
    }
  })
})

describe('P02-10 有効なリンクは1本', () => {
  it('有効なリンクがある間は発行できない（画面を通さない直接の書き込みを含む）', async () => {
    const s = await groupWithInvitation(env)
    await assertFails(issueInvitation(s.db('A'), s.groupId))
    const db = s.db('A')
    const ref = doc(collection(db, `groups/${s.groupId}/invitations`))
    await assertFails(
      setDoc(ref, { createdAt: Timestamp.now(), status: 'active', requestCount: 0 }),
    )
    await assertFails(updateDoc(doc(db, `groups/${s.groupId}`), { activeInvitationId: 'other' }))
  })

  it(`有効なリンクがないときに2台から同時に発行すると、有効なリンクは1本（${REPEAT.toString()}回）`, async () => {
    for (let i = 0; i < REPEAT; i++) {
      await env.clearFirestore()
      const s = await groupWithInvitation(env)
      await revokeInvitation(s.db('A'), s.groupId, s.invitationId)
      const results = await settle(
        '有効なリンクがないときに2台から同時に発行すると、有効なリンクは1本',
        [issueInvitation(s.db('A'), s.groupId), issueInvitation(s.db('A', 1), s.groupId)],
      )
      expect(results.filter(Boolean)).toHaveLength(1)
      const active = await activeInvitations(s.groupId)
      expect(active).toHaveLength(1)
      expect((await readAsAdmin(env, `groups/${s.groupId}`))?.activeInvitationId).toBe(active[0])
    }
  })

  it('確認中に元のリンクの期限が切れた：新しいリンクを発行した後の元のリンクの取消は拒否し、申請は変わらない', async () => {
    const s = await groupWithInvitation(env)
    await requestJoin(s.db('B'), 'B', s.groupId, s.invitationId, 'B')
    await setInvitationAge(env, s.groupId, s.invitationId, 24 * HOUR + MARGIN)
    const newId = await issueInvitation(s.db('A'), s.groupId)
    await requestJoin(s.db('C'), 'C', s.groupId, newId, 'C')
    await assertFails(revokeInvitation(s.db('A'), s.groupId, s.invitationId))
    expect((await readAsAdmin(env, `groups/${s.groupId}/invitations/${newId}`))?.status).toBe(
      'active',
    )
    expect(
      (await readAsAdmin(env, `groups/${s.groupId}/invitations/${s.invitationId}/requests/B`))
        ?.status,
    ).toBe('pending')
    expect(
      (await readAsAdmin(env, `groups/${s.groupId}/invitations/${newId}/requests/C`))?.status,
    ).toBe('pending')
  })

  it('期限内に別の操作で取り消された：新しいリンクを発行した後の元のリンクの取消は拒否し、新しいリンクの申請は変わらない', async () => {
    const s = await groupWithInvitation(env)
    await revokeInvitation(s.db('A'), s.groupId, s.invitationId)
    const newId = await issueInvitation(s.db('A'), s.groupId)
    await requestJoin(s.db('C'), 'C', s.groupId, newId, 'C')
    await assertFails(
      updateDoc(doc(s.db('A'), `groups/${s.groupId}/invitations/${s.invitationId}`), {
        status: 'revoked',
      }),
    )
    expect((await readAsAdmin(env, `groups/${s.groupId}/invitations/${newId}`))?.status).toBe(
      'active',
    )
    expect(
      (await readAsAdmin(env, `groups/${s.groupId}/invitations/${newId}/requests/C`))?.status,
    ).toBe('pending')
  })
})
