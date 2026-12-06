import { type NameError, parseName } from "./name-policy";
import type { Result } from "@/shared/utils/result";

const MAX_PRODUCT_NAME_LENGTH = 100;

/** 定番商品とリスト商品で共通（FR-013・FR-019、FR-015・FR-036 で互いにコピーする）。 */
export function parseProductName(input: string): Result<string, NameError> {
  return parseName(input, MAX_PRODUCT_NAME_LENGTH);
}

/** 商品名の重複判定に使うキー（FR-019）。購入先名には使わない（FR-011）。 */
export function toNameKey(name: string): string {
  // NFKC で先頭に空白が現れる文字（「¨」など）があるため、trim は最後に行う。
  return name.normalize("NFKC").toLowerCase().trim();
}
