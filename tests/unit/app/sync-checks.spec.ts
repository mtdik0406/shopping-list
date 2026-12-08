import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { itemId, uid } from "../domain/ids";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { ListId } from "@/features/shopping-lists/domain/list";
import type { OpId } from "@/features/shopping-lists/domain/op-id";
import type {
  ServerView,
  SyncRecord,
} from "@/features/shopping-lists/domain/sync-record";

const stored = new Map<string, readonly SyncRecord[]>();
let writable = true;
const services = {
  lists: {
    waitForPendingWrites: vi.fn(() => Promise.resolve()),
    readCheckResult: vi.fn<() => Promise<ServerView>>(),
  },
  device: {
    readRecords: (key: string) => stored.get(key) ?? [],
    writeRecords: (key: string, records: readonly SyncRecord[]) => {
      if (writable) stored.set(key, records);
      return writable;
    },
    onChange: () => () => undefined,
  },
  launches: {
    id: "t1",
    live: vi.fn(() => Promise.resolve<ReadonlySet<string>>(new Set(["t1"]))),
  },
};
vi.mock("@/app/providers/services", () => ({ appServices: () => services }));

const a = uid("a");

function previous(opId: string): SyncRecord {
  return {
    opId: opId as OpId,
    launchId: "t0",
    groupId: "g1" as GroupId,
    listId: "l1" as ListId,
    itemId: itemId(opId),
    listName: "11月23日（月）",
    itemName: "牛乳",
    purchased: true,
    before: false,
    state: "pending",
    reason: null,
    reverted: false,
    queued: false,
  };
}

async function load() {
  vi.resetModules();
  return import("@/app/providers/sync-checks");
}

beforeEach(() => {
  stored.clear();
  writable = true;
  services.lists.readCheckResult.mockReset();
  services.launches.live.mockResolvedValue(new Set(["t1"]));
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

const readable = (lastOpId: string | null, list: "active" | "closed") =>
  ({ type: "readable", lastOpId, list }) as const;

describe("前の起動の記録の照合（ADR 0016）", () => {
  it("照合が終わるまでは、送れていないものとして示す", async () => {
    stored.set(a, [previous("a:1"), previous("a:2")]);
    services.lists.readCheckResult.mockReturnValue(
      new Promise(() => undefined),
    );
    const sync = await load();

    sync.startSyncChecks(a);
    await vi.waitFor(() => {
      expect(sync.syncState.value.unsent).toBe(2);
    });
  });

  it("送信待ちがなくなった後に照合し、反映されていれば記録を消す", async () => {
    stored.set(a, [previous("a:1")]);
    services.lists.readCheckResult.mockResolvedValue(readable("a:1", "active"));
    const sync = await load();

    sync.startSyncChecks(a);
    await vi.waitFor(() => {
      expect(sync.openCheckCount.value).toBe(0);
    });
    const [waited] =
      services.lists.waitForPendingWrites.mock.invocationCallOrder;
    const [read] = services.lists.readCheckResult.mock.invocationCallOrder;
    expect(waited).toBeLessThan(read ?? 0);
  });

  it("照合が通じなければ送信失敗にし、再試行で決める", async () => {
    stored.set(a, [previous("a:1")]);
    services.lists.readCheckResult
      .mockRejectedValueOnce(new Error("unavailable"))
      .mockResolvedValueOnce(readable(null, "closed"));
    const sync = await load();

    sync.startSyncChecks(a);
    await vi.waitFor(() => {
      expect(sync.syncState.value.failed).toBe(1);
    });
    await sync.retryChecks();
    expect(sync.syncState.value.failed).toBe(0);
    expect(sync.syncState.value.unreflected.map((r) => r.reason)).toEqual([
      "closed",
    ]);
  });

  it("確認した未反映の記録を消す", async () => {
    stored.set(a, [
      { ...previous("a:1"), state: "unreflected", reason: "closed" },
    ]);
    const sync = await load();

    sync.startSyncChecks(a);
    sync.acknowledgeChecks(sync.syncState.value.unreflected);
    expect(sync.syncState.value.unreflected).toEqual([]);
  });

  it("開いているほかのタブの記録は、照合せず、送れていないものにもしない", async () => {
    stored.set(a, [{ ...previous("b:1"), launchId: "t2" }]);
    services.launches.live.mockResolvedValue(new Set(["t1", "t2"]));
    const sync = await load();

    sync.startSyncChecks(a);
    await vi.waitFor(() => {
      expect(services.launches.live).toHaveBeenCalled();
    });
    await sync.retryChecks();
    expect(services.lists.readCheckResult).not.toHaveBeenCalled();
    expect(sync.syncState.value.unsent).toBe(0);
    expect(sync.openCheckCount.value).toBe(1);
  });
});

describe("自動の照合し直し（ui.md 6.1「送信失敗」）", () => {
  it("送信失敗は30秒ごとに照合し直す", async () => {
    stored.set(a, [{ ...previous("a:1"), state: "failed" }]);
    services.lists.readCheckResult
      .mockRejectedValueOnce(new Error("unavailable"))
      .mockResolvedValueOnce(readable("a:1", "active"));
    const sync = await load();

    sync.startSyncChecks(a);
    await vi.waitFor(() => {
      expect(services.lists.readCheckResult).toHaveBeenCalledTimes(1);
    });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(sync.syncState.value.failed).toBe(0);
  });

  it("開いているほかのタブの送信失敗は、そのタブに任せる", async () => {
    stored.set(a, [{ ...previous("b:1"), launchId: "t2", state: "failed" }]);
    services.launches.live.mockResolvedValue(new Set(["t1", "t2"]));
    const sync = await load();

    sync.startSyncChecks(a);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(services.lists.readCheckResult).not.toHaveBeenCalled();
    expect(services.launches.live).toHaveBeenCalledTimes(2);
  });
});

describe("利用者ごとの記録", () => {
  it("ほかの利用者の記録は、照合も確認もしない", async () => {
    const b = uid("b");
    stored.set(b, [previous("b:1")]);
    stored.set(a, [{ ...previous("a:1"), state: "unknown" }]);
    const sync = await load();

    sync.startSyncChecks(a);
    sync.acknowledgeChecks(sync.syncState.value.unknown);
    await vi.waitFor(() => {
      expect(stored.get(a)).toEqual([]);
    });
    expect(stored.get(b)).toEqual([previous("b:1")]);
    expect(services.lists.readCheckResult).not.toHaveBeenCalled();
  });
});

describe("この起動のチェック", () => {
  it("確定しないまま時間が過ぎたら未送信として示し、確定したら記録を消す", async () => {
    const sync = await load();
    sync.startSyncChecks(a);
    let confirm: (() => void) | undefined;
    const outcome = new Promise<{ type: "confirmed" }>((resolve) => {
      confirm = () => {
        resolve({ type: "confirmed" });
      };
    });
    const tracked = sync.trackCheck(
      { ...previous("a:3"), opId: "a:3" as OpId },
      outcome,
    );
    expect(sync.openCheckCount.value).toBe(1);
    expect(sync.syncState.value.unsent).toBe(0);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(sync.syncState.value).toMatchObject({ unsent: 1, sending: true });
    expect(sync.unsentLists.value).toEqual(new Set(["l1"]));

    confirm?.();
    await tracked;
    expect(sync.openCheckCount.value).toBe(0);
    expect(stored.get(a)).toEqual([]);
  });

  it("書き込みが失敗したら送信失敗にする", async () => {
    const sync = await load();
    sync.startSyncChecks(a);
    await sync.trackCheck(
      { ...previous("a:4"), opId: "a:4" as OpId },
      Promise.reject(new Error("internal")),
    );
    expect(sync.syncState.value.failed).toBe(1);
  });

  it("失敗の後に押し直して確定したら、前の失敗の記録も消す", async () => {
    const sync = await load();
    sync.startSyncChecks(a);
    await sync.trackCheck(
      previous("a:4"),
      Promise.reject(new Error("internal")),
    );
    await sync.trackCheck(
      { ...previous("a:4"), opId: "a:5" as OpId },
      Promise.resolve({ type: "confirmed" }),
    );
    expect(sync.syncState.value.failed).toBe(0);
    expect(sync.openCheckCount.value).toBe(0);
  });

  it("端末に書けなくても、この起動の間は記録を示す", async () => {
    writable = false;
    const sync = await load();
    sync.startSyncChecks(a);
    await sync.trackCheck(
      previous("a:4"),
      Promise.reject(new Error("internal")),
    );
    void sync.trackCheck(previous("a:6"), new Promise(() => undefined));
    expect(sync.syncState.value.failed).toBe(1);
    expect(sync.openCheckCount.value).toBe(2);
  });
});
