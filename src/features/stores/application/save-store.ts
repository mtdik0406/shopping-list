import type {
  CreateStoreError,
  StoreRepository,
  UpdateStoreError,
} from "./store-repository";
import {
  checkStoreName,
  type StoreId,
  type StoreOption,
} from "../domain/store";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { NameError } from "@/shared/domain/name-policy";
import { err, type Result } from "@/shared/utils/result";

export interface StoreInput {
  readonly name: string;
  readonly iconKey: string | null;
}

/** Repository の重複の拒否と同じ形にする。 */
function toSaveError(
  error:
    NameError | { readonly code: "store-duplicate"; readonly name: string },
): NameError | CreateStoreError {
  return error.code === "store-duplicate" ? { code: "store-duplicate" } : error;
}

/** 購入先を追加する（FR-011）。stores は表示中の購入先で、同時の追加の重複は Repository が拒否する。 */
export function addStore(
  repository: StoreRepository,
  groupId: GroupId,
  stores: readonly StoreOption[],
  input: StoreInput,
): Promise<Result<StoreId, NameError | CreateStoreError>> {
  const name = checkStoreName(stores, null, input.name);
  if (!name.ok) return Promise.resolve(err(toSaveError(name.error)));
  return repository.create(groupId, {
    name: name.value,
    iconKey: input.iconKey,
  });
}

/** 購入先の名前とアイコンを変える（FR-011）。 */
export function editStore(
  repository: StoreRepository,
  groupId: GroupId,
  stores: readonly StoreOption[],
  storeId: StoreId,
  input: StoreInput,
): Promise<Result<void, NameError | UpdateStoreError>> {
  const name = checkStoreName(stores, storeId, input.name);
  if (!name.ok) return Promise.resolve(err(toSaveError(name.error)));
  return repository.update(groupId, storeId, {
    name: name.value,
    iconKey: input.iconKey,
  });
}
