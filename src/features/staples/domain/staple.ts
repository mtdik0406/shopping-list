import {
  parseUsualQuantity,
  type UsualQuantity,
  type UsualQuantityError,
} from "./usual-quantity";
import type { StoreId } from "@/features/stores/domain/store";
import type { NameError } from "@/shared/domain/name-policy";
import {
  type ProductName,
  parseProductName,
  toNameKey,
} from "@/shared/domain/product-name";
import type { Brand } from "@/shared/utils/brand";
import { err, ok, type Result } from "@/shared/utils/result";

export type StapleId = Brand<string, "StapleId">;

interface StapleValues {
  readonly storeId: StoreId;
  readonly name: string;
  readonly usualQty: number;
}

interface Staple extends StapleValues {
  readonly id: StapleId;
}

/** 確かめた後の定番の値。 */
export interface StapleFields {
  readonly storeId: StoreId;
  readonly name: ProductName;
  readonly usualQty: UsualQuantity;
}

interface StapleDuplicate {
  readonly code: "staple-duplicate";
  readonly name: string;
}

export type StapleError = NameError | UsualQuantityError | StapleDuplicate;

/**
 * 登録・編集する定番商品を確かめる（FR-013）。名称変更と購入先変更の重複も拒否する。
 * 登録のときは editingId を null にする。
 */
export function checkStaple(
  staples: readonly Staple[],
  editingId: StapleId | null,
  input: StapleValues,
): Result<StapleFields, StapleError> {
  const name = parseProductName(input.name);
  if (!name.ok) return name;
  const usualQty = parseUsualQuantity(input.usualQty);
  if (!usualQty.ok) return usualQty;

  const key = toNameKey(name.value);
  const duplicate = staples.find(
    (s) =>
      s.id !== editingId &&
      s.storeId === input.storeId &&
      toNameKey(s.name) === key,
  );
  if (duplicate) return err({ code: "staple-duplicate", name: duplicate.name });

  return ok({
    storeId: input.storeId,
    name: name.value,
    usualQty: usualQty.value,
  });
}

/**
 * リストの商品から登録する定番を確かめる（FR-036）。商品の数量・担当者・購入状態は使わず、いつもの数量は1にする。
 * storeId はリストが今参照している購入先。
 */
export function checkStapleFromItem(
  staples: readonly Staple[],
  storeId: StoreId,
  itemName: string,
): Result<StapleFields, StapleError> {
  return checkStaple(staples, null, { storeId, name: itemName, usualQty: 1 });
}

/** 定番の画面に出すお店は ?store= の購入先。指定がない・見つからないときは、並びの先頭のお店（ui.md S-20）。 */
export function shownStoreId(
  stores: readonly { readonly id: StoreId }[],
  requested: unknown,
): StoreId | null {
  return stores.find((s) => s.id === requested)?.id ?? stores[0]?.id ?? null;
}
