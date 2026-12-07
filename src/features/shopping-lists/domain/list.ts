import type { StoreId } from "@/features/stores/domain/store";
import {
  type CalendarDate,
  calendarDateOf,
  compareCalendarDates,
  formatCalendarDate,
} from "@/shared/utils/calendar-date";
import {
  isBlankName,
  type NameError,
  parseName,
} from "@/shared/domain/name-policy";
import type { Brand } from "@/shared/utils/brand";
import { err, ok, type Result } from "@/shared/utils/result";

export type ListId = Brand<string, "ListId">;

export type ListName = Brand<string, "ListName">;

const MAX_LIST_NAME_LENGTH = 50;

interface ListBase {
  readonly name: string;
  readonly storeId: StoreId;
}

export interface ActiveList extends ListBase {
  readonly status: "active";
}

export interface ClosedList extends ListBase {
  readonly status: "closed";
  readonly storeNameAtClose: string;
}

/** 見た目が空の入力は購入予定日の名前に戻す（FR-016、ui.md S-11）。 */
export function resolveListName(
  input: string,
  purchaseDate: CalendarDate,
): Result<ListName, NameError> {
  if (isBlankName(input))
    return ok(formatCalendarDate(purchaseDate) as ListName);
  const name = parseName(input, MAX_LIST_NAME_LENGTH);
  return name.ok ? ok(name.value as ListName) : name;
}

export interface ListProgress {
  readonly total: number;
  readonly purchased: number;
  readonly remaining: number;
}

/** 一覧のカードの「3/7 品」と残りの数（ui.md S-10）。 */
export function listProgress(
  items: readonly { readonly purchased: boolean }[],
): ListProgress {
  const purchased = items.filter((item) => item.purchased).length;
  return {
    total: items.length,
    purchased,
    remaining: items.length - purchased,
  };
}

/** 終了時の購入先名を固定する（FR-026）。 */
export function closeList(
  list: ActiveList,
  currentStoreName: string,
): ClosedList {
  return { ...list, status: "closed", storeNameAtClose: currentStoreName };
}

/** 終了済みのリストには、終了時の購入先名を表示する（FR-026）。 */
export function displayedStoreName(
  list: ActiveList | ClosedList,
  currentStoreName: string,
): string {
  return list.status === "closed" ? list.storeNameAtClose : currentStoreName;
}

/** 終了済みのリストは閲覧だけで、購入チェックも変えられない（FR-025）。 */
export function acceptsChanges(
  list: ActiveList | ClosedList,
): list is ActiveList {
  return list.status === "active";
}

/** S-10 の「利用中」に出すリスト（FR-016）。 */
export function isActiveList<T extends ActiveList | ClosedList>(
  list: T,
): list is T & ActiveList {
  return list.status === "active";
}

/** 購入予定日に選べるのは今日から先（ui.md S-11）。 */
export function isSelectablePurchaseDate(
  date: CalendarDate,
  today: CalendarDate,
): boolean {
  return compareCalendarDates(date, today) >= 0;
}

export type StoreChangeError =
  { readonly code: "store-unselected" } | { readonly code: "store-unchanged" };

/** 購入先の変更先を確かめる。今と同じ購入先へは変更しない（FR-017）。 */
export function checkStoreChange(
  currentStoreId: StoreId,
  next: StoreId | null,
): Result<StoreId, StoreChangeError> {
  if (next === null) return err({ code: "store-unselected" });
  if (next === currentStoreId) return err({ code: "store-unchanged" });
  return ok(next);
}

/** 購入先の変更の初期の選択。今の購入先が消えている（FR-036）なら未選択。 */
export function initialStoreChoice(
  currentStoreId: StoreId,
  stores: readonly { readonly id: StoreId }[],
): StoreId | null {
  return stores.some((s) => s.id === currentStoreId) ? currentStoreId : null;
}

/** S-10 の切替（URL の tab）。 */
export type ListTab = "active" | "closed";

export function resolveListTab(input: unknown): ListTab {
  return input === "closed" ? "closed" : "active";
}

/**
 * 「買い物を終える」の出し方（ui.md S-12）。「…」の中には常にあるので、ここでは扱わない。
 * hidden：何もチェックしていない。after-list：リストの最後に枠線で出す。bottom：全部そろったので下に墨で出す。
 */
export type FinishPlacement = "hidden" | "after-list" | "bottom";

export function finishPlacement(
  items: readonly { readonly purchased: boolean }[],
): FinishPlacement {
  const { total, purchased } = listProgress(items);
  if (purchased === 0) return "hidden";
  return purchased === total ? "bottom" : "after-list";
}

export interface HistoryMonth<T> {
  readonly year: number;
  readonly month: number;
  readonly lists: readonly T[];
}

/** 履歴を終えた月ごとにまとめ、新しい順に並べる（ui.md S-10）。 */
export function groupHistoryByMonth<T extends { readonly closedAt: Date }>(
  lists: readonly T[],
): HistoryMonth<T>[] {
  const sorted = [...lists].sort(
    (a, b) => b.closedAt.getTime() - a.closedAt.getTime(),
  );
  const months: { year: number; month: number; lists: T[] }[] = [];
  for (const list of sorted) {
    const { year, month } = calendarDateOf(list.closedAt);
    const last = months.at(-1);
    if (last?.year === year && last.month === month) last.lists.push(list);
    else months.push({ year, month, lists: [list] });
  }
  return months;
}

/** S-15 の項目。終了済みは引き継ぎと削除だけ（FR-025〜027）。 */
export type ListAction =
  "changeStore" | "carryOver" | "finish" | "deleteList" | "deleteHistory";

export function listActions(list: ActiveList | ClosedList): ListAction[] {
  return acceptsChanges(list)
    ? ["changeStore", "carryOver", "finish", "deleteList"]
    : ["carryOver", "deleteHistory"];
}
