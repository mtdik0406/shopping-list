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

const services = vi.hoisted(() => ({
  lists: { deleteItem: vi.fn(), editItem: vi.fn() },
}));

vi.mock("@/app/providers/services", () => ({ appServices: () => services }));

const a = uid("a");
const list: ActiveList = { name: "L", storeId: storeId("s"), status: "active" };
const item = (
  name: string,
  { lastOpId = "op", createdAt = null as Date | null } = {},
): ListItem => ({
  id: itemId(name),
  name,
  quantity: 1,
  assigneeUid: a,
  purchased: false,
  createdAt,
  lastOpId,
});

/** 結果を後から返す。 */
function pending() {
  let resolve: (value: unknown) => void = () => undefined;
  const promise = new Promise((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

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
  it("確定を待たずに、シートを閉じて行を隠す", () => {
    services.lists.deleteItem.mockReturnValue(pending().promise);
    const { actions, shownNames } = setUp();
    actions.openItem(item("牛乳"));

    void actions.deleteItem(item("牛乳"));
    expect(actions.editOpen.value).toBe(false);
    expect(shownNames()).toEqual(["卵"]);
  });

  it("成功した後も、購読から消えるまで隠し続ける", async () => {
    services.lists.deleteItem.mockResolvedValue(ok(undefined));
    const { actions, items, shownNames } = setUp();

    await actions.deleteItem(item("牛乳"));
    expect(shownNames()).toEqual(["卵"]);
    items.value = [item("卵")];
    await flushPromises();
    items.value = [item("卵"), item("牛乳")];
    expect(shownNames()).toEqual(["卵", "牛乳"]);
  });

  it("同じ名前で追加し直された商品は、購読から消える前でも出す", async () => {
    services.lists.deleteItem.mockResolvedValue(ok(undefined));
    const { actions, items, shownNames } = setUp();

    await actions.deleteItem(item("牛乳"));
    items.value = [
      item("牛乳", { lastOpId: "readded", createdAt: new Date(1) }),
      item("卵"),
    ];
    expect(shownNames()).toEqual(["牛乳", "卵"]);
  });

  it("失敗したら行を戻し、焦点を移さずに画面に理由を出す", async () => {
    services.lists.deleteItem.mockResolvedValue(err({ code: "offline" }));
    const { actions, shownNames } = setUp();

    await actions.deleteItem(item("牛乳"));
    expect(shownNames()).toEqual(["牛乳", "卵"]);
    expect(currentError.value).toMatchObject({
      title: "削除できませんでした",
      layer: 0,
      focus: false,
    });
  });

  it("保存を待つ間は削除しない", () => {
    services.lists.editItem.mockReturnValue(pending().promise);
    const { actions, shownNames } = setUp();
    actions.openItem(item("牛乳"));

    void actions.saveItem({ name: "豆乳" }, item("牛乳"));
    void actions.deleteItem(item("牛乳"));
    expect(services.lists.deleteItem).not.toHaveBeenCalled();
    expect(shownNames()).toEqual(["牛乳", "卵"]);
  });
});
