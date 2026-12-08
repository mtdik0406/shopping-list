import {
  MAX_QUANTITY,
  parseQuantity,
  type Quantity,
  type QuantityError,
} from "./quantity";
import type { UserUid } from "@/features/groups/domain/user-uid";
import type { NameError } from "@/shared/domain/name-policy";
import {
  parseProductName,
  type ProductName,
  toNameKey,
} from "@/shared/domain/product-name";
import type { Brand } from "@/shared/utils/brand";
import { err, ok, type Result } from "@/shared/utils/result";

export type ItemId = Brand<string, "ItemId">;

export interface ItemValues {
  readonly name: string;
  readonly quantity: number;
  readonly assigneeUid: UserUid;
}

export interface NewItem extends ItemValues {
  readonly purchased: false;
}

/** 確かめた後の、追加する商品。 */
export interface ValidNewItem extends NewItem {
  readonly name: ProductName;
  readonly quantity: Quantity;
}

export interface ListItem extends ItemValues {
  readonly id: ItemId;
  readonly purchased: boolean;
  /** このリストに初めて載った時刻。項目を持たない以前の商品は null。 */
  readonly createdAt: Date | null;
  /** 最後に書いた操作の ID（ADR 0014）。 */
  readonly lastOpId: string;
}

export type ItemIdentity = Pick<ListItem, "id" | "createdAt" | "lastOpId">;

/**
 * 同じ商品か。削除の後に同じ名前で追加し直すと、文書 ID は同じだが追加の時刻と最後の操作が変わる。
 * 自分の追加が確定する前に見た追加の時刻は端末の見積もりなので、最後の操作が同じなら同じ商品とする。
 */
export function isSameItem(a: ItemIdentity, b: ItemIdentity): boolean {
  const sameCreatedAt =
    (a.createdAt?.getTime() ?? null) === (b.createdAt?.getTime() ?? null);
  const sameLastOp = a.lastOpId === b.lastOpId;
  return a.id === b.id && (sameCreatedAt || sameLastOp);
}

/** 合算の取り消しで戻す値。 */
export interface ItemState {
  readonly quantity: number;
  readonly purchased: boolean;
}

export type Addition =
  | { readonly type: "added"; readonly item: ValidNewItem }
  | {
      readonly type: "merged";
      readonly item: ListItem;
      readonly previous: ItemState;
    };

export interface TotalExceedsMax {
  readonly code: "total-exceeds-max";
  readonly total: number;
  readonly max: number;
}

export type AssigneeError = { readonly code: "assignee-not-member" };

export type AddItemError =
  NameError | QuantityError | AssigneeError | TotalExceedsMax;

/** 追加する商品の名前・数量・担当を確かめる（FR-019・022）。 */
export function parseNewItem(
  input: ItemValues,
  memberUids: readonly UserUid[],
): Result<ValidNewItem, NameError | QuantityError | AssigneeError> {
  const name = parseProductName(input.name);
  if (!name.ok) return name;
  const quantity = parseQuantity(input.quantity);
  if (!quantity.ok) return quantity;
  if (!memberUids.includes(input.assigneeUid))
    return err({ code: "assignee-not-member" });
  return ok({
    name: name.value,
    quantity: quantity.value,
    assigneeUid: input.assigneeUid,
    purchased: false,
  });
}

/** 同じ商品への追加は数量を足し、購入済みなら未購入に戻す。担当は変えない（FR-020・021）。 */
export function mergeInto(
  existing: ItemState,
  quantity: Quantity,
): Result<
  { readonly quantity: Quantity; readonly purchased: false },
  TotalExceedsMax
> {
  const total = existing.quantity + quantity;
  if (total > MAX_QUANTITY)
    return err({ code: "total-exceeds-max", total, max: MAX_QUANTITY });
  return ok({ quantity: total as Quantity, purchased: false });
}

/** 商品を追加する。同じ商品があれば合算する（FR-018〜022）。 */
export function addItem(
  items: readonly ListItem[],
  input: ItemValues,
  memberUids: readonly UserUid[],
): Result<Addition, AddItemError> {
  const parsed = parseNewItem(input, memberUids);
  if (!parsed.ok) return parsed;

  const key = toNameKey(parsed.value.name);
  const existing = items.find((item) => toNameKey(item.name) === key);
  if (!existing) return ok({ type: "added", item: parsed.value });

  const merged = mergeInto(existing, parsed.value.quantity);
  if (!merged.ok) return merged;
  return ok({
    type: "merged",
    item: { ...existing, ...merged.value },
    previous: { quantity: existing.quantity, purchased: existing.purchased },
  });
}

export type ItemDuplicate = {
  readonly code: "item-duplicate";
  readonly name: string;
};

/** 名称変更で重複するときは、合算せずに拒否する（FR-018）。 */
export function checkItemRename(
  items: readonly ListItem[],
  itemId: ItemId,
  input: string,
): Result<ProductName, NameError | ItemDuplicate> {
  const name = parseProductName(input);
  if (!name.ok) return name;

  const key = toNameKey(name.value);
  const duplicate = items.find(
    (item) => item.id !== itemId && toNameKey(item.name) === key,
  );
  return duplicate
    ? err({ code: "item-duplicate", name: duplicate.name })
    : name;
}

export type ItemEditError =
  NameError | QuantityError | AssigneeError | ItemDuplicate;

/** 編集で変えた項目。変えていない項目は、相手の変更を上書きしないよう書かない。 */
export interface ItemChanges {
  readonly name?: string;
  readonly quantity?: number;
  readonly assigneeUid?: UserUid;
}

/** 確かめた後の、変えた項目。 */
export interface ItemEdit {
  readonly name?: ProductName;
  readonly quantity?: Quantity;
  readonly assigneeUid?: UserUid;
}

/**
 * 商品の名前・数量・担当の変更を、今の商品に当てて確かめる（FR-018・019・022）。
 * 以前のメンバーの担当は、変えなければ残せる。ただし正規化後の名前が変わると商品を作り直すので、
 * 担当を所属メンバーにする必要がある（ADR 0012）。
 */
export function checkItemEdit(
  items: readonly ListItem[],
  item: ListItem,
  changes: ItemChanges,
  memberUids: readonly UserUid[],
): Result<ItemEdit, ItemEditError> {
  let name: ProductName | undefined;
  if (changes.name !== undefined) {
    const checked = checkItemRename(items, item.id, changes.name);
    if (!checked.ok) return checked;
    name = checked.value;
  }
  let quantity: Quantity | undefined;
  if (changes.quantity !== undefined) {
    const checked = parseQuantity(changes.quantity);
    if (!checked.ok) return checked;
    quantity = checked.value;
  }
  const assigneeUid = changes.assigneeUid ?? item.assigneeUid;
  const keepsAssigneeOnSameItem =
    assigneeUid === item.assigneeUid &&
    (name === undefined || toNameKey(name) === toNameKey(item.name));
  if (!keepsAssigneeOnSameItem && !memberUids.includes(assigneeUid))
    return err({ code: "assignee-not-member" });
  return ok({
    ...(name === undefined ? {} : { name }),
    ...(quantity === undefined ? {} : { quantity }),
    ...(changes.assigneeUid === undefined
      ? {}
      : { assigneeUid: changes.assigneeUid }),
  });
}
