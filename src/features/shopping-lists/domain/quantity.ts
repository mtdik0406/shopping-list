import type { Brand } from "@/shared/utils/brand";
import { err, ok, type Result } from "@/shared/utils/result";

export type Quantity = Brand<number, "Quantity">;

export const MIN_QUANTITY = 1;
export const MAX_QUANTITY = 9;
export const DEFAULT_QUANTITY = 1;

export interface QuantityError {
  readonly code: "quantity-invalid";
}

/** リスト商品の数量（FR-019）。 */
export function parseQuantity(input: number): Result<Quantity, QuantityError> {
  return Number.isInteger(input) &&
    input >= MIN_QUANTITY &&
    input <= MAX_QUANTITY
    ? ok(input as Quantity)
    : err({ code: "quantity-invalid" });
}

/** 行の数量は2以上のときだけ「×2」の形で示す（ui.md 第4章「数量」）。 */
export function showsQuantity(quantity: number): boolean {
  return quantity >= 2;
}
