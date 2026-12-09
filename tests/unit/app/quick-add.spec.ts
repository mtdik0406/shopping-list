// 入力欄からの追加を待つ間に、表示を切り替えた・別のリストに移ったときの扱い（ui.md S-12）。
import { flushPromises } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { computed, effectScope, nextTick, ref } from "vue";
import { itemId, storeId, uid } from "../domain/ids";
import { useQuickAdd } from "@/app/composables/quick-add";
import type { Member } from "@/features/groups/application/member-directory";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { Nickname } from "@/features/groups/domain/nickname";
import type { AddOutcome } from "@/features/shopping-lists/application/shopping-list-repository";
import type { ScreenState } from "@/features/shopping-lists/components/ShoppingScreen.vue";
import type { AssigneeView } from "@/features/shopping-lists/domain/assignee";
import type { ListItem } from "@/features/shopping-lists/domain/item";
import type { ListId } from "@/features/shopping-lists/domain/list";
import { currentToast, dismissToast } from "@/shared/components/toast";
import { err, ok, type Result } from "@/shared/utils/result";

const services = vi.hoisted(() => ({
  lists: { addOrMerge: vi.fn(), undoAddition: vi.fn() },
}));

vi.mock("@/app/providers/services", () => ({ appServices: () => services }));

const a = uid("a");
const b = uid("b");

beforeEach(() => {
  vi.clearAllMocks();
  const toast = currentToast.value;
  if (toast) dismissToast(toast.id);
});

function setUp() {
  let resolve: (value: Result<AddOutcome, never>) => void = () => undefined;
  services.lists.addOrMerge.mockReturnValue(
    new Promise((res) => {
      resolve = res;
    }),
  );
  const listId = ref("l1" as ListId);
  const view = ref<AssigneeView>({ type: "member", uid: a });
  const offline = ref(false);
  let epoch = 0;
  const state = computed((): ScreenState => ({
    type: "ready",
    list: { name: "L", storeId: storeId("s"), status: "active" },
    closedOn: null,
    items: [],
  }));
  const quickAdd = effectScope().run(() =>
    useQuickAdd(
      { groupId: "g1" as GroupId, viewerUid: a, listId },
      {
        state,
        items: ref<readonly ListItem[] | undefined>([]),
        members: ref<readonly Member[] | undefined>([
          { uid: a, nickname: "太郎" as Nickname },
          { uid: b, nickname: "花子" as Nickname },
        ]),
        memberUids: computed(() => [a, b]),
        whileShown: () => {
          const mine = epoch;
          return () => mine === epoch;
        },
      },
      view,
      offline,
    ),
  );
  if (!quickAdd) throw new Error("composable を作れなかった");
  const moveTo = async (id: string) => {
    epoch++;
    listId.value = id as ListId;
    await nextTick();
  };
  const added = () => {
    resolve(ok({ type: "added", itemId: itemId("牛乳"), name: "牛乳" }));
  };
  return { quickAdd, view, offline, moveTo, added };
}

describe("追加を待つ間に別のリストに移ったとき", () => {
  it("移った先のリストに、結果のトースト・光らせる行・入力欄の変化を出さない", async () => {
    const { quickAdd, moveTo, added } = setUp();
    quickAdd.quickText.value = "牛乳";
    const adding = quickAdd.add("牛乳", null);
    await moveTo("l2");
    quickAdd.quickText.value = "卵";
    added();
    await adding;
    await flushPromises();

    expect(currentToast.value).toBeNull();
    expect(quickAdd.flash.value).toBeUndefined();
    expect(quickAdd.quickText.value).toBe("卵");
  });

  it("入力欄・エラー・光らせる行を前のリストから持ち越さない", async () => {
    const { quickAdd, moveTo } = setUp();
    quickAdd.quickText.value = "牛乳";
    quickAdd.addError.value = "合計100：99を超えます";
    quickAdd.flash.value = { itemId: itemId("卵"), seq: 1 };
    await moveTo("l2");

    expect(quickAdd.quickText.value).toBe("");
    expect(quickAdd.addError.value).toBeUndefined();
    expect(quickAdd.flash.value).toBeUndefined();
  });
});

describe("追加を待つ間に担当の表示を切り替えたとき", () => {
  it("結果が届いた時点の表示に行が出なければ光らせない", async () => {
    const { quickAdd, view, added } = setUp();
    const adding = quickAdd.add("牛乳", null);
    view.value = { type: "member", uid: b };
    added();
    await adding;

    expect(quickAdd.flash.value).toBeUndefined();
  });

  it("結果が届いた時点の表示に行が出れば光らせる", async () => {
    const { quickAdd, view, added } = setUp();
    const adding = quickAdd.add("牛乳", null);
    view.value = { type: "all" };
    added();
    await adding;

    expect(quickAdd.flash.value?.itemId).toBe(itemId("牛乳"));
  });
});

describe("追加・取り消しの失敗", () => {
  it("オフラインで追加できなければ、入力欄の上に理由を出し、トーストにしない", async () => {
    const { quickAdd } = setUp();
    services.lists.addOrMerge.mockResolvedValue(err({ code: "offline" }));
    await quickAdd.add("牛乳", null);

    expect(quickAdd.addError.value).toBe("オフラインのため使えません");
    expect(currentToast.value).toBeNull();
  });

  it("オフラインの理由は、つながったら消す", async () => {
    const { quickAdd, offline } = setUp();
    offline.value = true;
    services.lists.addOrMerge.mockResolvedValue(err({ code: "offline" }));
    await quickAdd.add("牛乳", null);
    offline.value = false;
    await nextTick();

    expect(quickAdd.addError.value).toBeUndefined();
  });

  it("取り消せなければ、入力欄の上に理由を出す", async () => {
    const { quickAdd, added } = setUp();
    services.lists.undoAddition.mockResolvedValue(
      err({ code: "changed-by-other" }),
    );
    const adding = quickAdd.add("牛乳", null);
    added();
    await adding;
    currentToast.value?.action?.run();
    await flushPromises();

    expect(quickAdd.addError.value).toBe(
      "相手が変更したため取り消せませんでした",
    );
    expect(currentToast.value?.message).toBe("牛乳 を追加");
  });
});
