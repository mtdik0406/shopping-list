import type { StoreId } from "@/features/stores/domain/store";
import {
  type CalendarDate,
  formatCalendarDate,
} from "@/shared/utils/calendar-date";
import {
  isBlankName,
  type NameError,
  parseName,
} from "@/shared/domain/name-policy";
import { ok, type Result } from "@/shared/utils/result";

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
): Result<string, NameError> {
  return isBlankName(input)
    ? ok(formatCalendarDate(purchaseDate))
    : parseName(input, MAX_LIST_NAME_LENGTH);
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
