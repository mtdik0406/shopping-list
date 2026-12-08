/** 上限を超えた名前の文言「100文字以内（いま101文字）」（ui.md 6.3）。リスト名・購入先名は別の文言。 */
export function nameTooLongMessage(error: {
  readonly max: number;
  readonly length: number;
}): string {
  return `${String(error.max)}文字以内（いま${String(error.length)}文字）`;
}

/** 名前の重複の文言「『牛乳』と重複しています」（ui.md 6.3）。商品・定番で同じ。購入先は別の文言。 */
export function duplicateNameMessage(name: string): string {
  return `『${name}』と重複しています`;
}
