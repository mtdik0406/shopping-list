import type {
  Offline,
  SaveStapleError,
  StapleRepository,
  UpdateStapleError,
} from "./staple-repository";
import {
  checkStaple,
  checkStapleFromItem,
  type StapleError,
  type StapleId,
} from "../domain/staple";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { StoreId } from "@/features/stores/domain/store";
import type { Result } from "@/shared/utils/result";

interface Staple {
  readonly id: StapleId;
  readonly storeId: StoreId;
  readonly name: string;
  readonly usualQty: number;
}

export interface StapleInput {
  readonly storeId: StoreId;
  readonly name: string;
  readonly usualQty: number;
}

/**
 * 定番を直接登録する（FR-013）。staples は表示中の定番で、同時の登録の重複は Repository が拒否する。
 */
export function addStaple(
  repository: StapleRepository,
  groupId: GroupId,
  staples: readonly Staple[],
  input: StapleInput,
): Promise<Result<StapleId, StapleError | SaveStapleError>> {
  const checked = checkStaple(staples, null, input);
  if (!checked.ok) return Promise.resolve(checked);
  return repository.create(groupId, checked.value);
}

/** 定番の名前・購入先・いつもの数量を変える（FR-013）。リストの商品は変えない（FR-014）。 */
export function editStaple(
  repository: StapleRepository,
  groupId: GroupId,
  staples: readonly Staple[],
  stapleId: StapleId,
  input: StapleInput,
): Promise<Result<StapleId, StapleError | UpdateStapleError>> {
  const checked = checkStaple(staples, stapleId, input);
  if (!checked.ok) return Promise.resolve(checked);
  return repository.update(groupId, stapleId, checked.value);
}

/** 定番を削除する。リストの商品は変えない（FR-014）。 */
export function deleteStaple(
  repository: StapleRepository,
  groupId: GroupId,
  stapleId: StapleId,
): Promise<Result<void, Offline>> {
  return repository.delete(groupId, stapleId);
}

/**
 * リストの商品を定番に登録する（FR-036）。storeId はリストが今参照している購入先で、
 * それがない異常データのときだけ、利用者が選んだ購入先を渡す。元のリストは変えない。
 */
export function registerItemAsStaple(
  repository: StapleRepository,
  groupId: GroupId,
  staples: readonly Staple[],
  storeId: StoreId,
  itemName: string,
): Promise<Result<StapleId, StapleError | SaveStapleError>> {
  const checked = checkStapleFromItem(staples, storeId, itemName);
  if (!checked.ok) return Promise.resolve(checked);
  return repository.create(groupId, checked.value);
}
