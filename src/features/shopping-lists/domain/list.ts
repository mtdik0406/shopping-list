import type { StoreId } from "@/features/stores/domain/store";
import {
  type CalendarDate,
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
