// 所属がなくなったときに、端末に残したグループの内容を消す（FR-007、ui.md S-35、ADR 0021）。
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useSessionStore } from "@/app/providers/session";
import type { Membership } from "@/features/groups/application/group-repository";
import type { GroupId } from "@/features/groups/domain/group-id";

const GROUP = "g1" as GroupId;

const services = vi.hoisted(() => {
  const saved = new Set<string>();
  const calls: string[] = [];
  const cache = {
    holding: false,
    requested: false,
    clearFails: false,
    markHoldingGroupData() {
      cache.holding = true;
    },
    holdsGroupData: () => cache.holding,
    storable: true,
    requestClear() {
      cache.requested = cache.storable;
      return cache.storable;
    },
    clearIfRequested() {
      calls.push("clear-cache");
      if (!cache.requested) return Promise.resolve(true);
      if (cache.clearFails) return Promise.resolve(false);
      cache.requested = false;
      cache.holding = false;
      return Promise.resolve(true);
    },
  };
  return {
    saved,
    calls,
    cache,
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
      findMembership: () => {
        calls.push("find-membership");
        return Promise.resolve(services.membership.current);
      },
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

const restarts = vi.hoisted(() => ({ count: 0 }));

vi.mock("@/app/providers/services", () => ({ appServices: () => services }));
vi.mock("@/app/providers/restart", () => ({
  restartApp: () => {
    restarts.count += 1;
    return Promise.resolve();
  },
}));

function serverSays(membership: Membership) {
  services.membership.current = membership;
}

/** 読み込み直した後の起動。 */
async function launch() {
  setActivePinia(createPinia());
  const session = useSessionStore();
  await session.ensureLoaded();
  return session;
}

beforeEach(() => {
  services.saved.clear();
  services.saved.add("l1");
  services.calls.length = 0;
  Object.assign(services.cache, {
    holding: false,
    requested: false,
    clearFails: false,
    storable: true,
  });
  restarts.count = 0;
});

describe("所属がなくなったときの端末のグループの内容", () => {
  it("開いている間に外されたと分かれば、記録を消し、キャッシュを消すよう頼んで読み込み直す", async () => {
    serverSays({ type: "member", groupId: GROUP });
    const session = await launch();

    serverSays({ type: "lost" });
    await session.refreshMembership();
    expect(services.saved.size).toBe(0);
    expect(services.cache.requested).toBe(true);
    expect(restarts.count).toBe(1);
    // 消す前に S-35 へ移らない。
    expect(session.membership).toEqual({ type: "member", groupId: GROUP });
  });

  it("読み込み直した起動では、キャッシュを消してから所属を読み、S-35 を出す", async () => {
    services.cache.requested = true;
    services.cache.holding = true;
    services.saved.clear();
    serverSays({ type: "lost" });

    const session = await launch();
    expect(services.calls).toEqual(["clear-cache", "find-membership"]);
    expect(services.cache.requested).toBe(false);
    expect(session.membership).toEqual({ type: "lost" });
    expect(session.groupDataLeft).toBe(false);
    expect(restarts.count).toBe(0);
  });

  it("キャッシュを消せなかった起動では、読み込み直さず、消せていないことを示す", async () => {
    services.cache.requested = true;
    services.cache.holding = true;
    services.cache.clearFails = true;
    serverSays({ type: "lost" });

    const session = await launch();
    expect(restarts.count).toBe(0);
    expect(session.membership).toEqual({ type: "lost" });
    expect(session.groupDataLeft).toBe(true);
    // 次の起動で消し直す。
    expect(services.cache.requested).toBe(true);
  });

  it("消す頼みを残せなければ、読み込み直さず、消せていないことを示す", async () => {
    serverSays({ type: "member", groupId: GROUP });
    const session = await launch();
    services.cache.storable = false;

    serverSays({ type: "lost" });
    await session.refreshMembership();
    expect(restarts.count).toBe(0);
    expect(session.membership).toEqual({ type: "lost" });
    expect(session.groupDataLeft).toBe(true);
  });

  it("起動したときに所属がなく、端末にグループの内容が残っていれば消す", async () => {
    serverSays({ type: "none" });
    await launch();
    expect(services.saved.size).toBe(0);
    expect(services.cache.requested).toBe(true);
    expect(restarts.count).toBe(1);
  });

  it("記録がなくても、所属中にキャッシュに残しうる印があれば消す", async () => {
    services.saved.clear();
    serverSays({ type: "member", groupId: GROUP });
    await launch();
    expect(services.cache.holding).toBe(true);

    serverSays({ type: "lost" });
    await launch();
    expect(services.cache.requested).toBe(true);
    expect(restarts.count).toBe(1);
  });

  it("自分で抜けたら、キャッシュを消すよう頼んで読み込み直す", async () => {
    serverSays({ type: "member", groupId: GROUP });
    const session = await launch();

    await session.leftGroup();
    expect(services.cache.requested).toBe(true);
    expect(restarts.count).toBe(1);
  });

  it("所属中なら、端末のグループの内容を残す", async () => {
    serverSays({ type: "member", groupId: GROUP });
    await launch();
    expect(services.saved.size).toBe(1);
    expect(services.cache.requested).toBe(false);
  });
});
