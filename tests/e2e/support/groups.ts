// アプリの E2E で、Rules を外して所属を読み書きする操作。
import type { RulesTestEnvironment } from "@firebase/rules-unit-testing";
import {
  listAsAdmin,
  mergeAsAdmin,
  readAsAdmin,
  setAsAdmin,
} from "../../support/env";
import { memberDoc } from "../../support/firestore/documents";
import { randomAutoId } from "../../support/firestore/paths";

/** 管理者の呼び名でグループを探す。 */
export async function findGroupByAdminNickname(
  env: RulesTestEnvironment,
  nickname: string,
) {
  for (const group of await listAsAdmin(env, "groups")) {
    const adminUid = group.adminUid as string;
    const member = await readAsAdmin(
      env,
      `groups/${group.id as string}/members/${adminUid}`,
    );
    if (member?.nickname === nickname) return { group, member, adminUid };
  }
  throw new Error(`グループがない: ${nickname}`);
}

/**
 * 招待による参加の後と同じ所属にする。参加の画面（S-03）ができるまでの代わり。
 * 相手は登録済みの利用者で、開き直すと所属を読み直す。
 */
export async function joinAsPartner(
  env: RulesTestEnvironment,
  groupId: string,
  adminUid: string,
  partnerUid: string,
  nickname: string,
) {
  await mergeAsAdmin(env, `groups/${groupId}`, {
    memberUids: [adminUid, partnerUid],
  });
  await setAsAdmin(
    env,
    `groups/${groupId}/members/${partnerUid}`,
    memberDoc(partnerUid, nickname, randomAutoId()),
  );
  await mergeAsAdmin(env, `users/${partnerUid}`, { currentGroupId: groupId });
}
