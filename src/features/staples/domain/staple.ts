import { parseUsualQuantity, type UsualQuantityError } from "./usual-quantity";
import type { StoreId } from "@/features/stores/domain/store";
import type { NameError } from "@/shared/domain/name-policy";
import { parseProductName, toNameKey } from "@/shared/domain/product-name";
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

/**
 * 登録・編集する定番商品を確かめる（FR-013）。名称変更と購入先変更の重複も拒否する。
 * 登録のときは editingId を null にする。
 */
export function checkStaple(
  staples: readonly Staple[],
  editingId: StapleId | null,
  input: StapleValues,
): Result<
  StapleValues,
  | NameError
  | UsualQuantityError
  | { readonly code: "staple-duplicate"; readonly name: string }
> {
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
