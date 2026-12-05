// PoC-02 のクライアント側の操作。本番の Repository は最初のユースケースで作り、ここでは Rules と組み合わせた成否を確かめる。
import {
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentReference,
  type Firestore,
  type Transaction,
} from 'firebase/firestore'

let retries = 0

/** 前回の呼び出しからのトランザクションの再試行の回数。同時の操作が実際に重なった証拠として記録する。 */
export function takeRetries(): number {
  const count = retries
  retries = 0
  return count
}

function counted<T>(body: (tx: Transaction) => Promise<T>): (tx: Transaction) => Promise<T> {
  let attempt = 0
  return (tx) => {
    if (attempt++ > 0) retries++
    return body(tx)
  }
}

export type InvalidReason = 'revoked' | 'other-member-joined' | 'joined-by-other-request'

export async function registerUser(db: Firestore, uid: string) {
  await setDoc(doc(db, `users/${uid}`), {
    currentGroupId: null,
    joinCount: 0,
    createdAt: serverTimestamp(),
  })
}

export async function createGroup(
  db: Firestore,
  uid: string,
  nickname: string,
  { clientChecks = true } = {},
): Promise<string> {
  const groupRef = doc(collection(db, 'groups'))
  await runTransaction(
    db,
    counted(async (tx) => {
      const user = await tx.get(doc(db, `users/${uid}`))
      if (clientChecks && user.get('currentGroupId') !== null) throw new Error('already-in-group')
      tx.set(groupRef, {
        adminUid: uid,
        memberUids: [uid],
        activeInvitationId: null,
        epoch: 0,
        status: 'active',
        createdAt: serverTimestamp(),
      })
      tx.set(doc(db, `groups/${groupRef.id}/members/${uid}`), {
        uid,
        role: 'admin',
        nickname,
        joinedAt: serverTimestamp(),
        invitationId: null,
      })
      tx.update(doc(db, `users/${uid}`), { currentGroupId: groupRef.id, joinCount: increment(1) })
    }),
  )
  return groupRef.id
}

/** 招待リンクの発行。招待文書の ID を URL のトークンにする。 */
export async function issueInvitation(db: Firestore, groupId: string): Promise<string> {
  const groupRef = doc(db, `groups/${groupId}`)
  const invitationRef = doc(collection(db, `groups/${groupId}/invitations`))
  await runTransaction(
    db,
    counted(async (tx) => {
      const group = await tx.get(groupRef)
      const current = group.get('activeInvitationId') as string | null
      // 取消と同時に発行したときに検出できるよう、元のリンクも読む。
      if (current !== null) await tx.get(doc(db, `groups/${groupId}/invitations/${current}`))
      tx.set(invitationRef, {
        createdAt: serverTimestamp(),
        status: 'active',
        requestCount: 0,
        epoch: group.get('epoch') as number,
      })
      tx.update(groupRef, { activeInvitationId: invitationRef.id })
    }),
  )
  return invitationRef.id
}

async function pendingRequestRefs(db: Firestore, groupId: string, invitationId: string) {
  const snapshot = await getDocs(
    query(
      collection(db, `groups/${groupId}/invitations/${invitationId}/requests`),
      where('status', '==', 'pending'),
    ),
  )
  return snapshot.docs.map((d) => d.ref)
}

function invalidated(reason: InvalidReason, applicantUid: string) {
  return { applicantUid, status: 'invalidated', reason }
}

/** 取消。表示していたリンクだけを取り消し、その承認待ちの申請も無効にする（FR-004・FR-006）。 */
export async function revokeInvitation(
  db: Firestore,
  groupId: string,
  invitationId: string,
  { clientChecks = true } = {},
) {
  const invitationRef = doc(db, `groups/${groupId}/invitations/${invitationId}`)
  await runTransaction(
    db,
    counted(async (tx) => {
      // 申請は招待文書の申請数を増やすので、読んだ後に申請が増えると、この書き込みは版の不一致で再試行になる。
      const invitation = await tx.get(invitationRef)
      if (clientChecks && invitation.get('status') !== 'active') throw new Error('not-active')
      const pending = await pendingRequestRefs(db, groupId, invitationId)
      for (const ref of pending) await tx.get(ref)
      tx.update(invitationRef, { status: 'revoked' })
      for (const ref of pending) {
        tx.set(ref, invalidated('revoked', ref.id))
      }
    }),
  )
}

export async function requestJoin(
  db: Firestore,
  uid: string,
  groupId: string,
  invitationId: string,
  nickname: string,
  email = `${uid}@example.com`,
) {
  const user = await getDoc(doc(db, `users/${uid}`))
  const batch = writeBatch(db)
  batch.set(doc(db, `groups/${groupId}/invitations/${invitationId}/requests/${uid}`), {
    applicantUid: uid,
    nickname,
    email,
    requestedAt: serverTimestamp(),
    status: 'pending',
    joinCount: user.get('joinCount') as number,
  })
  batch.update(doc(db, `groups/${groupId}/invitations/${invitationId}`), {
    requestCount: increment(1),
  })
  await batch.commit()
}

export async function rejectRequest(
  db: Firestore,
  groupId: string,
  invitationId: string,
  uid: string,
) {
  const ref = doc(db, `groups/${groupId}/invitations/${invitationId}/requests/${uid}`)
  await runTransaction(
    db,
    counted(async (tx) => {
      const request = await tx.get(ref)
      if (request.get('status') !== 'pending') throw new Error('not-pending')
      tx.set(ref, { applicantUid: uid, status: 'rejected', reason: 'rejected' })
    }),
  )
}

/**
 * 承認（FR-006）。参加を成立させ、同じトランザクションで、すべての有効なリンクと承認待ちの申請を無効にする。
 * Web SDK のトランザクションはクエリを読めないので、クエリの結果の文書を tx.get で読み、版の不一致で同時の変更を検出する。
 */
export async function approveRequest(
  db: Firestore,
  adminUid: string,
  groupId: string,
  invitationId: string,
  uid: string,
  { clientChecks = true } = {},
) {
  const groupRef = doc(db, `groups/${groupId}`)
  await runTransaction(
    db,
    counted(async (tx) => {
      const group = await tx.get(groupRef)
      if (clientChecks && (group.get('memberUids') as string[]).length !== 1)
        throw new Error('group-full')

      const invitations = await getDocs(collection(db, `groups/${groupId}/invitations`))
      const activeInvitations: DocumentReference[] = []
      const pending: DocumentReference[] = []
      for (const invitation of invitations.docs) {
        const current = await tx.get(invitation.ref)
        if (current.get('status') === 'active') activeInvitations.push(invitation.ref)
        pending.push(...(await pendingRequestRefs(db, groupId, invitation.id)))
      }
      const targetRef = doc(db, `groups/${groupId}/invitations/${invitationId}/requests/${uid}`)
      const pendingSnapshots = await Promise.all(pending.map((ref) => tx.get(ref)))
      const target = pendingSnapshots.find((s) => s.ref.path === targetRef.path)
      if (clientChecks && target?.get('status') !== 'pending') throw new Error('not-pending')

      tx.update(groupRef, {
        memberUids: [adminUid, uid],
        activeInvitationId: null,
        epoch: increment(1),
      })
      tx.set(doc(db, `groups/${groupId}/members/${uid}`), {
        uid,
        role: 'member',
        nickname: (target?.get('nickname') as string | undefined) ?? uid,
        joinedAt: serverTimestamp(),
        invitationId,
      })
      tx.update(doc(db, `users/${uid}`), { currentGroupId: groupId, joinCount: increment(1) })
      tx.set(targetRef, { applicantUid: uid, status: 'approved', reason: 'approved' })
      for (const ref of activeInvitations) {
        tx.update(ref, { status: ref.id === invitationId ? 'consumed' : 'invalidated' })
      }
      for (const snapshot of pendingSnapshots) {
        if (snapshot.ref.path === targetRef.path || snapshot.get('status') !== 'pending') continue
        const reason = snapshot.id === uid ? 'joined-by-other-request' : 'other-member-joined'
        tx.set(snapshot.ref, invalidated(reason, snapshot.id))
      }
    }),
  )
}

/** 脱退（本人）・除外（管理者）。利用中のリストの担当を管理者へ付け替え、終了済みのリストは変えない（FR-007）。 */
export async function removeMember(db: Firestore, actorUid: string, groupId: string, uid: string) {
  const groupRef = doc(db, `groups/${groupId}`)
  await runTransaction(
    db,
    counted(async (tx) => {
      const group = await tx.get(groupRef)
      const adminUid = group.get('adminUid') as string
      const lists = await getDocs(
        query(collection(db, `groups/${groupId}/lists`), where('status', '==', 'active')),
      )
      const items: DocumentReference[] = []
      for (const list of lists.docs) {
        // リストが同時に終了したときに、終了済みの商品の担当を書き換えないよう、リストも読む。
        await tx.get(list.ref)
        const assigned = await getDocs(
          query(collection(db, `${list.ref.path}/items`), where('assigneeUid', '==', uid)),
        )
        items.push(...assigned.docs.map((d) => d.ref))
      }
      for (const ref of items) await tx.get(ref)
      for (const ref of items) tx.update(ref, { assigneeUid: adminUid })
      tx.delete(doc(db, `groups/${groupId}/members/${uid}`))
      tx.update(groupRef, { memberUids: [adminUid] })
      if (actorUid === uid) tx.update(doc(db, `users/${uid}`), { currentGroupId: null })
    }),
  )
}

/** 除外された利用者が、次に開いたときに所属を消す。 */
export async function clearMembership(db: Firestore, uid: string) {
  await updateDoc(doc(db, `users/${uid}`), { currentGroupId: null })
}
