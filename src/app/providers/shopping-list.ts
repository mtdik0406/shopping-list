import { computed, onBeforeUnmount, type Ref, ref, watch } from "vue";
import { reportFirestoreReachable } from "./connectivity";
import { isSavedList, markSavedList } from "./prefetch";
import { useRemovalCheck } from "./removal";
import { appServices } from "./services";
import type { Member } from "@/features/groups/application/member-directory";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { UserUid } from "@/features/groups/domain/user-uid";
import type { OpenedList } from "@/features/shopping-lists/application/shopping-list-repository";
import type { ScreenState } from "@/features/shopping-lists/components/ShoppingScreen.vue";
import type { ListItem } from "@/features/shopping-lists/domain/item";
import {
  acceptsChanges,
  type ListId,
} from "@/features/shopping-lists/domain/list";
import {
  showsItems,
  waitingState,
} from "@/features/shopping-lists/domain/saved-list";
import { partnerOf } from "@/features/shopping-lists/domain/shopping-view";
import type { StapleEntry } from "@/features/staples/application/staple-repository";
import type { StoreOption } from "@/features/stores/domain/store";
import {
  calendarDateOf,
  formatCalendarDate,
} from "@/shared/utils/calendar-date";

export interface ShoppingListTarget {
  readonly groupId: GroupId;
  readonly viewerUid: UserUid;
  readonly listId: Readonly<Ref<ListId>>;
}

/** 買い物画面で開いているリストと、その表示に要るメンバー・購入先・定番を購読する。 */
export function useShoppingList(
  { groupId, viewerUid, listId }: ShoppingListTarget,
  offline: Readonly<Ref<boolean>>,
) {
  const services = appServices();
  const attempt = ref(0);
  const failed = ref(false);
  const opened = ref<OpenedList | undefined>();
  const items = ref<readonly ListItem[] | undefined>();
  // 呼び名が届く前に表示すると、担当がすべて以前のメンバーになるので、届くまで読み込み中にする。
  const members = ref<readonly Member[] | undefined>();
  const stores = ref<readonly StoreOption[]>([]);
  const staples = ref<readonly StapleEntry[]>([]);
  // 待つ間に画面を離れた・別のリストに移ったら、結果を画面に出さない。
  let epoch = 0;
  const restartHandlers: (() => void)[] = [];
  onBeforeUnmount(() => {
    epoch++;
    // 通じているかは、この画面の購読で決めていた。ほかの画面はブラウザの判定と、試みた結果で決める。
    reportFirestoreReachable(true);
  });

  const { fail, checkMembers } = useRemovalCheck(viewerUid, () => {
    failed.value = true;
  });

  watch(
    [listId, attempt],
    ([id], _, onCleanup) => {
      epoch++;
      restartHandlers.forEach((handler) => {
        handler();
      });
      failed.value = false;
      opened.value = undefined;
      items.value = undefined;
      members.value = undefined;
      const unsubscribes = [
        services.lists.observeList(groupId, id, {
          next: (value) => (opened.value = value),
          error: (error) => void fail(error),
        }),
        services.lists.observeCachedItems(groupId, id, {
          next: ({ items: value, answered, fromCache }) => {
            if (answered) {
              reportFirestoreReachable(!fromCache);
              markSavedList(viewerUid, id);
            }
            if (showsItems(answered, isSavedList(viewerUid, id)))
              items.value = value;
          },
          error: (error) => void fail(error),
        }),
        services.members.observeMemberUids(groupId, {
          next: (uids) => void checkMembers(uids),
          error: (error) => void fail(error),
        }),
        services.members.observeMembers(groupId, {
          next: (value) => (members.value = value),
          error: (error) => void fail(error),
        }),
        services.stores.observeAll(groupId, {
          next: (value) => (stores.value = value),
          error: (error) => void fail(error),
        }),
      ];
      onCleanup(() => {
        unsubscribes.forEach((unsubscribe) => {
          unsubscribe();
        });
      });
    },
    { immediate: true },
  );

  // 候補はリストの今の購入先の定番（FR-015）。購入先を変えたら読み直す。
  watch(
    () => (opened.value?.type === "found" ? opened.value.list.storeId : null),
    (storeId, _, onCleanup) => {
      staples.value = [];
      if (storeId === null) return;
      // 候補が読めなくても、入力欄からは追加できるので、画面は止めない。
      const unsubscribe = services.staples.observeByStore(groupId, storeId, {
        next: (value) => (staples.value = value),
        error: () => (staples.value = []),
      });
      onCleanup(unsubscribe);
    },
    { immediate: true },
  );

  // 購入先がなければ null（FR-036 の異常データ）。
  const store = computed(() => {
    if (opened.value?.type !== "found") return null;
    const { storeId } = opened.value.list;
    return stores.value.find((s) => s.id === storeId) ?? null;
  });

  const state = computed((): ScreenState => {
    if (failed.value) return { type: "failed" };
    if (opened.value?.type === "missing") return { type: "missing" };
    if (
      opened.value?.type !== "found" ||
      items.value === undefined ||
      members.value === undefined
    )
      return {
        type: waitingState(offline.value, isSavedList(viewerUid, listId.value)),
      };
    const { list, closedAt } = opened.value;
    return {
      type: "ready",
      list,
      closedOn:
        closedAt === null ? null : formatCalendarDate(calendarDateOf(closedAt)),
      items: items.value,
    };
  });

  // 商品より先に届くので、戻る先は商品を待たずに決める。
  const openedList = computed(() =>
    opened.value?.type === "found" ? opened.value.list : undefined,
  );
  const readyList = computed(() =>
    state.value.type === "ready" ? state.value.list : undefined,
  );
  const activeList = computed(() =>
    readyList.value && acceptsChanges(readyList.value)
      ? readyList.value
      : undefined,
  );

  const memberUids = computed(() => (members.value ?? []).map((m) => m.uid));
  const partnerUid = computed(() => partnerOf(memberUids.value, viewerUid));
  const partnerName = computed(
    () => members.value?.find((m) => m.uid === partnerUid.value)?.nickname,
  );

  return {
    opened,
    items,
    members,
    stores,
    staples,
    store,
    state,
    openedList,
    readyList,
    activeList,
    memberUids,
    partnerUid,
    partnerName,
    reload: () => {
      attempt.value++;
    },
    /** リストを購読し直すたび（別のリスト・再読み込み）に呼ぶ。 */
    onRestart: (handler: () => void) => {
      restartHandlers.push(handler);
    },
    /** 呼んだ時点と同じリストを表示している間だけ true を返す関数。 */
    whileShown: () => {
      const mine = epoch;
      return () => mine === epoch;
    },
  };
}

export type ShoppingList = ReturnType<typeof useShoppingList>;
