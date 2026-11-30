import { describe, expect, it } from 'vitest'
import { DEFAULT_QUANTITY, parseQuantity, toNameKey } from '@/shared/utils/product'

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

describe('T-INV-02 商品名の正規化（NFKC と小文字化）', () => {
  it.each([
    { label: '全角と半角の英字', a: 'ＭＩＬＫ', b: 'MILK' },
    { label: '大文字と小文字', a: 'Milk', b: 'mILK' },
    { label: '半角カナと全角カナ', a: 'ｷﾞｭｳﾆｭｳ', b: 'ギュウニュウ' },
    { label: '結合文字の濁点', a: 'か\u3099', b: 'が' },
    { label: '前後の半角・全角・改行しない空白', a: ' \u3000牛乳\u00A0', b: '牛乳' },
    { label: '途中の全角空白と半角空白', a: '牛乳\u3000大', b: '牛乳 大' },
    { label: '丸数字と数字', a: '①', b: '1' },
    { label: '組文字', a: '㌔', b: 'キロ' },
  ])('同じとみなす：$label', ({ a, b }) => {
    expect(toNameKey(a)).toBe(toNameKey(b))
  })

  it.each([
    { label: 'ひらがなとカタカナ', a: 'りんご', b: 'リンゴ' },
    { label: '途中の空白の有無', a: '牛乳 大', b: '牛乳大' },
    { label: '先頭のゼロ幅空白', a: '\u200B牛乳', b: '牛乳' },
    { label: 'ß と SS', a: 'Straße', b: 'STRASSE' },
    { label: '点のない ı と I', a: 'ı', b: 'I' },
    { label: '点のある İ と i', a: 'İ', b: 'i' },
    { label: '語末の ς と単独の Σ', a: 'ς', b: 'Σ' },
  ])('別の商品とみなす：$label', ({ a, b }) => {
    expect(toNameKey(a)).not.toBe(toNameKey(b))
  })

  it.each(['\u00A8', '\u00AF', '\u0130\u0323', 'ＭＩＬＫ'])(
    '正規化を繰り返しても変わらない：%s',
    (name) => {
      const key = toNameKey(name)
      expect(toNameKey(key)).toBe(key)
    },
  )
})
