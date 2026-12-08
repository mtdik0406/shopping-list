// 別の端末でグループの削除を終えた後に、この端末が開く・読み直すとき（ui.md S-35、ADR 0021）。
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useSessionStore } from "@/app/providers/session";
import type { Membership } from "@/features/groups/application/group-repository";
import type { GroupId } from "@/features/groups/domain/group-id";

const GROUP = "g1" as GroupId;

const services = vi.hoisted(() => {
  const saved = new Set<string>();
  return {
    saved,
    membership: { current: { type: "none" } },
    auth: {
      currentState: () =>
        Promise.resolve({
          type: "signed-in",
          user: { uid: "u1", displayName: null, email: null },
        }),
    },
    users: { register: () => Promise.resolve() },
    groups: {
      findMembership: () => Promise.resolve(services.membership.current),
      confirmMembership: vi.fn(() =>
        Promise.resolve(services.membership.current),
      ),
    },
    device: {
      readSavedLists: () => saved,
      readRecords: () => [],
      clear: () => {
        saved.clear();
      },
    },
  };
});

vi.mock("@/app/providers/services", () => ({ appServices: () => services }));

function serverSays(membership: Membership) {
  services.membership.current = membership;
}

beforeEach(() => {
  setActivePinia(createPinia());
  services.saved.clear();
  services.saved.add("l1");
});

describe("所属がなくなったときの端末のグループの内容", () => {
  it("開いている間に読み直して所属がなくなれば、端末のグループの内容を消す", async () => {
    const session = useSessionStore();
    serverSays({ type: "member", groupId: GROUP });
    await session.ensureLoaded();
    expect(services.saved.size).toBe(1);

    serverSays({ type: "none" });
    await session.refreshMembership();
    expect(session.membership).toEqual({ type: "none" });
    expect(services.saved.size).toBe(0);
  });

  it("起動したときに所属がなく、端末にグループの内容が残っていれば消す", async () => {
    serverSays({ type: "none" });
    const session = useSessionStore();
    await session.ensureLoaded();
    expect(session.membership).toEqual({ type: "none" });
    expect(services.saved.size).toBe(0);
  });

  it("所属中なら、端末のグループの内容を残す", async () => {
    serverSays({ type: "member", groupId: GROUP });
    const session = useSessionStore();
    await session.ensureLoaded();
    expect(services.saved.size).toBe(1);
  });
});

describe("所属の読み直し", () => {
  it("サーバーで確かめられなければ、端末の古い所属で置き換えない", async () => {
    const session = useSessionStore();
    serverSays({ type: "member", groupId: GROUP });
    await session.ensureLoaded();
    session.groupDeletionStarted(GROUP);

    services.groups.confirmMembership.mockRejectedValueOnce(
      new Error("unavailable"),
    );
    await expect(session.refreshMembership()).rejects.toThrow();
    expect(session.membership).toEqual({ type: "deleting", groupId: GROUP });
  });
});
