import { type NameError, parseName } from "@/shared/domain/name-policy";
import { err, type Result } from "@/shared/utils/result";

export type StoreId = string;

const MAX_STORE_NAME_LENGTH = 50;

interface Store {
  readonly id: StoreId;
  readonly name: string;
}

/**
 * 追加・名称変更する購入先の名前を確かめる（FR-011）。
 * 追加のときは editingId を null にする。
 */
export function checkStoreName(
  stores: readonly Store[],
  editingId: StoreId | null,
  input: string,
): Result<
  string,
  NameError | { readonly code: "store-duplicate"; readonly name: string }
> {
  const name = parseName(input, MAX_STORE_NAME_LENGTH);
  if (!name.ok) return name;

  const duplicate = stores.find(
    (s) => s.id !== editingId && s.name === name.value,
  );
  return duplicate
    ? err({ code: "store-duplicate", name: duplicate.name })
    : name;
}
