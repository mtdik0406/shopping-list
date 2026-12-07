import type {
  CarryOverListError,
  ShoppingListRepository,
} from "./shopping-list-repository";
import { carryOver, type CarryOverError } from "../domain/carry-over";
import {
  type ItemId,
  type ListItem,
  parseNewItem,
  type ValidNewItem,
} from "../domain/item";
import {
  type ActiveList,
  type ClosedList,
  type ListId,
  resolveListName,
} from "../domain/list";
import { newOpId } from "../domain/op-id";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { UserUid } from "@/features/groups/domain/user-uid";
import type { NameError } from "@/shared/domain/name-policy";
import { type CalendarDate, nextDay } from "@/shared/utils/calendar-date";
import { err, type Result } from "@/shared/utils/result";

export interface CarryOverInput {
  readonly selectedIds: ReadonlySet<ItemId>;
  /** 空なら明日の日付を名前にする（ui.md S-18）。 */
  readonly name: string;
}

/** 名前・数量が今の規則に合わない以前の商品は、写さずに知らせる。 */
export type InvalidItem = {
  readonly code: "invalid-item";
  readonly name: string;
};

/**
 * 押し直しても同じリスト・同じ操作 ID で書くよう、画面を開いている間は同じ値を渡す。
 * 確定したか分からない失敗の後に押し直しても、リストを2つ作らない。
 */
export interface CarryOverAttempt {
  readonly listId: ListId;
  readonly unique: string;
}

/** 引き継ぎの画面を開いたときに、作るリストの ID と操作 ID を決める。 */
export function newCarryOverAttempt(
  lists: ShoppingListRepository,
  groupId: GroupId,
  unique: string = crypto.randomUUID(),
): CarryOverAttempt {
  return { listId: lists.newListId(groupId), unique };
}

/**
 * 選んだ未購入の商品を、元と同じ購入先の新しいリストへ写す（FR-027・028）。元のリストは変えない。
 * 商品は表示中の元のリストから写し、サーバーで読み直さない。
 */
export async function carryOverToNewList(
  lists: ShoppingListRepository,
  groupId: GroupId,
  source: {
    readonly id: ListId;
    readonly list: ActiveList | ClosedList;
    readonly items: readonly ListItem[];
  },
  input: CarryOverInput,
  members: { readonly uids: readonly UserUid[]; readonly operator: UserUid },
  today: CalendarDate,
  attempt: CarryOverAttempt,
): Promise<
  Result<ListId, CarryOverError | NameError | InvalidItem | CarryOverListError>
> {
  const name = resolveListName(input.name, nextDay(today));
  if (!name.ok) return name;
  const copied = carryOver(
    { storeId: source.list.storeId, items: source.items },
    input.selectedIds,
    members.uids,
    members.operator,
  );
  if (!copied.ok) return copied;
  const items: ValidNewItem[] = [];
  for (const item of copied.value.items) {
    const parsed = parseNewItem(item, members.uids);
    if (!parsed.ok) return err({ code: "invalid-item", name: item.name });
    items.push(parsed.value);
  }
  return lists.createWithItems(
    groupId,
    source.id,
    { id: attempt.listId, name: name.value, storeId: copied.value.storeId },
    items,
    newOpId(members.operator, attempt.unique),
  );
}
