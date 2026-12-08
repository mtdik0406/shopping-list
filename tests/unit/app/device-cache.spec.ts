// 端末の Firestore の永続キャッシュを、次の起動で消す（FR-007）。
import type { Firestore } from "firebase/firestore";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { firestoreDeviceCache } from "@/features/groups/infrastructure/firestore-device-cache";

const clearIndexedDbPersistence = vi.hoisted(() => vi.fn());
vi.mock("firebase/firestore", () => ({ clearIndexedDbPersistence }));

const db = Object.create(null) as Firestore;

beforeEach(() => {
  localStorage.clear();
  clearIndexedDbPersistence.mockReset();
});

describe("端末の Firestore の永続キャッシュ", () => {
  it("頼まれていなければ、消さない", async () => {
    const cache = firestoreDeviceCache(db);
    expect(await cache.clearIfRequested()).toEqual({ type: "not-requested" });
    expect(clearIndexedDbPersistence).not.toHaveBeenCalled();
  });

  it("頼まれていれば消し、グループの内容を残しうる印も外し、頼んだときの数を返す", async () => {
    clearIndexedDbPersistence.mockResolvedValue(undefined);
    const cache = firestoreDeviceCache(db);
    cache.markHoldingGroupData();
    expect(cache.requestClear(2)).toBe(true);

    expect(await cache.clearIfRequested()).toEqual({
      type: "cleared",
      lostChecks: 2,
    });
    expect(clearIndexedDbPersistence).toHaveBeenCalledWith(db);
    expect(cache.holdsGroupData()).toBe(false);
    expect(await cache.clearIfRequested()).toEqual({ type: "not-requested" });
    expect(clearIndexedDbPersistence).toHaveBeenCalledOnce();
  });

  it("消せなければ、頼みと印を残し、次の起動で消し直す", async () => {
    clearIndexedDbPersistence.mockRejectedValueOnce(new Error("failed"));
    const cache = firestoreDeviceCache(db);
    cache.markHoldingGroupData();
    cache.requestClear(1);

    expect(await cache.clearIfRequested()).toEqual({
      type: "failed",
      lostChecks: 1,
    });
    expect(cache.holdsGroupData()).toBe(true);

    clearIndexedDbPersistence.mockResolvedValue(undefined);
    expect(await firestoreDeviceCache(db).clearIfRequested()).toEqual({
      type: "cleared",
      lostChecks: 1,
    });
    expect(clearIndexedDbPersistence).toHaveBeenCalledTimes(2);
  });

  it("端末の記録を消しても、頼みは残る", async () => {
    const cache = firestoreDeviceCache(db);
    cache.requestClear(0);
    for (const key of Object.keys(localStorage))
      if (key.startsWith("shopping-list:")) localStorage.removeItem(key);
    clearIndexedDbPersistence.mockResolvedValue(undefined);
    await cache.clearIfRequested();
    expect(clearIndexedDbPersistence).toHaveBeenCalledOnce();
  });
});
