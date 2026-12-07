import { describe, expect, it } from "vitest";
import {
  pendingCheckCount,
  trackPendingCheck,
} from "@/app/providers/pending-checks";

function deferred() {
  const handlers: { resolve?: () => void; reject?: (e: Error) => void } = {};
  const promise = new Promise<void>((resolve, reject) => {
    handlers.resolve = resolve;
    handlers.reject = reject;
  });
  return { promise, handlers };
}

describe("送信待ちのチェックの数（ui.md S-36 ログアウト）", () => {
  it("確定するまで数え、成功・失敗のどちらでも数から外す", async () => {
    const succeeding = deferred();
    const failing = deferred();
    const ok = trackPendingCheck(succeeding.promise);
    const ng = trackPendingCheck(failing.promise);
    expect(pendingCheckCount.value).toBe(2);
    succeeding.handlers.resolve?.();
    await ok;
    expect(pendingCheckCount.value).toBe(1);
    failing.handlers.reject?.(new Error("permission-denied"));
    await expect(ng).rejects.toThrow();
    expect(pendingCheckCount.value).toBe(0);
  });
});
