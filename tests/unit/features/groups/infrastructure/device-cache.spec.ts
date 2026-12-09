// 端末の Firestore の永続キャッシュを、次の起動で消す（FR-007）。
import type { Firestore } from "firebase/firestore";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { firestoreDeviceCache } from "@/features/groups/infrastructure/firestore-device-cache";

const clearIndexedDbPersistence = vi.hoisted(() => vi.fn());
vi.mock("firebase/firestore", () => ({ clearIndexedDbPersistence }));

const db = Object.create(null) as Firestore;

beforeEach(() => {
  localStorage.clear();
  clearIndexedDbPersistence.mockReset();
  clearIndexedDbPersistence.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("端末の Firestore の永続キャッシュ", () => {
  it("頼まれていなければ、消さない", async () => {
    expect(await firestoreDeviceCache(db).clearIfRequested()).toBe(
      "not-requested",
    );
    expect(clearIndexedDbPersistence).not.toHaveBeenCalled();
  });

  it("頼まれていれば消し、グループの内容を残しうる印も外す", async () => {
    const cache = firestoreDeviceCache(db);
    cache.markHoldingGroupData();
    expect(cache.requestClear()).toBe(true);

    expect(await cache.clearIfRequested()).toBe("cleared");
    expect(clearIndexedDbPersistence).toHaveBeenCalledWith(db);
    expect(cache.holdsGroupData()).toBe(false);
    expect(await cache.clearIfRequested()).toBe("not-requested");
  });

  it("消せなければ、頼みと印を残し、次の起動で消し直す", async () => {
    clearIndexedDbPersistence.mockRejectedValueOnce(new Error("failed"));
    const cache = firestoreDeviceCache(db);
    cache.markHoldingGroupData();
    cache.requestClear();

    expect(await cache.clearIfRequested()).toBe("failed");
    expect(cache.holdsGroupData()).toBe(true);
    expect(await firestoreDeviceCache(db).clearIfRequested()).toBe("cleared");
  });

  it("印を外せなければ、消せなかったものとして返し、頼みを残す", async () => {
    const cache = firestoreDeviceCache(db);
    cache.markHoldingGroupData();
    cache.requestClear();
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new Error("storage");
    });

    expect(await cache.clearIfRequested()).toBe("failed");
    vi.restoreAllMocks();
    expect(await cache.clearIfRequested()).toBe("cleared");
  });

  it("送信できなかったチェックの数は、キャッシュを消しても残り、外れた画面を離れるときに消す", async () => {
    const cache = firestoreDeviceCache(db);
    cache.addLostChecks(2);
    cache.addLostChecks(1);
    cache.requestClear();
    // 端末の記録（shopping-list:）を消しても残る。
    for (const key of Object.keys(localStorage))
      if (key.startsWith("shopping-list:")) localStorage.removeItem(key);

    await cache.clearIfRequested();
    expect(cache.lostChecks()).toBe(3);
    cache.forgetLostChecks();
    expect(cache.lostChecks()).toBe(0);
  });
});
