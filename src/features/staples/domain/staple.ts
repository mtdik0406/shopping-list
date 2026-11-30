import type { NameError } from '@/shared/utils/name'
import {
  parseProductName,
  parseQuantity,
  type QuantityError,
  toNameKey,
} from '@/shared/utils/product'
import { err, ok, type Result } from '@/shared/utils/result'

interface StapleValues {
  readonly storeId: string
  readonly name: string
  readonly usualQty: number
}

interface Staple extends StapleValues {
  readonly id: string
}

/**
 * 登録・編集する定番商品を確かめる（FR-013）。名称変更と購入先変更の重複も拒否する。
 * 登録のときは editingId を null にする。
 */
export function checkStaple(
  staples: readonly Staple[],
  editingId: string | null,
  input: StapleValues,
): Result<
  StapleValues,
  NameError | QuantityError | { readonly code: 'staple-duplicate'; readonly name: string }
> {
  const name = parseProductName(input.name)
  if (!name.ok) return name
  const usualQty = parseQuantity(input.usualQty)
  if (!usualQty.ok) return usualQty

  const key = toNameKey(name.value)
  const duplicate = staples.find(
    (s) => s.id !== editingId && s.storeId === input.storeId && toNameKey(s.name) === key,
  )
  if (duplicate) return err({ code: 'staple-duplicate', name: duplicate.name })

  return ok({ storeId: input.storeId, name: name.value, usualQty: usualQty.value })
}
