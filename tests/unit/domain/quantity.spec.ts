import { describe, expect, it } from 'vitest'
import {
  DEFAULT_QUANTITY,
  MAX_QUANTITY,
  parseQuantity,
} from '@/features/shopping-lists/domain/quantity'
import {
  DEFAULT_USUAL_QUANTITY,
  parseUsualQuantity,
} from '@/features/staples/domain/usual-quantity'

describe('T-INV-01 数量', () => {
  it.each([1, 9])('%d を受け付ける', (quantity) => {
    expect(parseQuantity(quantity)).toEqual({ ok: true, value: quantity })
  })

  it.each([0, 10, 1.5, -1, NaN, Infinity])('%d を拒否する', (quantity) => {
    expect(parseQuantity(quantity)).toEqual({ ok: false, error: { code: 'quantity-invalid' } })
  })

  it('初期値は1', () => {
    expect(DEFAULT_QUANTITY).toBe(1)
  })
})

describe('T-INV-01 いつもの数量', () => {
  it.each([1, 9])('%d を受け付ける', (quantity) => {
    expect(parseUsualQuantity(quantity)).toEqual({ ok: true, value: quantity })
  })

  it.each([0, 10, 1.5, -1, NaN, Infinity])('%d を拒否する', (quantity) => {
    expect(parseUsualQuantity(quantity)).toEqual({
      ok: false,
      error: { code: 'usual-quantity-invalid' },
    })
  })

  it('初期値は1', () => {
    expect(DEFAULT_USUAL_QUANTITY).toBe(1)
  })
})

// いつもの数量はリストの数量の初期値になる（FR-015、ADR 0008）。
describe('いつもの数量はリストの数量としても有効', () => {
  const candidates = [
    -1,
    0,
    0.5,
    1.5,
    NaN,
    Infinity,
    ...Array.from({ length: MAX_QUANTITY + 2 }, (_, i) => i),
  ]

  it.each(candidates)('%d', (quantity) => {
    const usual = parseUsualQuantity(quantity)
    if (usual.ok) expect(parseQuantity(usual.value)).toEqual({ ok: true, value: quantity })
  })

  it('初期値どうしも有効', () => {
    expect(parseQuantity(DEFAULT_USUAL_QUANTITY).ok).toBe(true)
  })
})
