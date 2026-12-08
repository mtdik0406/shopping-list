import type { Router } from "vue-router";

/**
 * ログインし直して戻った印は、戻った先の S-34（アカウント削除）だけが使う。ほかの画面へ移ったら捨て、
 * 後で S-34 を開いただけで確認なしに削除しないようにする（FR-009）。
 */
export function discardUnusedReauthentication(
  router: Router,
  take: () => Promise<unknown>,
) {
  router.afterEach((to, _from, failure) => {
    if (failure === undefined && to.name !== "account-delete") void take();
  });
}
