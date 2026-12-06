import { countGraphemes } from "@/shared/utils/grapheme";
import { err, ok, type Result } from "@/shared/utils/result";

export type NameError =
  | { readonly code: "name-empty" }
  | {
      readonly code: "name-too-long";
      readonly length: number;
      readonly max: number;
    };

// 見た目が空になる名前（architecture.md「入力規則」）。
const INVISIBLE_ONLY = /^[\p{White_Space}\p{Default_Ignorable_Code_Point}]*$/u;

export function isBlankName(input: string): boolean {
  return INVISIBLE_ONLY.test(input);
}

/**
 * 前後の空白を除いた名前を返す。長さも除いた後の名前を書記素で数える。
 * 見えない文字だけの名前は空とみなす。見える文字と一緒なら取り除かない。
 * すべての名前に共通のルール（requirements.md 第5章）。上限は名前ごとに呼び出し側が渡す。
 */
export function parseName(
  input: string,
  max: number,
): Result<string, NameError> {
  const name = input.trim();
  if (isBlankName(name)) return err({ code: "name-empty" });

  const length = countGraphemes(name);
  if (length > max) return err({ code: "name-too-long", length, max });

  return ok(name);
}
