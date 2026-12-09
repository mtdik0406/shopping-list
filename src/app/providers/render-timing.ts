import { type Ref, ref, watch } from "vue";
import type { ListItem } from "@/features/shopping-lists/domain/item";
import type { ListId } from "@/features/shopping-lists/domain/list";
import type {
  NetworkCondition,
  TimingKind,
  TimingSample,
} from "@/features/shopping-lists/domain/render-timing";

// 開発用のビルドだけに含める（validation.md PoC-03、vite.config.ts）。
// 端末を再起動して測る初回の値も残すため、localStorage に置く。商品名・リスト名は残さない。
const STORAGE_KEY = "dev-render-timing";
// 反映されないまま待つ上限。超えたら記録しない。
const GIVE_UP_MS = 30_000;

interface Stored {
  network: NetworkCondition;
  samples: TimingSample[];
}

let stored: Ref<Stored> | undefined;
let firstSeen: Set<string> | undefined;
let pointer: { time: number; target: EventTarget | null } | undefined;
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

// event.timeStamp と performance.now() は同じ時刻の原点のはずだが、実機では確かめていない。
// 外れた値なら、受け取った時点で代える（押してから処理が始まるまでの遅れは数えない）。
function eventTime(event: Event): number {
  const now = performance.now();
  return event.timeStamp > 0 &&
    event.timeStamp <= now &&
    now - event.timeStamp < 10_000
    ? event.timeStamp
    : now;
}

/**
 * 操作開始は pointerdown の時刻とする。利用者が触れた時点から数えるので、押している間の時間も含む（目標に対して厳しい側）。
 * pointerdown のないクリック（キーボード）は click の時刻とする。
 */
export function installRenderTiming() {
  document.addEventListener(
    "pointerdown",
    (event) => {
      pointer = { time: eventTime(event), target: event.target };
    },
    { capture: true, passive: true },
  );
  document.addEventListener(
    "click",
    (event) => {
      clickStart =
        pointer?.target === event.target ? pointer.time : eventTime(event);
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
  listId: ListId,
  itemCount: number,
  start: number,
  end: number,
) {
  const ms = end - start;
  if (!(ms >= 0 && ms <= GIVE_UP_MS)) return;
  firstSeen ??= new Set();
  const key = `${kind}/${listId}`;
  const first = !firstSeen.has(key);
  firstSeen.add(key);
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

/** 一覧でリストのカードを押したときに呼ぶ。 */
export function startListOpen(listId: ListId) {
  pendingOpen =
    clickStart === undefined ? undefined : { listId, start: clickStart };
}

/** 買い物画面の setup で呼ぶ。保存済みのリストを開いたときだけ、商品を表示するまでを測る。 */
export function measureListShown(
  listId: ListId,
  saved: boolean,
  items: () => readonly ListItem[] | undefined,
) {
  const open = pendingOpen;
  pendingOpen = undefined;
  if (open?.listId !== listId || !saved) return;
  const shown = (value: readonly ListItem[]) =>
    void afterPaint().then((end) => {
      record("list", listId, value.length, open.start, end);
    });
  const now = items();
  if (now !== undefined) {
    shown(now);
    return;
  }
  const stop = watch(
    items,
    (value) => {
      if (value === undefined) return;
      stop();
      shown(value);
    },
    { flush: "post" },
  );
}

/** 購入チェックの click の処理の中で呼ぶ。その商品の表示が変わるまでを測る。 */
export function measureCheck(
  listId: ListId,
  itemId: ListItem["id"],
  purchased: boolean,
  items: () => readonly ListItem[] | undefined,
) {
  const start = clickStart;
  if (start === undefined) return;
  const timer = setTimeout(() => {
    stop();
  }, GIVE_UP_MS);
  const stop = watch(
    () => items()?.find((item) => item.id === itemId)?.purchased,
    (value) => {
      if (value !== purchased) return;
      stop();
      clearTimeout(timer);
      const count = items()?.length ?? 0;
      void afterPaint().then((end) => {
        record("check", listId, count, start, end);
      });
    },
    { flush: "post" },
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
