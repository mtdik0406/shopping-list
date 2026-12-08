import { appServices } from "./services";
import { startSyncChecks } from "./sync-checks";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { UserUid } from "@/features/groups/domain/user-uid";
import {
  isActiveList,
  type ListId,
} from "@/features/shopping-lists/domain/list";
import type { Unsubscribe } from "@/shared/utils/observer";

let following: string | undefined;
let stop: (() => void) | undefined;

const ignore = { next: () => undefined, error: () => undefined };

/** サーバーが一度応えた商品は、端末のキャッシュに全部あるので、オフラインでも開ける。 */
export function markSavedList(viewerUid: UserUid, listId: ListId) {
  appServices().device.addSavedList(viewerUid, listId);
}

export function isSavedList(viewerUid: UserUid, listId: ListId): boolean {
  return appServices().device.readSavedLists(viewerUid).has(listId);
}

/**
 * 所属している間、利用中のリストの商品と、買い物画面が使う呼び名・購入先を購読し、端末のキャッシュに保つ
 * （requirements.md 第2章「事前保存済みリスト」の先読み）。購読の失敗は、開いている画面が扱う。
 */
export function followGroup(
  viewerUid: UserUid | undefined,
  groupId: GroupId | undefined,
) {
  if (viewerUid !== undefined) startSyncChecks(viewerUid);
  const key =
    viewerUid !== undefined && groupId !== undefined
      ? `${viewerUid}/${groupId}`
      : undefined;
  if (key === following) return;
  following = key;
  stop?.();
  stop = undefined;
  if (viewerUid === undefined || groupId === undefined) return;

  const { lists, members, stores } = appServices();
  const items = new Map<ListId, Unsubscribe>();
  const unsubscribes = [
    members.observeMembers(groupId, ignore),
    stores.observeAll(groupId, ignore),
    lists.observeAll(groupId, {
      next: (entries) => {
        const active = new Set(
          entries.filter((l) => isActiveList(l)).map((l) => l.id),
        );
        for (const [id, unsubscribe] of items) {
          if (active.has(id)) continue;
          unsubscribe();
          items.delete(id);
        }
        for (const id of active) {
          if (items.has(id)) continue;
          items.set(
            id,
            // サーバーが応えるまで知らせない購読なので、知らせが届けば保存済み。
            lists.observeItems(groupId, id, {
              next: () => {
                markSavedList(viewerUid, id);
              },
              error: () => undefined,
            }),
          );
        }
      },
      error: () => undefined,
    }),
  ];
  stop = () => {
    unsubscribes.forEach((unsubscribe) => {
      unsubscribe();
    });
    items.forEach((unsubscribe) => {
      unsubscribe();
    });
  };
}

/** ログアウトの前に購読をやめる。 */
export function stopFollowing() {
  following = undefined;
  stop?.();
  stop = undefined;
}
