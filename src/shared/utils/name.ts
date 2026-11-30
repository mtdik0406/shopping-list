import { err, ok, type Result } from './result'

export type NameError =
  | { readonly code: 'name-empty' }
  | { readonly code: 'name-too-long'; readonly length: number; readonly max: number }

// 端末の言語設定で数え方が変わらないように、ロケールを固定する。
const segmenter = new Intl.Segmenter('ja', { granularity: 'grapheme' })

/** 見た目の1文字（書記素）を1と数える。 */
export function countCharacters(text: string): number {
  return Array.from(segmenter.segment(text)).length
}

/** 前後の空白を除いた名前を返す。長さも除いた後の名前で数える（requirements.md 第5章）。 */
export function parseName(input: string, max: number): Result<string, NameError> {
  const name = input.trim()
  if (name === '') return err({ code: 'name-empty' })

  const length = countCharacters(name)
  if (length > max) return err({ code: 'name-too-long', length, max })

  return ok(name)
}
