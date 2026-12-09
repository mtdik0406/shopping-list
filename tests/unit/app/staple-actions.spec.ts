// 定番の登録・編集の結果の扱い（RISK-08：拒否を成功として扱わない）と、待つ間に画面を離れたときの扱い。
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { effectScope } from "vue";
import { createMemoryHistory, createRouter } from "vue-router";
import { stapleId, storeId } from "../domain/ids";
import StaplesPage from "@/app/pages/StaplesPage.vue";
import { useSessionStore } from "@/app/providers/session";
import { useStapleActions } from "@/app/composables/staple-actions";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { UserUid } from "@/features/groups/domain/user-uid";
import type {
  StapleEntry,
  StapleRepository,
} from "@/features/staples/application/staple-repository";
import type { StapleId } from "@/features/staples/domain/staple";
import type { StoreName, StoreOption } from "@/features/stores/domain/store";
import { clearError, currentError } from "@/shared/components/error-notice";
import { currentToast, dismissToast } from "@/shared/components/toast";
import type { ProductName } from "@/shared/domain/product-name";
import type { Observer } from "@/shared/utils/observer";
import { err, ok, type Result } from "@/shared/utils/result";

const services = vi.hoisted(() => ({
  members: { observeMemberUids: vi.fn() },
  stores: { observeAll: vi.fn() },
  staples: {
    observeAll: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
}));

vi.mock("@/app/providers/services", () => ({ appServices: () => services }));

const VIEWER = "a" as UserUid;
const stores: StoreOption[] = [
  { id: storeId("s1"), name: "スーパー" as StoreName, iconKey: null },
  { id: storeId("s2"), name: "ドラッグストア" as StoreName, iconKey: null },
];

beforeEach(() => {
  setActivePinia(createPinia());
  const session = useSessionStore();
  session.auth = {
    type: "signed-in",
    user: { uid: VIEWER },
  } as typeof session.auth;
  session.membership = { type: "member", groupId: "g1" as GroupId };
  vi.clearAllMocks();
  const toast = currentToast.value;
  if (toast) dismissToast(toast.id);
  clearError();
});

afterEach(() => {
  document.body.innerHTML = "";
});

/** 定番の一覧は空のまま（相手の登録がまだ届いていない）にして、画面の手前の確認を通す。 */
async function openStaplesPage() {
  services.members.observeMemberUids.mockImplementation(
    (_: GroupId, observer: Observer<readonly UserUid[]>) => {
      observer.next([VIEWER]);
      return () => undefined;
    },
  );
  services.stores.observeAll.mockImplementation(
    (_: GroupId, observer: Observer<readonly StoreOption[]>) => {
      observer.next(stores);
      return () => undefined;
    },
  );
  services.staples.observeAll.mockImplementation(
    (_: GroupId, observer: Observer<readonly StapleEntry[]>) => {
      observer.next([]);
      return () => undefined;
    },
  );
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: "/staples", component: StaplesPage },
      { path: "/lists", component: { template: "<p />" } },
    ],
  });
  await router.push("/staples");
  await router.isReady();
  const wrapper = mount(StaplesPage, {
    attachTo: document.body,
    global: { plugins: [router], stubs: { teleport: true } },
  });
  return { router, wrapper };
}

async function addStaple(
  wrapper: Awaited<ReturnType<typeof openStaplesPage>>["wrapper"],
  name: string,
  store?: string,
) {
  await wrapper.get("button.add").trigger("click");
  await wrapper.get("form input").setValue(name);
  if (store !== undefined)
    await wrapper
      .findAll('form [aria-label="お店"] button')
      .find((b) => b.text() === store)
      ?.trigger("click");
  await wrapper.get("form").trigger("submit");
}

describe("S-21 サーバーが重複で拒否したとき（RISK-08）", () => {
  it("シートの中に失敗と理由を出し、シートを閉じず、成功と表示しない", async () => {
    services.staples.create.mockResolvedValue(
      err({ code: "staple-duplicate", name: "ﾐﾙｸ" as ProductName }),
    );
    const { wrapper } = await openStaplesPage();
    await addStaple(wrapper, "ミルク");
    await flushPromises();

    expect(services.staples.create).toHaveBeenCalledTimes(1);
    const sheet = wrapper.get("dialog[open]");
    expect(sheet.text()).toContain("保存できませんでした");
    expect(sheet.text()).toContain("『ﾐﾙｸ』と重複しています");
    const focused = document.activeElement;
    expect(focused && sheet.element.contains(focused)).toBe(true);
    expect(focused?.textContent).toContain("『ﾐﾙｸ』と重複しています");
    expect(currentToast.value).toBeNull();
    expect(wrapper.find("form").exists()).toBe(true);
    wrapper.unmount();
  });
});

describe("保存を待つ間に画面を離れたとき", () => {
  it("移った先の画面の URL を変えない（?store= を付けない）", async () => {
    let resolve: (value: Result<StapleId, never>) => void = () => undefined;
    services.staples.create.mockReturnValue(
      new Promise((r) => {
        resolve = r;
      }),
    );
    const { router, wrapper } = await openStaplesPage();
    await addStaple(wrapper, "目薬", "ドラッグストア");
    await router.push("/lists");
    const replace = vi.spyOn(router, "replace");
    wrapper.unmount();
    resolve(ok(stapleId("new")));
    await flushPromises();

    expect(replace).not.toHaveBeenCalled();
  });

  it("離れなければ、保存したお店を表示する", async () => {
    services.staples.create.mockResolvedValue(ok(stapleId("new")));
    const { router, wrapper } = await openStaplesPage();
    await addStaple(wrapper, "目薬", "ドラッグストア");
    await flushPromises();

    expect(router.currentRoute.value.query.store).toBe("s2");
    expect(wrapper.find("dialog[open]").exists()).toBe(false);
    wrapper.unmount();
  });
});

describe("リストの商品からの登録で購入先がないとき（FR-036）", () => {
  function register(onStoreMissing: () => boolean) {
    services.staples.create.mockResolvedValue(
      err({ code: "store-not-found" }) satisfies Awaited<
        ReturnType<StapleRepository["create"]>
      >,
    );
    const scope = effectScope();
    const actions = scope.run(() => useStapleActions(() => []));
    return actions?.registerItem(storeId("gone"), "牛乳", onStoreMissing);
  }

  it("登録先を選ばせるときは、知らせない", async () => {
    const onStoreMissing = vi.fn(() => true);
    expect(await register(onStoreMissing)).toBeUndefined();
    expect(onStoreMissing).toHaveBeenCalledTimes(1);
    expect(currentToast.value).toBeNull();
    expect(currentError.value).toBeNull();
  });

  it("選ばせたお店もないときは、理由を出す", async () => {
    expect(await register(() => false)).toBeUndefined();
    expect(currentError.value).toMatchObject({
      title: "定番に登録できませんでした",
      description: "購入先が見つかりません",
    });
  });
});
