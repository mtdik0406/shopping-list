import { err, ok, type Result } from "@/shared/utils/result";

const MIN_QUANTITY = 1;
export const MAX_QUANTITY = 9;
export const DEFAULT_QUANTITY = 1;

export interface QuantityError {
  readonly code: "quantity-invalid";
}

/** リスト商品の数量（FR-019）。 */
export function parseQuantity(input: number): Result<number, QuantityError> {
  return Number.isInteger(input) &&
    input >= MIN_QUANTITY &&
    input <= MAX_QUANTITY
    ? ok(input)
    : err({ code: "quantity-invalid" });
}
