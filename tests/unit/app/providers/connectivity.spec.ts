import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const WAIT_MS = 3_000;

async function load() {
  vi.resetModules();
  const module = await import("@/app/providers/connectivity");
  return { ...module, offline: module.useOffline() };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("reportServerReachable", () => {
  it("キャッシュだけの結果が猶予の間続いたときだけ、オフラインにする", async () => {
    const { offline, reportServerReachable } = await load();
    reportServerReachable(false);
    vi.advanceTimersByTime(WAIT_MS - 1);
    expect(offline.value).toBe(false);
    vi.advanceTimersByTime(1);
    expect(offline.value).toBe(true);
  });

  it("続けて届いても、猶予を最初の結果から数える", async () => {
    const { offline, reportServerReachable } = await load();
    reportServerReachable(false);
    vi.advanceTimersByTime(WAIT_MS - 1);
    reportServerReachable(false);
    vi.advanceTimersByTime(1);
    expect(offline.value).toBe(true);
  });

  it("猶予の間にサーバーが応えたら、オフラインにしない", async () => {
    const { offline, reportServerReachable } = await load();
    reportServerReachable(false);
    reportServerReachable(true);
    vi.advanceTimersByTime(WAIT_MS);
    expect(offline.value).toBe(false);
  });

  it("猶予の間にブラウザがオンラインに戻ったら、オフラインにしない", async () => {
    const { offline, reportServerReachable } = await load();
    reportServerReachable(false);
    window.dispatchEvent(new Event("online"));
    vi.advanceTimersByTime(WAIT_MS);
    expect(offline.value).toBe(false);
  });

  it("ブラウザがオフラインと判定したら、すぐにオフラインにする", async () => {
    const { offline } = await load();
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    window.dispatchEvent(new Event("offline"));
    expect(offline.value).toBe(true);
  });
});
