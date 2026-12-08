import type { Brand } from "@/shared/utils/brand";
import { err, ok, type Result } from "@/shared/utils/result";

export type UsualQuantity = Brand<number, "UsualQuantity">;

export const MIN_USUAL_QUANTITY = 1;
export const MAX_USUAL_QUANTITY = 9;
export const DEFAULT_USUAL_QUANTITY = 1;

export interface UsualQuantityError {
  readonly code: "usual-quantity-invalid";
}

/** 定番商品のいつもの数量（FR-013）。 */
export function parseUsualQuantity(
  input: number,
): Result<UsualQuantity, UsualQuantityError> {
  return Number.isInteger(input) &&
    input >= MIN_USUAL_QUANTITY &&
    input <= MAX_USUAL_QUANTITY
    ? ok(input as UsualQuantity)
    : err({ code: "usual-quantity-invalid" });
}

/** いつもの数量は2以上のときだけ「×N」の形で示す（ui.md S-20/21）。 */
export function showsUsualQuantity(usualQty: number): boolean {
  return usualQty >= 2;
}
