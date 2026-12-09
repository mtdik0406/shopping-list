// 試験の ID は、infrastructure が Firestore から読んだ ID と同じく、型を付けるだけにする。
import type { UserUid } from "@/features/groups/domain/user-uid";
import type { ItemId } from "@/features/shopping-lists/domain/item";
import type { StapleId } from "@/features/staples/domain/staple";
import type { StoreId } from "@/features/stores/domain/store";

export const uid = (value: string) => value as UserUid;
export const itemId = (value: string) => value as ItemId;
export const stapleId = (value: string) => value as StapleId;
export const storeId = (value: string) => value as StoreId;
