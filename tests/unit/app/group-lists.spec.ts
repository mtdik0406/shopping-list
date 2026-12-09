import { createPinia, setActivePinia } from "pinia";
import { describe, expect, it, vi } from "vitest";
import { effectScope, ref } from "vue";
import { itemId, storeId, uid } from "../domain/ids";
import { useGroupLists } from "@/app/composables/group-lists";
import { useSessionStore } from "@/app/providers/session";
import type { ListEntry } from "@/features/shopping-lists/application/shopping-list-repository";
import type { ListItem } from "@/features/shopping-lists/domain/item";
import type { ListId } from "@/features/shopping-lists/domain/list";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { UserUid } from "@/features/groups/domain/user-uid";
import type { Observer } from "@/shared/utils/observer";

const services = vi.hoisted(() => ({
  lists: {
    observeAll: vi.fn(),
    observeItems: vi.fn(),
    finishPendingDeletions: vi.fn(() => Promise.resolve()),
  },
  stores: { observeAll: vi.fn(() => () => undefined) },
  members: { observeMemberUids: vi.fn(() => () => undefined) },
}));

vi.mock("@/app/providers/services", () => ({ appServices: () => services }));
vi.mock("vue-router", () => ({ useRouter: () => ({}) }));

const entry: ListEntry = {
  id: "l1" as ListId,
  name: "11月23日（月）",
  storeId: storeId("s1"),
  status: "active",
  closedAt: null,
};

describe("一覧の進捗の購読", () => {
  it("購読がエラーになったら解除し、次に一覧が届いたときに購読し直す", () => {
    setActivePinia(createPinia());
    const session = useSessionStore();
    session.auth = {
      type: "signed-in",
      user: { uid: "a" as UserUid },
    } as typeof session.auth;
    session.membership = { type: "member", groupId: "g1" as GroupId };

    let listsObserver: Observer<readonly ListEntry[]> | undefined;
    services.lists.observeAll.mockImplementation(
      (_: GroupId, observer: Observer<readonly ListEntry[]>) => {
        listsObserver = observer;
        return () => undefined;
      },
    );
    const itemObservers: Observer<readonly ListItem[]>[] = [];
    const unsubscribes: ReturnType<typeof vi.fn>[] = [];
    services.lists.observeItems.mockImplementation(
      (_: GroupId, __: ListId, observer: Observer<readonly ListItem[]>) => {
        itemObservers.push(observer);
        const unsubscribe = vi.fn();
        unsubscribes.push(unsubscribe);
        return unsubscribe;
      },
    );

    const milk: ListItem = {
      id: itemId("i1"),
      name: "牛乳",
      quantity: 1,
      assigneeUid: uid("a"),
      purchased: true,
      createdAt: null,
      lastOpId: "a:op",
    };
    const scope = effectScope();
    const groupLists = scope.run(() => useGroupLists(ref(false)));
    const progress = () => groupLists?.progress.value.get(entry.id);
    listsObserver?.next([entry]);
    itemObservers[0]?.next([milk]);
    expect(progress()).toEqual({ total: 1, purchased: 1, remaining: 0 });

    itemObservers[0]?.error({ code: "other", cause: new Error("x") });
    expect(progress()).toBeUndefined();
    expect(unsubscribes[0]).toHaveBeenCalled();

    listsObserver?.next([entry]);
    itemObservers[1]?.next([milk, { ...milk, purchased: false }]);
    expect(progress()).toEqual({ total: 2, purchased: 1, remaining: 1 });
    scope.stop();
  });
});
