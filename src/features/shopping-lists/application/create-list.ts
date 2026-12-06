import type {
  CreateListError,
  ShoppingListRepository,
} from "./shopping-list-repository";
import {
  isSelectablePurchaseDate,
  type ListId,
  resolveListName,
} from "../domain/list";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { StoreId } from "@/features/stores/domain/store";
import type { NameError } from "@/shared/domain/name-policy";
import type { CalendarDate } from "@/shared/utils/calendar-date";
import { err, type Result } from "@/shared/utils/result";

export interface NewListInput {
  readonly storeId: StoreId;
  /** 空なら購入予定日を名前にする（ui.md S-11）。 */
  readonly name: string;
  readonly purchaseDate: CalendarDate;
}

/** リスト名と購入先1つを持つリストを作成する（FR-016）。 */
export async function createList(
  lists: ShoppingListRepository,
  groupId: GroupId,
  input: NewListInput,
  today: CalendarDate,
): Promise<
  Result<ListId, NameError | CreateListError | { code: "date-past" }>
> {
  if (!isSelectablePurchaseDate(input.purchaseDate, today))
    return err({ code: "date-past" });
  const name = resolveListName(input.name, input.purchaseDate);
  if (!name.ok) return name;
  return lists.create(groupId, { name: name.value, storeId: input.storeId });
}
