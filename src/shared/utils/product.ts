import { type NameError, parseName } from './name'
import { err, ok, type Result } from './result'

const MIN_QUANTITY = 1
export const MAX_QUANTITY = 9
export const DEFAULT_QUANTITY = 1

const MAX_PRODUCT_NAME_LENGTH = 100

export interface QuantityError {
  readonly code: 'quantity-invalid'
}

/** FR-013・FR-019 */
export function parseProductName(input: string): Result<string, NameError> {
  return parseName(input, MAX_PRODUCT_NAME_LENGTH)
}

/** FR-013・FR-019 */
export function parseQuantity(input: number): Result<number, QuantityError> {
  return Number.isInteger(input) && input >= MIN_QUANTITY && input <= MAX_QUANTITY
    ? ok(input)
    : err({ code: 'quantity-invalid' })
}

/** 商品名の重複判定に使うキー（FR-019）。購入先名には使わない（FR-011）。 */
export function toNameKey(name: string): string {
  // NFKC で先頭に空白が現れる文字（「¨」など）があるため、trim は最後に行う。
  return name.normalize('NFKC').toLowerCase().trim()
}
