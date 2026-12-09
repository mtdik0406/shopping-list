// 購入先の変更・買い物を終えるの失敗を、理由とともに時間で消えない通知で出す（#112）。
import { flushPromises } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { computed, effectScope, ref } from "vue";
import { storeId, uid } from "../domain/ids";
import { OFFLINE_REASON } from "@/app/providers/connectivity";
import { useListActions } from "@/app/composables/list-actions";
import type { ShoppingList } from "@/app/composables/shopping-list";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { OpenedList } from "@/features/shopping-lists/application/shopping-list-repository";
import type { ListItem } from "@/features/shopping-lists/domain/item";
import type { ActiveList, ListId } from "@/features/shopping-lists/domain/list";
import { clearError, currentError } from "@/shared/components/error-notice";
import { currentToast, dismissToast } from "@/shared/components/toast";
import { err, ok } from "@/shared/utils/result";

const services = vi.hoisted(() => ({
  lists: { changeStore: vi.fn(), close: vi.fn() },
}));

vi.mock("@/app/providers/services", () => ({ appServices: () => services }));
vi.mock("vue-router", () => ({ useRouter: () => ({ push: vi.fn() }) }));

beforeEach(() => {
  vi.clearAllMocks();
  const toast = currentToast.value;
  if (toast) dismissToast(toast.id);
  clearError();
});

function setUp(offline = ref(false)) {
  const list: ActiveList = {
    name: "11月23日（月）",
    storeId: storeId("s1"),
    status: "active",
  };
  const opened = ref<OpenedList | undefined>({
    type: "found",
    list,
    closedAt: null,
  });
  const readyList = computed(() =>
    opened.value?.type === "found" ? opened.value.list : undefined,
  );
  const shoppingList = {
    opened,
    items: ref<readonly ListItem[] | undefined>([]),
    openedList: readyList,
    readyList,
    activeList: computed(() =>
      readyList.value?.status === "active" ? readyList.value : undefined,
    ),
    partnerName: computed(() => undefined),
    whileShown: () => () => true,
  } as unknown as ShoppingList;
  const actions = effectScope().run(() =>
    useListActions(
      {
        groupId: "g1" as GroupId,
        viewerUid: uid("a"),
        listId: ref("l1" as ListId),
      },
      shoppingList,
      offline,
    ),
  );
  if (!actions) throw new Error("composable を作れなかった");
  return actions;
}

describe("購入先を変更（ui.md S-15）", () => {
  it.each([
    ["store-not-found", "購入先が見つかりません"],
    ["list-not-active", "このリストは終了しました"],
  ] as const)("%s で拒否されたら、理由を添えて出す", async (code, reason) => {
    services.lists.changeStore.mockResolvedValue(err({ code }));
    const actions = setUp();
    actions.openChangeStore();
    await actions.changeStore(storeId("s2"));

    expect(currentError.value).toMatchObject({
      title: "購入先を変更できませんでした",
      description: reason,
    });
    expect(currentToast.value).toBeNull();
  });

  it("オフラインでは開かず、理由を出す", () => {
    const actions = setUp(ref(true));
    actions.openChangeStore();

    expect(actions.changeStoreOpen.value).toBe(false);
    expect(currentToast.value?.message).toBe(OFFLINE_REASON);
  });

  it("開いた後にオフラインになったら、変更を試みずに理由を出す", async () => {
    const offline = ref(false);
    const actions = setUp(offline);
    actions.openChangeStore();
    expect(actions.changeStoreOpen.value).toBe(true);
    offline.value = true;
    await actions.changeStore(storeId("s2"));

    expect(services.lists.changeStore).not.toHaveBeenCalled();
    expect(currentError.value).toMatchObject({
      title: "購入先を変更できませんでした",
      description: OFFLINE_REASON,
    });
  });
});

describe("買い物を終える（ui.md S-12）", () => {
  it.each([
    ["list-not-active", "このリストは終了しました"],
    ["store-not-found", "購入先が見つかりません"],
    ["offline", OFFLINE_REASON],
  ] as const)("%s で拒否されたら、理由を添えて出す", async (code, reason) => {
    services.lists.close.mockResolvedValue(err({ code }));
    const actions = setUp();
    await actions.finish();
    await flushPromises();

    expect(currentError.value).toMatchObject({
      title: "買い物を終えられませんでした",
      description: reason,
    });
    expect(actions.finished.value).toBeUndefined();
  });

  it("終えられたら、前の失敗を残さない", async () => {
    services.lists.close.mockResolvedValueOnce(err({ code: "offline" }));
    services.lists.close.mockResolvedValueOnce(ok(undefined));
    const actions = setUp();
    await actions.finish();
    await actions.finish();
    await flushPromises();

    expect(currentError.value).toBeNull();
    expect(actions.finished.value).toBeDefined();
  });
});
