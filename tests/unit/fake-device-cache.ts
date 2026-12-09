// 端末の Firestore の永続キャッシュの代わり。読み込み直しをまたいで状態を持つ。
import type { DeviceCache } from "@/features/groups/application/membership";
import type { LaunchClearing } from "@/features/groups/domain/device-group-data";

export interface FakeDeviceCache extends DeviceCache {
  /** グループの内容がキャッシュに残っている。 */
  contents: boolean;
  holding: boolean;
  requested: boolean;
  lost: number;
  clearFails: boolean;
  storable: boolean;
}

export function fakeDeviceCache(): FakeDeviceCache {
  const cache: FakeDeviceCache = {
    contents: false,
    holding: false,
    requested: false,
    lost: 0,
    clearFails: false,
    storable: true,
    markHoldingGroupData() {
      cache.holding = true;
      cache.contents = true;
    },
    holdsGroupData: () => cache.holding,
    requestClear() {
      if (cache.storable) cache.requested = true;
      return cache.storable;
    },
    clearIfRequested(): Promise<LaunchClearing> {
      if (!cache.requested) return Promise.resolve("not-requested");
      if (cache.clearFails) return Promise.resolve("failed");
      Object.assign(cache, {
        contents: false,
        holding: false,
        requested: false,
      });
      return Promise.resolve("cleared");
    },
    addLostChecks(count) {
      cache.lost += count;
    },
    lostChecks: () => cache.lost,
    forgetLostChecks() {
      cache.lost = 0;
    },
  };
  return cache;
}

/** 試験の間に変えた状態を、初めの状態に戻す。 */
export function resetDeviceCache(cache: FakeDeviceCache) {
  Object.assign(cache, {
    contents: false,
    holding: false,
    requested: false,
    lost: 0,
    clearFails: false,
    storable: true,
  });
}
