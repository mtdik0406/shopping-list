import { type Ref, ref, watch } from "vue";
import { isSavedList } from "./prefetch";
import type { UserUid } from "@/features/groups/domain/user-uid";
import type { ScreenState } from "@/features/shopping-lists/components/ShoppingScreen.vue";
import type { ListItem } from "@/features/shopping-lists/domain/item";
import type { ListId } from "@/features/shopping-lists/domain/list";

// 画面反映の時間の計測。開発用のビルドだけに含める（validation.md PoC-03、vite.config.ts）。

/** list：保存済みリストの表示。check：購入チェック。 */
export type TimingKind = "list" | "check";

/** 回線は端末から判定できないので、測る人が選ぶ。 */
export type NetworkCondition = "normal" | "slow";

export interface TimingSample {
  readonly kind: TimingKind;
  readonly itemCount: number;
  readonly network: NetworkCondition;
  /** 起動してから、そのリストを初めて開いた・チェックしたときの計測。 */
  readonly first: boolean;
  readonly ms: number;
}

// 端末を再起動して測る初回の値も残すため、localStorage に置く。商品名・リスト名は残さない。
const STORAGE_KEY = "dev-render-timing";
// 反映されないまま待つ上限。超えたら記録しない。
const GIVE_UP_MS = 30_000;
// event.timeStamp がこれより古ければ、原点が performance.now() と違うとみなす。押してから処理が始まるまでの遅れより十分長くする。
const MAX_EVENT_AGE_MS = 10_000;

interface Stored {
  network: NetworkCondition;
  samples: TimingSample[];
}

let stored: Ref<Stored> | undefined;
let seen: Set<string> | undefined;
let pointer: { time: number; target: Node } | undefined;
let clickStart: number | undefined;
let pendingOpen: { listId: ListId; start: number } | undefined;

function isSample(value: unknown): value is TimingSample {
  if (typeof value !== "object" || value === null) return false;
  const s = value as Record<string, unknown>;
  return (
    (s.kind === "list" || s.kind === "check") &&
    typeof s.itemCount === "number" &&
    (s.network === "normal" || s.network === "slow") &&
    typeof s.first === "boolean" &&
    typeof s.ms === "number"
  );
}

// 読めない記録は捨て、次に記録したときに上書きする。開発用の計測の値で、読めない値は集計に使えず、測り直すしかないため。
function load(): Stored {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    const { network, samples } = (raw ?? {}) as Record<string, unknown>;
    return {
      network: network === "slow" ? "slow" : "normal",
      samples: Array.isArray(samples) ? samples.filter(isSample) : [],
    };
  } catch {
    return { network: "normal", samples: [] };
  }
}

function state(): Ref<Stored> {
  stored ??= ref(load());
  return stored;
}

function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state().value));
  } catch {
    // 残せなくても、画面の値は読める。
  }
}

/** 起動してから、そのリストでその種類の計測を始めるのが初めてか。記録するかに関わらず、見たものとして扱う。 */
function firstSight(kind: TimingKind, listId: ListId): boolean {
  seen ??= new Set();
  const key = `${kind}/${listId}`;
  const first = !seen.has(key);
  seen.add(key);
  return first;
}

// event.timeStamp と performance.now() は同じ時刻の原点のはずだが、実機では確かめていない。
// 外れた値なら、受け取った時点で代える（押してから処理が始まるまでの遅れは数えない）。
function eventTime(event: Event): number {
  const now = performance.now();
  return event.timeStamp > 0 &&
    event.timeStamp <= now &&
    now - event.timeStamp < MAX_EVENT_AGE_MS
    ? event.timeStamp
    : now;
}

/**
 * 操作開始は、click の対象が pointerdown の対象を含むなら pointerdown の時刻とする。利用者が触れた時点から数えるので、
 * 押している間の時間も含む（目標に対して厳しい側）。pointerdown のないクリック（キーボード）は click の時刻とする。
 */
export function installRenderTiming() {
  document.addEventListener(
    "pointerdown",
    (event) => {
      pointer =
        event.target instanceof Node
          ? { time: eventTime(event), target: event.target }
          : undefined;
    },
    { capture: true, passive: true },
  );
  document.addEventListener(
    "pointercancel",
    () => {
      pointer = undefined;
    },
    { capture: true, passive: true },
  );
  document.addEventListener(
    "click",
    (event) => {
      clickStart =
        pointer &&
        event.target instanceof Node &&
        event.target.contains(pointer.target)
          ? pointer.time
          : eventTime(event);
      pointer = undefined;
      // click の処理の中で同期に読む値なので、処理が終わったら捨てる。
      setTimeout(() => {
        clickStart = undefined;
      }, 0);
    },
    { capture: true },
  );
}

/**
 * 画面更新は、DOM を更新した後の最初のフレームを描いた時点とする。
 * requestAnimationFrame はそのフレームを描く前に呼ばれるので、その中で積んだタスクが描いた後に動く時点を取る。
 */
function afterPaint(): Promise<number> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      setTimeout(() => {
        resolve(performance.now());
      }, 0);
    });
  });
}

function record(
  kind: TimingKind,
  first: boolean,
  itemCount: number,
  start: number,
  end: number,
) {
  const ms = end - start;
  if (!(ms >= 0 && ms <= GIVE_UP_MS)) return;
  const current = state().value;
  current.samples.push({
    kind,
    itemCount,
    network: current.network,
    first,
    ms: Math.round(ms),
  });
  save();
}

const shownItems = (screen: Readonly<Ref<ScreenState>>) =>
  screen.value.type === "ready" ? screen.value.items : undefined;

/** 表示中の商品が done を満たしたら、描いた時点で onDone を呼ぶ。GIVE_UP_MS を過ぎたらやめる。 */
function whenShown(
  screen: Readonly<Ref<ScreenState>>,
  done: (items: readonly ListItem[]) => boolean,
  onDone: (items: readonly ListItem[], end: number) => void,
) {
  const finish = (items: readonly ListItem[]) => {
    void afterPaint().then((end) => {
      onDone(items, end);
    });
  };
  const now = shownItems(screen);
  if (now !== undefined && done(now)) {
    finish(now);
    return;
  }
  const timer = setTimeout(() => {
    stop();
  }, GIVE_UP_MS);
  const stop = watch(
    () => shownItems(screen),
    (items) => {
      if (items === undefined || !done(items)) return;
      stop();
      clearTimeout(timer);
      finish(items);
    },
    { flush: "post" },
  );
}

/** 一覧でリストのカードを押したときに、click の処理の中で呼ぶ。 */
export function startListOpen(listId: ListId) {
  pendingOpen =
    clickStart === undefined ? undefined : { listId, start: clickStart };
}

/**
 * 買い物画面の setup で呼ぶ。カードを押して保存済みのリストを開いたときだけ、商品を表示するまでを測る。
 * 保存済みかは呼んだ時点で決める（開いて商品が届くと保存済みになる）。
 */
export function measureListShown(
  viewerUid: UserUid,
  listId: ListId,
  screen: Readonly<Ref<ScreenState>>,
) {
  const first = firstSight("list", listId);
  const open = pendingOpen;
  pendingOpen = undefined;
  if (open?.listId !== listId || !isSavedList(viewerUid, listId)) return;
  whenShown(
    screen,
    () => true,
    (items, end) => {
      record("list", first, items.length, open.start, end);
    },
  );
}

/** 購入チェックの click の処理の中で呼ぶ。その商品の表示が purchased に変わるまでを測る。 */
export function measureCheck(
  listId: ListId,
  itemId: ListItem["id"],
  purchased: boolean,
  screen: Readonly<Ref<ScreenState>>,
) {
  const first = firstSight("check", listId);
  const start = clickStart;
  if (start === undefined) return;
  whenShown(
    screen,
    (items) =>
      items.find((item) => item.id === itemId)?.purchased === purchased,
    (items, end) => {
      record("check", first, items.length, start, end);
    },
  );
}

export function useRenderTiming() {
  const current = state();
  return {
    current,
    setNetwork: (network: NetworkCondition) => {
      current.value.network = network;
      save();
    },
    clear: () => {
      current.value.samples = [];
      save();
    },
  };
}
