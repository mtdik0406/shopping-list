import { type NameError, parseName } from "@/shared/domain/name-policy";
import type { Brand } from "@/shared/utils/brand";
import { err, ok, type Result } from "@/shared/utils/result";

export type StoreId = Brand<string, "StoreId">;

export type StoreName = Brand<string, "StoreName">;

const MAX_STORE_NAME_LENGTH = 50;

interface Store {
  readonly id: StoreId;
  readonly name: string;
}

/** 選ぶときに示す購入先。iconKey が null なら「お店」のアイコン（FR-011）。 */
export interface StoreOption extends Store {
  readonly name: StoreName;
  readonly iconKey: string | null;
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
  StoreName,
  NameError | { readonly code: "store-duplicate"; readonly name: string }
> {
  const name = parseName(input, MAX_STORE_NAME_LENGTH);
  if (!name.ok) return name;

  const duplicate = stores.find(
    (s) => s.id !== editingId && s.name === name.value,
  );
  return duplicate
    ? err({ code: "store-duplicate", name: duplicate.name })
    : ok(name.value as StoreName);
}

/**
 * 利用中・終了済みのリストか定番から参照されている購入先は使用中で、削除できない（FR-012）。
 * referencedIds は、それらが参照する購入先の ID。
 */
export function isStoreInUse(
  storeId: StoreId,
  referencedIds: ReadonlySet<StoreId>,
): boolean {
  return referencedIds.has(storeId);
}

/** 購入先の参照として数えるリストの状態。削除中のリストは数えない（FR-012：利用中・終了済みのリスト）。 */
export function isReferencingListStatus(status: unknown): boolean {
  return status === "active" || status === "closed";
}
