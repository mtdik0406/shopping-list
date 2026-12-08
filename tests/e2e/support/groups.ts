// アプリの E2E で、Rules を外して所属を読み書きする操作。
import type { Page } from "@playwright/test";
import type { RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { mergeAsAdmin, readAsAdmin, setAsAdmin } from "../../support/env";
import { memberDoc } from "../../support/firestore/documents";
import { randomAutoId, userPath } from "../../support/firestore/paths";
import { newAccount, signInAsMember } from "./session";

/** 新しいアカウントでグループを作り、所属の印からグループを読む。 */
export async function signUp(
  env: RulesTestEnvironment,
  page: Page,
  account = newAccount(),
) {
  const { uid } = await signInAsMember(page, account);
  const user = await readAsAdmin(env, userPath(uid));
  const groupId = user?.currentGroupId;
  if (typeof groupId !== "string") throw new Error(`所属がない: ${uid}`);
  return { account, uid, nickname: account.displayName, groupId };
}

/** 招待による参加の画面を通さずに、参加の後と同じ所属にする。相手は登録済みの利用者で、開き直すと所属を読み直す。 */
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
