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
const services = {
  lists: {
    waitForPendingWrites: vi.fn(() => Promise.resolve()),
    readCheckResult: vi.fn<() => Promise<ServerView>>(),
  },
  device: {
    readRecords: (key: string) => stored.get(key) ?? [],
    writeRecords: (key: string, records: readonly SyncRecord[]) => {
      stored.set(key, records);
    },
    onChange: () => () => undefined,
  },
};
vi.mock("@/app/providers/services", () => ({ appServices: () => services }));

const a = uid("a");

function previous(opId: string): SyncRecord {
  return {
    opId: opId as OpId,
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
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("前の起動の記録の照合（ADR 0016）", () => {
  it("送信待ちがなくなった後に照合し、通じなければ送信失敗にして、再試行で決める", async () => {
    stored.set(a, [previous("a:1"), previous("a:2")]);
    services.lists.readCheckResult
      .mockResolvedValueOnce({
        type: "readable",
        lastOpId: "a:1",
        list: "active",
      })
      .mockRejectedValueOnce(new Error("unavailable"))
      .mockResolvedValueOnce({
        type: "readable",
        lastOpId: null,
        list: "closed",
      });
    const sync = await load();

    sync.startSyncChecks(a);
    // 照合が終わる前は、送れていないものとして示す。
    expect(sync.syncState.value.unsent).toBe(2);
    await vi.waitFor(() => {
      expect(sync.syncState.value.failed).toBe(1);
    });
    expect(services.lists.waitForPendingWrites).toHaveBeenCalled();
    expect(stored.get(a)?.map((r) => r.opId)).toEqual(["a:2"]);

    await sync.retryChecks();
    expect(sync.syncState.value.failed).toBe(0);
    expect(sync.syncState.value.unreflected.map((r) => r.reason)).toEqual([
      "closed",
    ]);

    sync.acknowledgeChecks(sync.syncState.value.unreflected);
    expect(stored.get(a)).toEqual([]);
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
});
