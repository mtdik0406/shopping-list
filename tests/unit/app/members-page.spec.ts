// S-31 で招待を作成したときに開くメール（FR-004）。
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";
import MembersPage from "@/app/pages/MembersPage.vue";
import { useSessionStore } from "@/app/providers/session";
import type {
  GroupOverview,
  Member,
} from "@/features/groups/application/member-directory";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { Nickname } from "@/features/groups/domain/nickname";
import type { UserUid } from "@/features/groups/domain/user-uid";
import type {
  Invitation,
  InvitationId,
} from "@/features/invitations/domain/invitation";
import type { Observer } from "@/shared/utils/observer";
import { ok } from "@/shared/utils/result";

const services = vi.hoisted(() => ({
  members: {
    observeMemberUids: vi.fn(),
    observeGroup: vi.fn(),
    observeMembers: vi.fn(),
  },
  invitations: {
    observe: vi.fn(),
    create: vi.fn(),
    eraseExpiredInvitee: vi.fn(),
  },
}));

vi.mock("@/app/providers/services", () => ({ appServices: () => services }));

const ADMIN = "a" as UserUid;
const opened: string[] = [];

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    if (!this.open) return;
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
});

beforeEach(() => {
  setActivePinia(createPinia());
  const session = useSessionStore();
  session.auth = {
    type: "signed-in",
    user: { uid: ADMIN, email: "admin@example.com" },
  } as typeof session.auth;
  session.membership = { type: "member", groupId: "g1" as GroupId };
  vi.clearAllMocks();
  opened.length = 0;
  vi.stubGlobal("location", {
    origin: "https://app.example",
    set href(url: string) {
      opened.push(url);
    },
  });
  services.members.observeMemberUids.mockImplementation(
    (_: GroupId, observer: Observer<readonly UserUid[]>) => {
      observer.next([ADMIN]);
      return () => undefined;
    },
  );
  services.members.observeGroup.mockImplementation(
    (_: GroupId, observer: Observer<GroupOverview>) => {
      observer.next({
        roster: { adminUid: ADMIN, memberUids: [ADMIN] },
        activeInvitationId: null,
      });
      return () => undefined;
    },
  );
  services.members.observeMembers.mockImplementation(
    (_: GroupId, observer: Observer<readonly Member[]>) => {
      observer.next([{ uid: ADMIN, nickname: "管理者" as Nickname }]);
      return () => undefined;
    },
  );
  services.invitations.observe.mockImplementation(
    (_: GroupId, __: InvitationId, observer: Observer<Invitation | null>) => {
      observer.next(null);
      return () => undefined;
    },
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

async function openMembersPage() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: "/settings/members", component: MembersPage },
      {
        path: "/join/:groupId/:invitationId",
        name: "join",
        component: { template: "<p />" },
      },
      { path: "/lists", name: "lists", component: { template: "<p />" } },
    ],
  });
  await router.push("/settings/members");
  await router.isReady();
  return mount(MembersPage, {
    attachTo: document.body,
    global: { plugins: [router], stubs: { teleport: true } },
  });
}

describe("S-31 招待の作成", () => {
  it("メールに書く期限は、端末の時刻ではなく、サーバーが記録した作成時刻から24時間後", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 10, 27, 9, 0) });
    services.invitations.create.mockResolvedValue(
      ok({
        id: "i1" as InvitationId,
        createdAt: new Date(2026, 10, 24, 14, 30),
      }),
    );
    const wrapper = await openMembersPage();
    await flushPromises();

    await wrapper.get("form input").setValue("b@example.com");
    await wrapper.get("form").trigger("submit");
    await wrapper
      .findAll("dialog[open] button")
      .find((b) => b.text() === "招待する")
      ?.trigger("click");
    await flushPromises();

    expect(opened).toHaveLength(1);
    const mail = new URL(opened[0] ?? "");
    expect(mail.protocol).toBe("mailto:");
    expect(decodeURIComponent(mail.pathname)).toBe("b@example.com");
    const body = new URLSearchParams(mail.search).get("body") ?? "";
    expect(body).toContain("11月25日（水）14:30まで");
    expect(body).toContain("https://app.example/join/g1/i1");
    wrapper.unmount();
  });
});
