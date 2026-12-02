import { countGraphemes } from '@/shared/utils/grapheme'
import { err, ok, type Result } from '@/shared/utils/result'

export type NameError =
  | { readonly code: 'name-empty' }
  | { readonly code: 'name-too-long'; readonly length: number; readonly max: number }

/**
 * 前後の空白を除いた名前を返す。長さも除いた後の名前を書記素で数える。
 * すべての名前に共通のルール（requirements.md 第5章）。上限は名前ごとに呼び出し側が渡す。
 */
export function parseName(input: string, max: number): Result<string, NameError> {
  const name = input.trim()
  if (name === '') return err({ code: 'name-empty' })

  const length = countGraphemes(name)
  if (length > max) return err({ code: 'name-too-long', length, max })

  return ok(name)
}
