// S-33 グループ削除：完了を確かめるまで成功を示さない（ui.md S-30〜S-36、ADR 0021）。
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";
import GroupDeletePage from "@/app/pages/GroupDeletePage.vue";
import { useSessionStore } from "@/app/providers/session";
import type { Membership } from "@/features/groups/application/group-repository";
import type { GroupOverview } from "@/features/groups/application/member-directory";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { UserUid } from "@/features/groups/domain/user-uid";
import { currentError } from "@/shared/components/error-notice";
import type { Observer } from "@/shared/utils/observer";
import { getButton } from "../../get-button";
import { getByLabel } from "../../get-by-label";
import { fakeDeviceCache, resetDeviceCache } from "../../fake-device-cache";

const ADMIN = "a" as UserUid;
const GROUP = "g1" as GroupId;

const services = {
  auth: {
    currentState: () =>
      Promise.resolve({
        type: "signed-in",
        user: { uid: ADMIN, displayName: null, email: null },
      }),
  },
  users: { register: () => Promise.resolve() },
  members: { observeGroup: vi.fn() },
  groups: {
    countContents: vi.fn(),
    startDeletion: vi.fn(),
    finishDeletion: vi.fn(),
    confirmMembership: vi.fn(),
    findMembership: vi.fn(),
  },
  device: {
    clear: vi.fn(),
    readRecords: () => [],
    readSavedLists: () => new Set(),
  },
  cache: fakeDeviceCache(),
};
const restartApp = vi.hoisted(() => vi.fn());

vi.mock("@/app/providers/services", () => ({ appServices: () => services }));
vi.mock("@/app/providers/restart", () => ({ restartApp }));

function signIn(membership: Membership) {
  const session = useSessionStore();
  session.auth = {
    type: "signed-in",
    user: { uid: ADMIN, displayName: null, email: null },
  };
  session.membership = membership;
  return session;
}

beforeEach(() => {
  setActivePinia(createPinia());
  vi.clearAllMocks();
  services.members.observeGroup.mockImplementation(
    (_: GroupId, observer: Observer<GroupOverview>) => {
      observer.next({
        roster: { adminUid: ADMIN, memberUids: [ADMIN] },
        activeInvitationId: null,
      });
      return () => undefined;
    },
  );
  services.groups.countContents.mockResolvedValue({
    lists: 1,
    staples: 0,
    stores: 1,
  });
  services.groups.startDeletion.mockResolvedValue(undefined);
  resetDeviceCache(services.cache);
  // 所属している間に、グループの内容がキャッシュに入っている。
  services.cache.markHoldingGroupData();
  restartApp.mockReturnValue(new Promise(() => undefined));
});

/**
 * 端末の内容を消すために読み込み直し、次の起動で、キャッシュを消してから所属のない状態で開く（FR-007）。
 * はじめにへは、起動の振り分けで移る。
 */
async function expectRestartedToForget() {
  await vi.waitFor(() => {
    expect(restartApp).toHaveBeenCalledOnce();
  });
  services.groups.findMembership.mockResolvedValue({ type: "none" });
  setActivePinia(createPinia());
  const next = useSessionStore();
  await next.ensureLoaded();
  expect(next.membership).toEqual({ type: "none" });
  expect(services.cache.contents).toBe(false);
  expect(next.groupDataLeft).toBe(false);
}

afterEach(() => {
  document.body.innerHTML = "";
});

async function openPage() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: "/settings/group/delete", component: GroupDeletePage },
      { path: "/welcome", name: "welcome", component: { template: "<p />" } },
      { path: "/settings", name: "settings", component: { template: "<p />" } },
      {
        path: "/settings/account/delete",
        name: "account-delete",
        component: { template: "<p />" },
      },
    ],
  });
  await router.push("/settings/group/delete");
  await router.isReady();
  const wrapper = mount(GroupDeletePage, {
    attachTo: document.body,
    global: { plugins: [router] },
  });
  await flushPromises();
  return { wrapper, router };
}

describe("S-33 グループ削除の完了", () => {
  it("確認して削除し、消し終えたら、端末の内容を消すために読み込み直す", async () => {
    signIn({ type: "member", groupId: GROUP });
    services.groups.finishDeletion.mockResolvedValue(undefined);
    const { wrapper } = await openPage();

    await getByLabel(wrapper, "元に戻せないことを確認").setValue(true);
    await getButton(wrapper, "グループを削除").trigger("click");
    await flushPromises();

    await expectRestartedToForget();
    expect(services.groups.startDeletion).toHaveBeenCalledWith(GROUP);
    expect(services.groups.finishDeletion).toHaveBeenCalledWith(GROUP, ADMIN);
    wrapper.unmount();
  });

  it("続きを消せず、所属の印が残っていれば、成功を示さずに続きを削除できるようにする", async () => {
    signIn({ type: "deleting", groupId: GROUP });
    services.groups.finishDeletion.mockRejectedValue(new Error("unavailable"));
    services.groups.confirmMembership.mockResolvedValue({
      type: "deleting",
      groupId: GROUP,
    });
    const { wrapper, router } = await openPage();

    expect(wrapper.get("[role=status]").text()).toBe(
      "削除を終えられませんでした",
    );
    expect(router.currentRoute.value.path).toBe("/settings/group/delete");

    services.groups.finishDeletion.mockResolvedValue(undefined);
    await getButton(wrapper, "続きを削除").trigger("click");
    await expectRestartedToForget();
    expect(services.groups.finishDeletion).toHaveBeenCalledTimes(2);
    wrapper.unmount();
  });

  it("始めた後に続きが失敗し、所属を確かめられなければ、続きを削除できるようにする", async () => {
    signIn({ type: "member", groupId: GROUP });
    services.groups.finishDeletion.mockRejectedValue(new Error("unavailable"));
    services.groups.confirmMembership.mockRejectedValue(
      new Error("unavailable"),
    );
    const { wrapper } = await openPage();
    await getByLabel(wrapper, "元に戻せないことを確認").setValue(true);
    await getButton(wrapper, "グループを削除").trigger("click");
    await flushPromises();

    expect(wrapper.get("[role=status]").text()).toBe(
      "削除を終えられませんでした",
    );
    expect(getButton(wrapper, "続きを削除").exists()).toBe(true);
    wrapper.unmount();
  });

  it("続きが失敗しても、別の端末で消し終えていれば、端末の内容を消すために読み込み直す", async () => {
    signIn({ type: "deleting", groupId: GROUP });
    services.groups.finishDeletion.mockRejectedValue(
      new Error("permission-denied"),
    );
    services.groups.confirmMembership.mockResolvedValue({ type: "none" });
    const { wrapper } = await openPage();

    await expectRestartedToForget();
    wrapper.unmount();
  });

  it("一般メンバーが開くと、管理者だけが削除できることを知らせて設定へ戻す", async () => {
    document.documentElement.style.setProperty("--dur-toast", "3200ms");
    signIn({ type: "member", groupId: GROUP });
    services.members.observeGroup.mockImplementation(
      (_: GroupId, observer: Observer<GroupOverview>) => {
        observer.next({
          roster: {
            adminUid: "other" as UserUid,
            memberUids: ["other" as UserUid, ADMIN],
          },
          activeInvitationId: null,
        });
        return () => undefined;
      },
    );
    const { wrapper, router } = await openPage();
    await vi.waitFor(() => {
      expect(router.currentRoute.value.name).toBe("settings");
    });
    await vi.waitFor(() => {
      expect(currentError.value?.title).toBe(
        "管理者だけがグループを削除できます",
      );
    });
    wrapper.unmount();
  });
});
