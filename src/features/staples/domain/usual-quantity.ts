import { err, ok, type Result } from "@/shared/utils/result";

const MIN_USUAL_QUANTITY = 1;
const MAX_USUAL_QUANTITY = 9;
export const DEFAULT_USUAL_QUANTITY = 1;

export interface UsualQuantityError {
  readonly code: "usual-quantity-invalid";
}

/** 定番商品のいつもの数量（FR-013）。 */
export function parseUsualQuantity(
  input: number,
): Result<number, UsualQuantityError> {
  return Number.isInteger(input) &&
    input >= MIN_USUAL_QUANTITY &&
    input <= MAX_USUAL_QUANTITY
    ? ok(input)
    : err({ code: "usual-quantity-invalid" });
}
