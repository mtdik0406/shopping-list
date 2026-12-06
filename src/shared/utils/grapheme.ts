// 端末の言語設定で数え方が変わらないように、ロケールを固定する。
const segmenter = new Intl.Segmenter("ja", { granularity: "grapheme" });

/** 見た目の1文字（書記素）を1と数える。 */
export function countGraphemes(text: string): number {
  return Array.from(segmenter.segment(text)).length;
}

/** 先頭の1文字（書記素）。空なら空文字。 */
export function firstGrapheme(text: string): string {
  for (const { segment } of segmenter.segment(text)) return segment;
  return "";
}
