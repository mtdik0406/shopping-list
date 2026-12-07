/** 上限を超えた名前の文言「100文字以内（いま101文字）」（ui.md 6.3）。リスト名・購入先名は別の文言。 */
export function nameTooLongMessage(error: {
  readonly max: number;
  readonly length: number;
}): string {
  return `${String(error.max)}文字以内（いま${String(error.length)}文字）`;
}
