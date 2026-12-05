import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing'
import {
  collection,
  doc,
  getDocs,
  increment,
  serverTimestamp,
  writeBatch,
  type Firestore,
} from 'firebase/firestore'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createEnv, readAsAdmin } from '../poc-02/env'
import {
  addItem,
  createList,
  itemIdOf,
  newOpId,
  renameItem,
  setPurchased,
  undoAdd,
  updateItem,
  type AddResult,
  type ItemOpResult,
} from './operations'
import { race, REPEAT, sharedList, type ListScenario } from './scenario'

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

async function items(s: ListScenario, listId: string) {
  let all: Record<string, unknown>[] = []
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore() as unknown as Firestore
    const snapshot = await getDocs(collection(db, `groups/${s.groupId}/lists/${listId}/items`))
    all = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }))
  })
  return all
}

async function add(
  s: ListScenario,
  db: Firestore,
  listId: string,
  name: string,
  quantity: number,
  assigneeUid: string,
  opId = newOpId(),
) {
  return addItem(db, s.groupId, listId, { name, quantity, assigneeUid }, opId)
}

function value<T>(result: PromiseSettledResult<T> | undefined): T {
  if (result?.status !== 'fulfilled') throw new Error(`rejected: ${String(result?.reason)}`)
  return result.value
}

describe('P01-01 購入チェックの同時更新（FR-032）', () => {
  it(`A と B が同じ商品を購入済み・未購入へ同時に変えると、最後に確定した更新の値になる（${REPEAT.toString()}回）`, async () => {
    const s = await sharedList(env)
    const tally = { aLast: 0, bLast: 0, retried: 0 }
    for (let i = 0; i < REPEAT; i++) {
      const listId = await createList(s.a, s.groupId, s.storeId, `L${i.toString()}`)
      const added = await add(s, s.a, listId, '牛乳', 1, 'A')
      if (added.type !== 'added') throw new Error(added.type)
      const outcome = await race('P01-01 購入チェック', [
        setPurchased(s.a, s.groupId, listId, added.itemId, true, newOpId()),
        setPurchased(s.b, s.groupId, listId, added.itemId, false, newOpId()),
      ])
      if (outcome.retried) tally.retried++
      const [a, b] = outcome.results.map((r) => value(r)) as [ItemOpResult, ItemOpResult]
      if (a.type !== 'ok' || b.type !== 'ok') throw new Error('not ok')
      // 確定した順は、それぞれの操作が進めたリストの版で決まる。
      expect(new Set([a.revision, b.revision])).toEqual(new Set([2, 3]))
      const last = a.revision > b.revision
      if (last) tally.aLast++
      else tally.bLast++
      const [item] = await items(s, listId)
      expect(item.purchased).toBe(last)
      expect((await readAsAdmin(env, `groups/${s.groupId}/lists/${listId}`))?.revision).toBe(3)
    }
    console.info('P01-01', JSON.stringify(tally))
  })
})

describe('P01-02 同じ商品名の同時追加（FR-019〜021）', () => {
  it(`表記の違う同じ商品名を同時に追加すると、1商品に合算し、先の担当を残し、購入済みを未購入に戻す（${REPEAT.toString()}回）`, async () => {
    const s = await sharedList(env)
    const tally = { aFirst: 0, bFirst: 0, retried: 0 }
    for (let i = 0; i < REPEAT; i++) {
      const listId = await createList(s.a, s.groupId, s.storeId, `L${i.toString()}`)
      const outcome = await race('P01-02 同時追加（新規）', [
        add(s, s.a, listId, 'Milk', 2, 'A'),
        add(s, s.b, listId, ' ｍｉｌｋ ', 3, 'B'),
      ])
      if (outcome.retried) tally.retried++
      const [a, b] = outcome.results.map((r) => value(r))
      expect(new Set([a.type, b.type])).toEqual(new Set(['added', 'merged']))
      const first = a.type === 'added' ? 'A' : 'B'
      if (first === 'A') tally.aFirst++
      else tally.bFirst++
      const all = await items(s, listId)
      expect(all).toHaveLength(1)
      expect(all[0]).toMatchObject({ quantity: 5, assigneeUid: first, purchased: false })
    }
    console.info('P01-02 新規', JSON.stringify(tally))
  })

  it(`購入済みの商品へ同時に追加すると、両方を合算して未購入に戻し、担当は変えない（${REPEAT.toString()}回）`, async () => {
    const s = await sharedList(env)
    for (let i = 0; i < REPEAT; i++) {
      const listId = await createList(s.a, s.groupId, s.storeId, `L${i.toString()}`)
      const first = await add(s, s.a, listId, '牛乳', 1, 'A')
      if (first.type !== 'added') throw new Error(first.type)
      await setPurchased(s.a, s.groupId, listId, first.itemId, true, newOpId())
      const outcome = await race('P01-02 同時追加（購入済み）', [
        add(s, s.a, listId, '牛乳', 2, 'A'),
        add(s, s.b, listId, '牛乳', 3, 'B'),
      ])
      expect(outcome.results.map((r) => value(r).type)).toEqual(['merged', 'merged'])
      const all = await items(s, listId)
      expect(all).toHaveLength(1)
      expect(all[0]).toMatchObject({ quantity: 6, assigneeUid: 'A', purchased: false })
    }
  })

  it(`合算で9を超える追加を同時に送ると、超える方を拒否し、数量は9以下（${REPEAT.toString()}回）`, async () => {
    const s = await sharedList(env)
    for (let i = 0; i < REPEAT; i++) {
      const listId = await createList(s.a, s.groupId, s.storeId, `L${i.toString()}`)
      await add(s, s.a, listId, '牛乳', 5, 'A')
      const outcome = await race('P01-02 同時追加（上限）', [
        add(s, s.a, listId, '牛乳', 3, 'A'),
        add(s, s.b, listId, '牛乳', 3, 'B'),
      ])
      const types = outcome.results.map((r) => value(r).type).sort()
      expect(types).toEqual(['merged', 'total-exceeds-max'])
      expect((await items(s, listId))[0]).toMatchObject({ quantity: 8 })
    }
  })

  it('同じ正規化後の名前を、別の文書 ID で作ることはできない', async () => {
    const s = await sharedList(env)
    await add(s, s.a, s.listId, '牛乳', 1, 'A')
    const batch = writeBatch(s.b)
    batch.set(doc(s.b, `groups/${s.groupId}/lists/${s.listId}/items/${'Z'.repeat(64)}`), {
      name: '牛乳',
      nameKey: '牛乳',
      quantity: 1,
      assigneeUid: 'B',
      purchased: false,
      updatedAt: serverTimestamp(),
      lastOpId: 'x',
    })
    batch.update(doc(s.b, `groups/${s.groupId}/lists/${s.listId}`), {
      revision: increment(1),
      updatedAt: serverTimestamp(),
    })
    await assertFails(batch.commit())
  })
})

describe('P01-03 上限と名称変更の重複（FR-018・020）', () => {
  it('合算で9を超える追加と、名称変更での重複は拒否し、既存の値を変えない', async () => {
    const s = await sharedList(env)
    const milk = await add(s, s.a, s.listId, '牛乳', 9, 'A')
    const egg = await add(s, s.a, s.listId, '卵', 1, 'B')
    if (milk.type !== 'added' || egg.type !== 'added') throw new Error('setup')
    const before = await items(s, s.listId)

    expect(await add(s, s.b, s.listId, '牛乳', 1, 'B')).toEqual({
      type: 'total-exceeds-max',
      total: 10,
    })
    expect(await renameItem(s.b, s.groupId, s.listId, egg.itemId, 'ＭＩＬＫ', newOpId())).toEqual(
      expect.objectContaining({ type: 'ok' }),
    )
    const renamed = await itemIdOf('ＭＩＬＫ')
    expect(await renameItem(s.b, s.groupId, s.listId, renamed, ' 牛乳', newOpId())).toEqual({
      type: 'item-duplicate',
    })
    const after = await items(s, s.listId)
    expect(after.find((i) => i.id === milk.itemId)).toEqual(
      before.find((i) => i.id === milk.itemId),
    )
    expect(after.find((i) => i.id === renamed)).toMatchObject({
      name: 'ＭＩＬＫ',
      assigneeUid: 'B',
    })
  })

  it('読まずに直接書いても、数量を10以上・0以下・整数以外にできない', async () => {
    const s = await sharedList(env)
    const milk = await add(s, s.a, s.listId, '牛乳', 9, 'A')
    if (milk.type !== 'added') throw new Error(milk.type)
    for (const quantity of [10, 0, 1.5]) {
      const batch = writeBatch(s.b)
      batch.update(doc(s.b, `groups/${s.groupId}/lists/${s.listId}/items/${milk.itemId}`), {
        quantity,
        updatedAt: serverTimestamp(),
        lastOpId: 'x',
      })
      batch.update(doc(s.b, `groups/${s.groupId}/lists/${s.listId}`), {
        revision: increment(1),
        updatedAt: serverTimestamp(),
      })
      await assertFails(batch.commit())
    }
    const ok = writeBatch(s.b)
    ok.update(doc(s.b, `groups/${s.groupId}/lists/${s.listId}/items/${milk.itemId}`), {
      quantity: 8,
      updatedAt: serverTimestamp(),
      lastOpId: 'x',
    })
    ok.update(doc(s.b, `groups/${s.groupId}/lists/${s.listId}`), {
      revision: increment(1),
      updatedAt: serverTimestamp(),
    })
    await assertSucceeds(ok.commit())
  })

  it(`名称変更と、同じ名前の追加を同時に行うと、同じ名前の商品は1件（${REPEAT.toString()}回）`, async () => {
    const s = await sharedList(env)
    const tally = { renamed: 0, rejected: 0 }
    for (let i = 0; i < REPEAT; i++) {
      const listId = await createList(s.a, s.groupId, s.storeId, `L${i.toString()}`)
      const egg = await add(s, s.a, listId, '卵', 1, 'A')
      if (egg.type !== 'added') throw new Error(egg.type)
      const outcome = await race<ItemOpResult | AddResult>('P01-03 名称変更と追加', [
        renameItem(s.a, s.groupId, listId, egg.itemId, '牛乳', newOpId()),
        add(s, s.b, listId, '牛乳', 2, 'B'),
      ])
      const rename = value(outcome.results[0]) as ItemOpResult
      if (rename.type === 'ok') tally.renamed++
      else tally.rejected++
      const all = await items(s, listId)
      const milkId = await itemIdOf('牛乳')
      expect(all.filter((item) => item.id === milkId)).toHaveLength(1)
      if (rename.type === 'item-duplicate') {
        expect(all.find((item) => item.id === egg.itemId)).toMatchObject({ name: '卵' })
      }
    }
    console.info('P01-03 名称変更と追加', JSON.stringify(tally))
  })
})

describe('P01-06 同じ操作 ID の再送', () => {
  it('応答が失われて同じ操作 ID で送り直しても、二重に合算しない。相手の変更を挟んでも同じ', async () => {
    const s = await sharedList(env)
    const opId = newOpId()
    const first = await add(s, s.a, s.listId, '牛乳', 2, 'A', opId)
    expect(first.type).toBe('added')
    expect(await add(s, s.a, s.listId, '牛乳', 2, 'A', opId)).toMatchObject({
      type: 'already-applied',
    })
    const mergeOp = newOpId()
    expect((await add(s, s.a, s.listId, '牛乳', 3, 'A', mergeOp)).type).toBe('merged')
    await setPurchased(s.b, s.groupId, s.listId, await itemIdOf('牛乳'), true, newOpId())
    expect(await add(s, s.a, s.listId, '牛乳', 3, 'A', mergeOp)).toMatchObject({
      type: 'already-applied',
    })
    expect((await items(s, s.listId))[0]).toMatchObject({ quantity: 5, purchased: true })
  })

  it(`同じ操作 ID の2つの送信が同時に届いても、適用は1回（${REPEAT.toString()}回）`, async () => {
    const s = await sharedList(env)
    for (let i = 0; i < REPEAT; i++) {
      const listId = await createList(s.a, s.groupId, s.storeId, `L${i.toString()}`)
      await add(s, s.a, listId, '牛乳', 1, 'A')
      const opId = newOpId()
      const outcome = await race('P01-06 同時の再送', [
        add(s, s.a, listId, '牛乳', 2, 'A', opId),
        add(s, s.a, listId, '牛乳', 2, 'A', opId),
      ])
      const types = outcome.results.map((r) => value(r).type).sort()
      expect(types).toEqual(['already-applied', 'merged'])
      expect((await items(s, listId))[0]).toMatchObject({ quantity: 3 })
    }
  })

  it('同じ操作 ID の記録を書き換えて再送を通すことはできない', async () => {
    const s = await sharedList(env)
    const opId = newOpId()
    await add(s, s.a, s.listId, '牛乳', 2, 'A', opId)
    const batch = writeBatch(s.a)
    batch.set(doc(s.a, `groups/${s.groupId}/lists/${s.listId}/ops/${opId}`), {
      createdAt: serverTimestamp(),
    })
    batch.update(doc(s.a, `groups/${s.groupId}/lists/${s.listId}`), {
      revision: increment(1),
      updatedAt: serverTimestamp(),
    })
    await assertFails(batch.commit())
  })
})

describe('P01-10 取り消し（ui.md S-12）', () => {
  type Added = Extract<AddResult, { type: 'added' } | { type: 'merged' }>

  it('相手が変更していなければ、自分の直前の追加・合算を取り消せる', async () => {
    const s = await sharedList(env)
    const addOp = newOpId()
    const added = (await add(s, s.a, s.listId, '牛乳', 2, 'A', addOp)) as Added
    expect(await undoAdd(s.a, s.groupId, s.listId, added, addOp, newOpId())).toMatchObject({
      type: 'ok',
    })
    expect(await items(s, s.listId)).toHaveLength(0)

    const base = (await add(s, s.a, s.listId, '牛乳', 2, 'A')) as Added
    await setPurchased(s.a, s.groupId, s.listId, base.itemId, true, newOpId())
    const mergeOp = newOpId()
    const merged = (await add(s, s.a, s.listId, '牛乳', 3, 'A', mergeOp)) as Added
    await undoAdd(s.a, s.groupId, s.listId, merged, mergeOp, newOpId())
    expect((await items(s, s.listId))[0]).toMatchObject({ quantity: 2, purchased: true })
  })

  it('相手が後から変更した商品は取り消さず、相手の変更を残す', async () => {
    const s = await sharedList(env)
    const addOp = newOpId()
    const added = (await add(s, s.a, s.listId, '牛乳', 2, 'A', addOp)) as Added
    await setPurchased(s.b, s.groupId, s.listId, added.itemId, true, newOpId())
    expect(await undoAdd(s.a, s.groupId, s.listId, added, addOp, newOpId())).toEqual({
      type: 'changed-by-other',
    })
    expect((await items(s, s.listId))[0]).toMatchObject({ quantity: 2, purchased: true })
  })

  it(`取り消しと、相手の変更・購入チェックを同時に送ると、最終状態は確定した順で決まり、相手の確定した変更を失わない（${REPEAT.toString()}回）`, async () => {
    const s = await sharedList(env)
    const tally: Record<string, number> = {}
    for (let i = 0; i < REPEAT; i++) {
      const listId = await createList(s.a, s.groupId, s.storeId, `L${i.toString()}`)
      const merge = i % 2 === 1
      if (merge) await add(s, s.a, listId, '牛乳', 1, 'A')
      const addOp = newOpId()
      const added = (await add(s, s.a, listId, '牛乳', 2, 'A', addOp)) as Added
      const bChange =
        i % 4 < 2
          ? setPurchased(s.b, s.groupId, listId, added.itemId, true, newOpId())
          : updateItem(s.b, s.groupId, listId, added.itemId, { quantity: 7 }, newOpId())
      const outcome = await race<ItemOpResult>('P01-10 取り消しと相手の変更', [
        undoAdd(s.a, s.groupId, listId, added, addOp, newOpId()),
        bChange,
      ])
      const [undo, change] = outcome.results.map((r) => value(r)) as [ItemOpResult, ItemOpResult]
      const key = `${merge ? '合算' : '追加'}:取り消し=${undo.type}:相手=${change.type}`
      tally[key] = (tally[key] ?? 0) + 1
      const [item] = await items(s, listId)
      if (change.type === 'ok') {
        // 相手の変更が確定したら、その値が残る。取り消しが先に確定した場合は、取り消した後の値に相手の変更が載る。
        expect(item).toBeDefined()
        if (i % 4 < 2) expect(item.purchased).toBe(true)
        else expect(item.quantity).toBe(7)
        if (undo.type === 'ok') expect(change.revision).toBeGreaterThan(undo.revision)
      } else {
        // 相手の変更が確定しなかったのは、取り消しで商品が消えた場合だけ。
        expect(change.type).toBe('item-not-found')
        expect(undo.type).toBe('ok')
        expect(merge).toBe(false)
        expect(item).toBeUndefined()
      }
      if (undo.type === 'changed-by-other') {
        expect(change.type).toBe('ok')
      }
    }
    console.info('P01-10', JSON.stringify(tally))
  })
})
