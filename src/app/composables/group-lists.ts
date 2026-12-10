import { type Ref, ref, shallowRef, watch } from "vue";
import { useRemovalCheck } from "./removal";
import { appServices } from "../providers/services";
import { useSessionStore } from "../providers/session";
import type { UserUid } from "@/features/groups/domain/user-uid";
import { finishPendingDeletions } from "@/features/shopping-lists/application/delete-list";
import type {
  ActiveListEntry,
  ClosedListEntry,
  ListEntry,
} from "@/features/shopping-lists/application/shopping-list-repository";
import {
  type ListId,
  type ListProgress,
  listProgress,
} from "@/features/shopping-lists/domain/list";
import type { StoreOption } from "@/features/stores/domain/store";
import type { Unsubscribe } from "@/shared/utils/observer";

/**
 * グループの利用中のリストと購入先と、利用中のリストごとの商品を、画面を開いている間だけ購読する。
 * 履歴は増え続けるので、読む量を抑えるため、履歴のリストは一度表示してから購読し、
 * 履歴の商品は表示している間だけ購読する（Issue #217）。
 */
export function useGroupLists(showHistory: Readonly<Ref<boolean>>) {
  const session = useSessionStore();
  const stores = shallowRef<readonly StoreOption[]>();
  const lists = shallowRef<readonly ActiveListEntry[]>();
  /** 履歴を一度も表示していないときと、読み込むまでは undefined。 */
  const history = shallowRef<readonly ClosedListEntry[]>();
  const progress = shallowRef<ReadonlyMap<ListId, ListProgress>>(new Map());
  const failed = ref(false);
  const attempt = ref(0);

  const result = {
    stores,
    lists,
    history,
    progress,
    failed,
    reload: () => {
      attempt.value++;
    },
  };
  // ルートガードを通さずに描画したときは、何も購読しない。
  if (session.auth.type !== "signed-in" || session.membership.type !== "member")
    return result;
  const viewerUid: UserUid = session.auth.user.uid;
  const { groupId } = session.membership;
  const services = appServices();

  const { fail, checkMembers } = useRemovalCheck(viewerUid, () => {
    failed.value = true;
  });

  const progressSubscriptions = new Map<ListId, Unsubscribe>();
  function forgetProgress(id: ListId) {
    if (!progress.value.has(id)) return;
    const next = new Map(progress.value);
    next.delete(id);
    progress.value = next;
  }

  function stopProgress(keep: ReadonlySet<ListId> = new Set()) {
    for (const [id, unsubscribe] of progressSubscriptions) {
      if (keep.has(id)) continue;
      unsubscribe();
      progressSubscriptions.delete(id);
      forgetProgress(id);
    }
  }

  function followProgress() {
    const entries: readonly ListEntry[] = [
      ...(lists.value ?? []),
      ...(showHistory.value ? (history.value ?? []) : []),
    ];
    const followed = new Set(entries.map((l) => l.id));
    stopProgress(followed);
    for (const id of followed) {
      if (progressSubscriptions.has(id)) continue;
      progressSubscriptions.set(
        id,
        services.lists.observeItems(groupId, id, {
          next: (items) => {
            progress.value = new Map(progress.value).set(
              id,
              listProgress(items),
            );
          },
          // 1件の進捗が読めなくても、一覧は出す。除外はメンバーの一覧で検知する。
          // 購読をやめて控えから消し、次にリストの一覧が届いたときに購読し直す。
          error: () => {
            progressSubscriptions.get(id)?.();
            progressSubscriptions.delete(id);
            forgetProgress(id);
          },
        }),
      );
    }
  }

  // 一度表示したら、画面を閉じるまで購読を続け、切替の件数を出す。
  let historyRequested = false;
  let stopHistory: Unsubscribe | undefined;
  function followHistory() {
    historyRequested = true;
    if (stopHistory) return;
    stopHistory = services.lists.observeClosed(groupId, {
      next: (value) => {
        history.value = value;
        followProgress();
      },
      error: (error) => void fail(error),
    });
  }

  watch(
    attempt,
    (_, __, onCleanup) => {
      failed.value = false;
      stores.value = undefined;
      lists.value = undefined;
      history.value = undefined;
      progress.value = new Map();
      const unsubscribes = [
        services.members.observeMemberUids(groupId, {
          next: (uids) => void checkMembers(uids),
          error: (error) => void fail(error),
        }),
        services.stores.observeAll(groupId, {
          next: (value) => (stores.value = value),
          error: (error) => void fail(error),
        }),
        services.lists.observeActive(groupId, {
          next: (value) => {
            lists.value = value;
            followProgress();
          },
          error: (error) => void fail(error),
        }),
      ];
      if (historyRequested || showHistory.value) followHistory();
      // 途中で止まった削除を続ける（ADR 0011）。オフラインなどで失敗したら、次に開いたときに続ける。
      finishPendingDeletions(services.lists, groupId).catch(() => undefined);
      onCleanup(() => {
        unsubscribes.forEach((unsubscribe) => {
          unsubscribe();
        });
        stopHistory?.();
        stopHistory = undefined;
        stopProgress();
      });
    },
    { immediate: true },
  );

  watch(showHistory, (shown) => {
    if (shown) followHistory();
    followProgress();
  });

  return result;
}
