import { appendFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { Timestamp } from 'firebase/firestore'
import type { ClientEvent } from './client/protocol'
import { Device, readAsAdmin, writeAsAdmin } from './emulator'

/** 管理者 A とメンバー B のグループに、B が担当する未購入の商品を1つ持つ利用中のリストを作る。 */
async function seed(groupId: string) {
  const now = Timestamp.now()
  await writeAsAdmin(`groups/${groupId}`, {
    adminUid: 'A',
    memberUids: ['A', 'B'],
    activeInvitationId: null,
    status: 'active',
    createdAt: now,
  })
  for (const [uid, role] of [
    ['A', 'admin'],
    ['B', 'member'],
  ] as const) {
    await writeAsAdmin(`groups/${groupId}/members/${uid}`, {
      uid,
      role,
      nickname: uid,
      joinedAt: now,
      invitationId: null,
    })
  }
  await writeAsAdmin(`groups/${groupId}/lists/L`, { name: 'L', status: 'active', createdAt: now })
  await writeAsAdmin(`groups/${groupId}/lists/L/items/x`, {
    name: '牛乳',
    quantity: 1,
    assigneeUid: 'B',
    purchased: false,
  })
}

function lastSnapshot(events: ClientEvent[], path: string) {
  return events.findLast(
    (event): event is Extract<ClientEvent, { kind: 'snapshot' }> =>
      event.kind === 'snapshot' && event.path === path,
  )
}

for (const persistent of [true, false]) {
  for (const reload of [true, false]) {
    const name = `永続化${persistent ? 'あり' : 'なし'}・再読み込み${reload ? 'あり' : 'なし'}`

    test(`オフライン中にメンバーから外されると、未送信のチェックは拒否される（${name}）`, async ({
      browser,
      browserName,
    }, testInfo) => {
      const groupId = `g-${browserName}-${String(testInfo.workerIndex)}-${String(Date.now())}`
      const item = `groups/${groupId}/lists/L/items/x`
      await seed(groupId)

      const b = await Device.open(await browser.newContext(), 'B', persistent)
      await b.watch(item)
      await expect.poll(async () => lastSnapshot(await b.events(), item)?.fromCache).toBe(false)

      await b.goOffline()
      await b.commit('チェック', [{ type: 'update', path: item, data: { purchased: true } }])
      await expect
        .poll(async () => lastSnapshot(await b.events(), item)?.data?.purchased)
        .toBe(true)
      const beforeReload = await b.events()

      const a = await Device.open(await browser.newContext(), 'A', false)
      await a.commit('メンバーから外す', [
        { type: 'update', path: `groups/${groupId}`, data: { memberUids: ['A'] } },
        { type: 'delete', path: `groups/${groupId}/members/B` },
      ])
      await expect
        .poll(async () => (await a.events()).find((event) => event.kind === 'commit-settled'))
        .toMatchObject({ ok: true })

      if (reload) {
        await b.restorePageNetwork()
        await b.reload()
        await b.watch(item)
        await b.page.waitForTimeout(1_000)
      }
      const offlineAfterReload = reload ? await b.events() : []

      await b.goOnline()
      await b.waitForPendingWrites()
      await expect
        .poll(async () =>
          (await b.events()).some(
            (event) => event.kind === 'listen-error' || event.kind === 'pending-writes-settled',
          ),
        )
        .toBe(true)
      await b.page.waitForTimeout(2_000)
      const afterOnline = await b.events()

      expect(await readAsAdmin(item)).toMatchObject({ purchased: false })

      const observation = {
        browser: browserName,
        persistent,
        reload,
        beforeReload,
        offlineAfterReload,
        afterOnline: afterOnline.slice(reload ? offlineAfterReload.length : beforeReload.length),
      }
      await testInfo.attach('observation', {
        body: JSON.stringify(observation, null, 2),
        contentType: 'application/json',
      })
      const record = process.env.POC_RECORD
      if (record) appendFileSync(record, `${JSON.stringify(observation)}\n`)
    })
  }
}
