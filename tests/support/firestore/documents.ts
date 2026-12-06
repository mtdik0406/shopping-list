// Rules が作成を認める形の文書。試験の操作・直接の書き込み・Rules を外して置く前提データのどれもここから作り、
// 試験の中でデータの形を変えるときに直す場所をこのファイルに限る。
// アプリが書く形は features/*/infrastructure にあり、Rules と合うことは E2E で確かめる。
// 時刻の既定はサーバーの時刻。前提データでは Timestamp を渡す。
import {
  increment,
  serverTimestamp,
  type FieldValue,
  type Timestamp,
} from "firebase/firestore";

type Time = FieldValue | Timestamp;

export function userDoc(at: Time = serverTimestamp()) {
  return { currentGroupId: null, createdAt: at };
}

export function groupDoc(adminUid: string, at: Time = serverTimestamp()) {
  return {
    adminUid,
    memberUids: [adminUid],
    activeInvitationId: null,
    status: "active",
    createdAt: at,
  };
}

/** 管理者は招待なし（null）、メンバーは参加に使った招待の ID を持つ。 */
export function memberDoc(
  uid: string,
  nickname: string,
  invitationId: string | null,
  at: Time = serverTimestamp(),
) {
  return {
    uid,
    role: invitationId === null ? "admin" : "member",
    nickname,
    joinedAt: at,
    invitationId,
  };
}

export function invitationDoc(
  inviteeEmail: string,
  at: Time = serverTimestamp(),
) {
  return { inviteeEmail, createdAt: at, status: "active" };
}

export function storeDoc(name: string, iconKey: string | null = null) {
  return { name, iconKey, revision: 0 };
}

export function storeNameDoc(storeId: string) {
  return { storeId };
}

export interface StapleFields {
  storeId: string;
  name: string;
  nameKey: string;
  usualQty: number;
}

export function stapleDoc({ storeId, name, nameKey, usualQty }: StapleFields) {
  return { storeId, name, nameKey, usualQty };
}

export function listDoc(
  name: string,
  storeId: string,
  at: Time = serverTimestamp(),
) {
  return {
    name,
    storeId,
    status: "active",
    storeNameAtClose: null,
    closedAt: null,
    createdAt: at,
    updatedAt: at,
    revision: 0,
  };
}

export interface ItemFields {
  name: string;
  nameKey: string;
  quantity: number;
  assigneeUid: string;
}

export function itemDoc(
  { name, nameKey, quantity, assigneeUid }: ItemFields,
  lastOpId: string,
  at: Time = serverTimestamp(),
) {
  return {
    name,
    nameKey,
    quantity,
    assigneeUid,
    purchased: false,
    createdAt: at,
    updatedAt: at,
    lastOpId,
  };
}

/** movedFrom は、名称変更で新しい ID の文書へ移した元の商品の ID。 */
export function opDoc(itemId: string, movedFrom?: string) {
  return {
    itemId,
    createdAt: serverTimestamp(),
    ...(movedFrom === undefined ? {} : { movedFrom }),
  };
}

/** 商品の書き込み・リストの変更と同じ書き込みで、リストの版を1つ進める（ADR 0011）。 */
export function bumpList(changes: Record<string, unknown> = {}) {
  return { ...changes, revision: increment(1), updatedAt: serverTimestamp() };
}
