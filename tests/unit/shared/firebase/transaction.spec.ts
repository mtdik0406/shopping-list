import { FirebaseError } from "firebase/app";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isPermissionDenied } from "@/shared/firebase/error-code";
import { online, retryOnPermissionDenied } from "@/shared/firebase/transaction";

const denied = new FirebaseError("permission-denied", "拒否");
const unavailable = new FirebaseError("unavailable", "接続できない");

describe("isPermissionDenied", () => {
  it("code が permission-denied の失敗だけを拒否とみなす", () => {
    expect(isPermissionDenied(denied)).toBe(true);
    expect(isPermissionDenied(unavailable)).toBe(false);
    expect(isPermissionDenied({ code: "permission-denied" })).toBe(true);
    expect(isPermissionDenied(new Error("permission-denied"))).toBe(false);
    expect(isPermissionDenied(undefined)).toBe(false);
  });
});

describe("retryOnPermissionDenied", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("拒否されたら試し直し、成り立った結果を返す", async () => {
    const run = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(denied)
      .mockResolvedValueOnce("done");
    const result = retryOnPermissionDenied(run);
    await vi.runAllTimersAsync();
    await expect(result).resolves.toBe("done");
  });

  it("5回拒否されたら、その拒否を投げる", async () => {
    const run = vi.fn<() => Promise<string>>().mockRejectedValue(denied);
    const result = retryOnPermissionDenied(run);
    const settled = expect(result).rejects.toBe(denied);
    await vi.runAllTimersAsync();
    await settled;
    expect(run).toHaveBeenCalledTimes(5);
  });

  it("拒否でない失敗は、試し直さずに投げる", async () => {
    const run = vi.fn<() => Promise<string>>().mockRejectedValue(unavailable);
    await expect(retryOnPermissionDenied(run)).rejects.toBe(unavailable);
    expect(run).toHaveBeenCalledTimes(1);
  });
});

describe("online", () => {
  it("unavailable の失敗を offline として返す", async () => {
    await expect(
      online(vi.fn().mockRejectedValue(unavailable)),
    ).resolves.toEqual({
      ok: false,
      error: { code: "offline" },
    });
  });

  it("ほかの失敗は投げる", async () => {
    await expect(online(vi.fn().mockRejectedValue(denied))).rejects.toBe(
      denied,
    );
  });

  it("成り立てばその結果を返す", async () => {
    await expect(online(() => Promise.resolve("done"))).resolves.toBe("done");
  });
});
