/** 数量は2以上のときだけ「×2」の形で示し、1は示さない（ui.md 第4章「数量」）。 */
export function showsQuantity(quantity: number): boolean {
  return quantity >= 2;
}
