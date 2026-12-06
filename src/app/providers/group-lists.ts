import { onBeforeUnmount, shallowRef } from "vue";
import { appServices } from "./services";
import { useSessionStore } from "./session";
import type { ListEntry } from "@/features/shopping-lists/application/list-repository";
import {
  type ListId,
  type ListProgress,
  listProgress,
} from "@/features/shopping-lists/domain/list";
import type { StoreOption } from "@/features/stores/domain/store";
import { showToast } from "@/shared/components/toast";
import type { Unsubscribe } from "@/shared/utils/observer";

/**
 * グループのリストと購入先を、画面を開いている間だけ購読する。
 * withProgress なら、利用中のリストごとに商品の購入状態も購読する。
 */
export function useGroupLists(options: { withProgress: boolean }) {
  const session = useSessionStore();
  const stores = shallowRef<readonly StoreOption[]>();
  const lists = shallowRef<readonly ListEntry[]>();
  const progress = shallowRef<ReadonlyMap<ListId, ListProgress>>(new Map());

  const unsubscribes: Unsubscribe[] = [];
  const progressSubscriptions = new Map<ListId, Unsubscribe>();
  let failed = false;
  const error = () => {
    if (failed) return;
    failed = true;
    showToast("読み込めませんでした");
  };

  if (session.membership.type === "member") {
    const { groupId } = session.membership;
    const { listRepository, storeCatalog } = appServices();

    const followProgress = (entries: readonly ListEntry[]) => {
      const active = new Set(
        entries.filter((l) => l.status === "active").map((l) => l.id),
      );
      for (const [id, unsubscribe] of progressSubscriptions) {
        if (active.has(id)) continue;
        unsubscribe();
        progressSubscriptions.delete(id);
      }
      for (const id of active) {
        if (progressSubscriptions.has(id)) continue;
        progressSubscriptions.set(
          id,
          listRepository.observePurchases(groupId, id, {
            next: (items) => {
              progress.value = new Map(progress.value).set(
                id,
                listProgress(items),
              );
            },
            error,
          }),
        );
      }
    };

    unsubscribes.push(
      storeCatalog.observeAll(groupId, {
        next: (value) => (stores.value = value),
        error,
      }),
      listRepository.observeAll(groupId, {
        next: (value) => {
          lists.value = value;
          if (options.withProgress) followProgress(value);
        },
        error,
      }),
    );
  }

  onBeforeUnmount(() => {
    for (const unsubscribe of unsubscribes) unsubscribe();
    for (const unsubscribe of progressSubscriptions.values()) unsubscribe();
  });

  return { stores, lists, progress };
}
