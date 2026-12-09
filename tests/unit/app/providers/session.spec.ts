// 所属がなくなったときに、端末に残したグループの内容を消す（FR-007、ui.md S-35、ADR 0021）。
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDeviceCache, resetDeviceCache } from "../../fake-device-cache";
import { useSessionStore } from "@/app/providers/session";
import type { Membership } from "@/features/groups/application/group-repository";
import type { GroupId } from "@/features/groups/domain/group-id";

const GROUP = "g1" as GroupId;

const saved = new Set<string>();
const records: unknown[] = [];
const server = { membership: { type: "none" } as Membership };
const services = {
  cache: fakeDeviceCache(),
  auth: {
    currentState: () =>
      Promise.resolve({
        type: "signed-in",
        user: { uid: "u1", displayName: null, email: null },
      }),
  },
  users: { register: () => Promise.resolve() },
  groups: {
    findMembership: () => Promise.resolve(server.membership),
    confirmMembership: vi.fn(() => Promise.resolve(server.membership)),
    clearMembership: () => Promise.resolve(),
  },
  device: {
    readSavedLists: () => saved,
    readRecords: () => records,
    clear: vi.fn(() => {
      saved.clear();
      records.length = 0;
    }),
  },
};
const restarts = vi.hoisted(() => ({ count: 0 }));

vi.mock("@/app/providers/services", () => ({ appServices: () => services }));
vi.mock("@/app/providers/restart", () => ({
  restartApp: () => {
    restarts.count += 1;
    return Promise.resolve();
  },
}));

function unsentCheck(opId: string, itemId: string) {
  return {
    opId,
    launchId: "t1",
    groupId: GROUP,
    listId: "l1",
    itemId,
    listName: "11月23日（月）",
    itemName: "牛乳",
    purchased: true,
    before: false,
    state: "pending",
    reason: null,
    reverted: false,
    queued: true,
  };
}

function serverSays(membership: Membership) {
  server.membership = membership;
}

/** 起動する。読み込み直した後の起動も、これで表す。 */
async function launch() {
  setActivePinia(createPinia());
  const session = useSessionStore();
  await session.ensureLoaded();
  return session;
}

/** 所属している端末が、オフラインでチェックした2件の商品の記録を持つ。 */
async function memberWithUnsentChecks() {
  serverSays({ type: "member", groupId: GROUP });
  const session = await launch();
  records.push(
    unsentCheck("o1", "i1"),
    unsentCheck("o2", "i1"),
    unsentCheck("o3", "i2"),
  );
  return session;
}

beforeEach(() => {
  saved.clear();
  saved.add("l1");
  records.length = 0;
  resetDeviceCache(services.cache);
  restarts.count = 0;
});

describe("所属がなくなったときの端末のグループの内容", () => {
  it("開いている間に外されたら、記録を消して読み込み直し、次の起動でキャッシュを消してから外れた画面になる", async () => {
    serverSays({ type: "member", groupId: GROUP });
    const session = await launch();
    expect(services.cache.contents).toBe(true);

    serverSays({ type: "lost" });
    await session.refreshMembership();
    expect(saved.size).toBe(0);
    expect(restarts.count).toBe(1);
    // 消す前に S-35 へ移らない。
    expect(session.membership).toEqual({ type: "member", groupId: GROUP });

    const next = await launch();
    expect(next.membership).toEqual({ type: "lost" });
    expect(services.cache.contents).toBe(false);
    expect(next.groupDataLeft).toBe(false);
    expect(restarts.count).toBe(1);
  });

  it("送信できなかったチェックの数を、記録を消す前に数えて次の起動の外れた画面へ持ち越す", async () => {
    const session = await memberWithUnsentChecks();
    serverSays({ type: "lost" });
    await session.refreshMembership();
    expect(records).toHaveLength(0);

    expect((await launch()).lostChecks).toBe(2);
  });

  it("次の起動でキャッシュを消せなければ、読み込み直さず、持ち越した数を保って消せていないことを示す", async () => {
    const session = await memberWithUnsentChecks();
    serverSays({ type: "lost" });
    await session.refreshMembership();
    services.cache.clearFails = true;

    const failed = await launch();
    expect(restarts.count).toBe(1);
    expect(failed.membership).toEqual({ type: "lost" });
    expect(failed.groupDataLeft).toBe(true);
    expect(failed.lostChecks).toBe(2);

    // 次の起動で消し直す。
    services.cache.clearFails = false;
    const retried = await launch();
    expect(services.cache.contents).toBe(false);
    expect(retried.groupDataLeft).toBe(false);
    expect(retried.lostChecks).toBe(2);
  });

  it("ほかのタブが先にキャッシュを消しても、外れた画面に送信できなかったチェックの数を出す", async () => {
    const session = await memberWithUnsentChecks();
    serverSays({ type: "lost" });
    await session.refreshMembership();

    await launch();
    const thisTab = await launch();
    expect(thisTab.membership).toEqual({ type: "lost" });
    expect(thisTab.lostChecks).toBe(2);
    expect(restarts.count).toBe(1);
  });

  it("外れた画面を離れると、送信できなかったチェックの数を消す", async () => {
    const session = await memberWithUnsentChecks();
    serverSays({ type: "lost" });
    await session.refreshMembership();
    const removed = await launch();

    serverSays({ type: "none" });
    await removed.leaveLostGroup();
    expect(removed.lostChecks).toBe(0);
    expect((await launch()).lostChecks).toBe(0);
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

  it("起動したときに所属がなく、端末にグループの内容が残っていれば、読み込み直して消す", async () => {
    services.cache.contents = true;
    serverSays({ type: "none" });
    await launch();
    expect(saved.size).toBe(0);
    expect(restarts.count).toBe(1);

    const next = await launch();
    expect(next.membership).toEqual({ type: "none" });
    expect(services.cache.contents).toBe(false);
    expect(restarts.count).toBe(1);
  });

  it("記録がなくても、所属していたときの印があれば消す", async () => {
    saved.clear();
    serverSays({ type: "member", groupId: GROUP });
    await launch();

    serverSays({ type: "lost" });
    await launch();
    expect(restarts.count).toBe(1);
    await launch();
    expect(services.cache.contents).toBe(false);
  });

  it("自分で抜けたら、読み込み直し、次の起動でキャッシュを消す", async () => {
    serverSays({ type: "member", groupId: GROUP });
    const session = await launch();

    await session.leftGroup();
    expect(restarts.count).toBe(1);
    serverSays({ type: "none" });
    expect((await launch()).membership).toEqual({ type: "none" });
    expect(services.cache.contents).toBe(false);
  });

  it("抜けた後の端末の後始末に失敗しても、所属のない状態へ進み、消せていないことを示す", async () => {
    serverSays({ type: "member", groupId: GROUP });
    const session = await launch();
    services.device.clear.mockImplementationOnce(() => {
      throw new Error("storage");
    });

    await session.leftGroup();
    expect(session.membership).toEqual({ type: "none" });
    expect(session.groupDataLeft).toBe(true);
  });

  it("所属中なら、端末のグループの内容を残す", async () => {
    serverSays({ type: "member", groupId: GROUP });
    await launch();
    expect(saved.size).toBe(1);
    expect(services.cache.contents).toBe(true);
    expect(restarts.count).toBe(0);
  });
});

describe("所属の読み直し", () => {
  it("サーバーで確かめられなければ、端末の古い所属で置き換えない", async () => {
    serverSays({ type: "member", groupId: GROUP });
    const session = await launch();
    session.groupDeletionStarted(GROUP);

    services.groups.confirmMembership.mockRejectedValueOnce(
      new Error("unavailable"),
    );
    await expect(session.refreshMembership()).rejects.toThrow();
    expect(session.membership).toEqual({ type: "deleting", groupId: GROUP });
  });
});
