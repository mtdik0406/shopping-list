// 商品の削除は、確定を待たずに行を隠し、失敗したら戻す（#242）。
import { flushPromises } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { computed, effectScope, ref } from "vue";
import { itemId, storeId, uid } from "../../ids";
import { useItemActions } from "@/app/composables/item-actions";
import type { ShoppingList } from "@/app/composables/shopping-list";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { ScreenState } from "@/features/shopping-lists/components/ShoppingScreen.vue";
import type { ListItem } from "@/features/shopping-lists/domain/item";
import type { ActiveList, ListId } from "@/features/shopping-lists/domain/list";
import { currentError, clearError } from "@/shared/components/error-notice";
import { currentToast, dismissToast } from "@/shared/components/toast";
import { err, ok } from "@/shared/utils/result";

const services = vi.hoisted(() => ({ lists: { deleteItem: vi.fn() } }));

vi.mock("@/app/providers/services", () => ({ appServices: () => services }));

const a = uid("a");
const list: ActiveList = { name: "L", storeId: storeId("s"), status: "active" };
const item = (name: string): ListItem => ({
  id: itemId(name),
  name,
  quantity: 1,
  assigneeUid: a,
  purchased: false,
  createdAt: null,
  lastOpId: "op",
});

beforeEach(() => {
  setActivePinia(createPinia());
  vi.clearAllMocks();
  clearError();
  const toast = currentToast.value;
  if (toast) dismissToast(toast.id);
});

function setUp() {
  const items = ref<readonly ListItem[]>([item("牛乳"), item("卵")]);
  const state = computed((): ScreenState => ({
    type: "ready",
    list,
    closedOn: null,
    items: items.value,
  }));
  const shoppingList = {
    state,
    staples: ref([]),
    readyList: computed(() => list),
    activeList: computed(() => list),
    memberUids: computed(() => [a]),
    whileShown: () => () => true,
  } as unknown as ShoppingList;
  const actions = effectScope().run(() =>
    useItemActions(
      { groupId: "g1" as GroupId, viewerUid: a, listId: ref("l1" as ListId) },
      shoppingList,
      ref(false),
    ),
  );
  if (!actions) throw new Error("composable を作れなかった");
  const shownNames = () => {
    const shown = actions.shownState.value;
    return shown.type === "ready" ? shown.items.map((i) => i.name) : [];
  };
  return { actions, items, shownNames };
}

describe("deleteItem", () => {
  it("確定を待たずにシートを閉じて行を隠し、成功した後は購読から消えるまで隠し続ける", async () => {
    let resolve: (value: unknown) => void = () => undefined;
    services.lists.deleteItem.mockReturnValue(
      new Promise((res) => {
        resolve = res;
      }),
    );
    const { actions, items, shownNames } = setUp();
    actions.openItem(item("牛乳"));

    void actions.deleteItem(item("牛乳"));
    expect(actions.editOpen.value).toBe(false);
    expect(shownNames()).toEqual(["卵"]);

    resolve(ok(undefined));
    await flushPromises();
    expect(currentToast.value?.message).toBe("削除しました");
    expect(shownNames()).toEqual(["卵"]);

    // 購読から消えた後に同じ名前で追加し直されたら、出す。
    items.value = [item("卵")];
    await flushPromises();
    items.value = [item("卵"), item("牛乳")];
    expect(shownNames()).toEqual(["卵", "牛乳"]);
  });

  it("失敗したら行を戻し、理由を出す", async () => {
    services.lists.deleteItem.mockResolvedValue(err({ code: "offline" }));
    const { actions, shownNames } = setUp();

    await actions.deleteItem(item("牛乳"));
    expect(shownNames()).toEqual(["牛乳", "卵"]);
    expect(currentError.value?.title).toBe("削除できませんでした");
  });
});
