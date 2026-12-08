/**
 * 購読の結果を画面に出すか。キャッシュだけの結果は、保存済みのリストのときだけ出す。
 * ほかは商品が欠けていることがある（FR-030）。
 */
export function showsItems(answered: boolean, saved: boolean): boolean {
  return answered || saved;
}

/** 商品が届くまでの画面。保存されていないリストは、オフラインでは読み込めない（ui.md 6.2）。 */
export function waitingState(
  offline: boolean,
  saved: boolean,
): "unsaved" | "loading" {
  return offline && !saved ? "unsaved" : "loading";
}
