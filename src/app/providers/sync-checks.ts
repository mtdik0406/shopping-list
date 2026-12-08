import { computed, shallowRef, watch } from "vue";
import { useOffline } from "./connectivity";
import { appServices } from "./services";
import type { UserUid } from "@/features/groups/domain/user-uid";
import { reconcileRecord } from "@/features/shopping-lists/application/sync-records";
import type { ToggleOutcome } from "@/features/shopping-lists/application/toggle-purchased";
import type { ListId } from "@/features/shopping-lists/domain/list";
import type { OpId } from "@/features/shopping-lists/domain/op-id";
import {
  addCheck,
  type CheckResult,
  countLostToRemoval,
  countOpen,
  fromPreviousLaunch,
  type Launch,
  listsWithUnsent,
  type NewCheck,
  queueOpen,
  recordsToReconcile,
  settleCheck,
  type SyncRecord,
  toSyncState,
  unsentItemIds,
} from "@/features/shopping-lists/domain/sync-record";

const offline = useOffline();

// 照合が通信の不調で決まらなかった記録を、自動で照合し直す間隔（ui.md 6.1「送信失敗」）。
const RETRY_INTERVAL_MS = 30_000;
// オンラインと判定していても通じないことがある（ADR 0016）。この間に確定しなければ、送れていないものとして示す。
const QUEUE_AFTER_MS = 3_000;

const records = shallowRef<readonly SyncRecord[]>([]);
let viewer: UserUid | undefined;
// 端末に書けなかった後は、端末の記録が古いので、次に書けるまでメモリの記録を正とする。
let stored = true;
// 最後に確かめた、開いているタブ。ほかのタブの送信失敗は、そのタブが照合し直す。
let lastLaunch: Launch | undefined;
// この起動で送り、SDK の結果を待っているチェック。前の起動の記録と分けて照合する（ADR 0016）。
const inFlight = new Set<string>();
// 所属がなく拒否されて記録から消したチェック。S-35 で反映されていないことを伝える（ui.md S-35）。
let denied: SyncRecord[] = [];
let reconciling: Promise<void> | undefined;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let stopListening: (() => void) | undefined;

/** 記録を変えて端末に書く。ほかのタブの変更を上書きしないため、端末に書けている間は読み直してから変える。 */
function change(update: (current: readonly SyncRecord[]) => SyncRecord[]) {
  if (viewer === undefined) return;
  const device = appServices().device;
  const next = update(stored ? device.readRecords(viewer) : records.value);
  stored = device.writeRecords(viewer, next);
  records.value = next;
}

function reload() {
  if (viewer !== undefined && stored)
    records.value = appServices().device.readRecords(viewer);
}

async function currentLaunch(): Promise<Launch> {
  const { launches } = appServices();
  lastLaunch = { id: launches.id, live: await launches.live() };
  return lastLaunch;
}

function settle(opId: OpId, result: CheckResult) {
  if (result.type === "no-access") {
    const record = records.value.find((r) => r.opId === opId && !r.reverted);
    if (record) denied = [...denied, record];
  }
  change((current) => settleCheck(current, opId, result));
}

/**
 * 結果の決まっていない記録を、送信待ちがなくなった後に照合する（ADR 0016）。記録からは送らない。
 * 重なった呼び出しは同じ照合を待つ。
 */
function reconcile(): Promise<void> {
  reconciling ??= (async () => {
    const { lists } = appServices();
    try {
      await lists.waitForPendingWrites();
    } catch {
      // 送信待ちを確かめられなくても、照合はサーバーの今の状態で決める。
    }
    const launch = await currentLaunch();
    for (const record of recordsToReconcile(records.value, launch, inFlight))
      settle(record.opId, await reconcileRecord(lists, record));
  })().finally(() => {
    reconciling = undefined;
    scheduleRetry();
  });
  return reconciling;
}

function scheduleRetry() {
  if (retryTimer !== undefined) clearTimeout(retryTimer);
  retryTimer = undefined;
  const { id } = appServices().launches;
  const launch = lastLaunch ?? { id, live: new Set([id]) };
  if (
    recordsToReconcile(records.value, launch, inFlight).some(
      (r) => r.state === "failed",
    )
  )
    retryTimer = setTimeout(() => void reconcile(), RETRY_INTERVAL_MS);
}

watch(offline, (value) => {
  if (viewer === undefined) return;
  const { id } = appServices().launches;
  if (value) change((current) => queueOpen(current, (r) => r.launchId === id));
  else void reconcile();
});

/** 前の起動の記録を、送れていないものとして示してから照合する。 */
async function takeOverPreviousLaunches() {
  const launch = await currentLaunch();
  change((current) => queueOpen(current, (r) => fromPreviousLaunch(r, launch)));
  await reconcile();
}

/** 利用者の記録を読み、前の起動の記録を照合する。起動時と利用者が変わったときに呼ぶ。 */
export function startSyncChecks(viewerUid: UserUid) {
  if (viewer === viewerUid) return;
  viewer = viewerUid;
  stored = true;
  inFlight.clear();
  stopListening?.();
  stopListening = appServices().device.onChange(reload);
  reload();
  void takeOverPreviousLaunches();
}

/** 購入チェックを記録し、SDK の結果で決める（ADR 0016「同じ起動の間」）。 */
export function trackCheck(
  check: Omit<NewCheck, "launchId" | "queued">,
  outcome: Promise<ToggleOutcome>,
): Promise<CheckResult> {
  const launchId = appServices().launches.id;
  change((current) =>
    addCheck(current, { ...check, launchId, queued: offline.value }),
  );
  inFlight.add(check.opId);
  const timer = setTimeout(() => {
    change((current) => queueOpen(current, (r) => r.opId === check.opId));
  }, QUEUE_AFTER_MS);
  return outcome
    .then(
      (value): CheckResult => value,
      (): CheckResult => ({ type: "failed" }),
    )
    .then((result) => {
      clearTimeout(timer);
      inFlight.delete(check.opId);
      settle(check.opId, result);
      scheduleRetry();
      return result;
    });
}

/** 利用者が確認した記録を消す（ui.md 6.1「確認するまで消さない」）。 */
export function acknowledgeChecks(seen: readonly SyncRecord[]) {
  const opIds = new Set(seen.map((r) => r.opId));
  change((current) => current.filter((r) => !opIds.has(r.opId)));
}

/** 「再試行」。記録から送り直さず、照合をすぐやり直す（architecture.md 第6章）。 */
export function retryChecks() {
  return reconcile();
}

/** ログアウト・所属がなくなったときに、記録を手放す。端末の記録は呼び出し側が消す。 */
export function clearSyncChecks() {
  viewer = undefined;
  stored = true;
  if (retryTimer !== undefined) clearTimeout(retryTimer);
  retryTimer = undefined;
  inFlight.clear();
  denied = [];
  records.value = [];
  stopListening?.();
  stopListening = undefined;
}

export const syncState = computed(() =>
  toSyncState(records.value, offline.value),
);

/**
 * 所属がなくなって反映されないチェックの数（ui.md S-35）。記録を読み始める前なら、端末の記録（stored）で数える。
 */
export function lostCheckCount(stored: readonly SyncRecord[]): number {
  return countLostToRemoval(
    viewer === undefined ? stored : records.value,
    denied,
  );
}

export const openCheckCount = computed(() => countOpen(records.value));

export const unsentLists = computed(() => listsWithUnsent(records.value));

export function unsentItems(listId: ListId) {
  return unsentItemIds(records.value, listId);
}
