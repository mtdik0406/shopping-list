import { MAX_QUANTITY, parseQuantity, type QuantityError } from "./quantity";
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

export interface ListItem extends ItemValues {
  readonly id: ItemId;
  readonly purchased: boolean;
}

export type Addition =
  | { readonly type: "added"; readonly item: NewItem }
  | { readonly type: "merged"; readonly item: ListItem };

export type AddItemError =
  | NameError
  | QuantityError
  | { readonly code: "assignee-not-member" }
  | {
      readonly code: "total-exceeds-max";
      readonly total: number;
      readonly max: number;
    };

/** 商品を追加する。同じ商品があれば合算する（FR-018〜022）。 */
export function addItem(
  items: readonly ListItem[],
  input: ItemValues,
  memberUids: readonly UserUid[],
): Result<Addition, AddItemError> {
  const name = parseProductName(input.name);
  if (!name.ok) return name;
  const quantity = parseQuantity(input.quantity);
  if (!quantity.ok) return quantity;
  if (!memberUids.includes(input.assigneeUid))
    return err({ code: "assignee-not-member" });

  const key = toNameKey(name.value);
  const existing = items.find((item) => toNameKey(item.name) === key);
  if (!existing) {
    const { assigneeUid } = input;
    return ok({
      type: "added",
      item: {
        name: name.value,
        quantity: quantity.value,
        assigneeUid,
        purchased: false,
      },
    });
  }

  const total = existing.quantity + quantity.value;
  if (total > MAX_QUANTITY)
    return err({ code: "total-exceeds-max", total, max: MAX_QUANTITY });

  return ok({
    type: "merged",
    item: { ...existing, quantity: total, purchased: false },
  });
}

/** 名称変更で重複するときは、合算せずに拒否する（FR-018）。 */
export function checkItemRename(
  items: readonly ListItem[],
  itemId: ItemId,
  input: string,
): Result<
  ProductName,
  NameError | { readonly code: "item-duplicate"; readonly name: string }
> {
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
