/** 拒否の後にサーバーから読んだリストの状態。削除中はないものとして扱う（ADR 0011）。 */
export type ListServerState = "active" | "closed" | "gone";

export type UnreflectedReason = "closed" | "deleted" | "unknown";

/**
 * サーバーが拒否した購入チェックの理由（ADR 0016「同じ起動の間」）。
 * リストが利用中のままなら、拒否の理由は分からない（商品が消された場合など）。
 */
export function unreflectedReason(state: ListServerState): UnreflectedReason {
  switch (state) {
    case "closed":
      return "closed";
    case "gone":
      return "deleted";
    case "active":
      return "unknown";
  }
}

/** 反映されなかった購入チェック。利用者が確認するまで知らせ続ける（ui.md 6.1）。理由が決まらなければ null。 */
export interface UnreflectedCheck {
  readonly listName: string;
  readonly itemName: string;
  readonly reason: UnreflectedReason | null;
}
