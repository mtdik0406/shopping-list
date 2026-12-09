import preview from "../../../../.storybook/preview";
import SyncStatus from "./SyncStatus.vue";
import type { SyncRecord, SyncState } from "../domain/sync-record";

const idle: SyncState = {
  offline: false,
  unsent: 0,
  sending: false,
  failed: 0,
  unreflected: [],
  unknown: [],
};

function record(
  itemName: string,
  state: SyncRecord["state"],
  reason: SyncRecord["reason"],
): SyncRecord {
  return {
    opId: `op-${itemName}` as SyncRecord["opId"],
    launchId: "launch",
    groupId: "group" as SyncRecord["groupId"],
    listId: "list" as SyncRecord["listId"],
    itemId: itemName as SyncRecord["itemId"],
    listName: "12月10日（木）",
    itemName,
    state,
    reason,
    purchased: true,
    before: false,
    reverted: false,
    queued: false,
  };
}

const meta = preview.meta({
  title: "買い物リスト/SyncStatus",
  component: SyncStatus,
  decorators: [
    () => ({
      template: '<div style="padding: var(--space-4)"><story /></div>',
    }),
  ],
  args: { state: idle },
});

export const Offline = meta.story({
  args: { state: { ...idle, offline: true } },
});

export const OfflineWithUnsent = meta.story({
  args: { state: { ...idle, offline: true, unsent: 3 } },
});

export const Sending = meta.story({
  args: { state: { ...idle, sending: true } },
});

export const Failed = meta.story({ args: { state: { ...idle, failed: 2 } } });

export const Unreflected = meta.story({
  args: {
    state: { ...idle, unreflected: [record("牛乳", "unreflected", "closed")] },
  },
});

export const Unknown = meta.story({
  args: { state: { ...idle, unknown: [record("納豆", "unknown", null)] } },
});
