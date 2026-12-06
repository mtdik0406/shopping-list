import type { RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { Timestamp } from "firebase/firestore";
import { mergeAsAdmin } from "../../support/env";
import { paths } from "../../support/firestore/paths";
import { race, SERVER_REJECTIONS } from "../../support/race";

/** Emulator の時刻を操作できないので、作成時刻を書き換えて期限の前後を作る。 */
export async function setInvitationAge(
  env: RulesTestEnvironment,
  groupId: string,
  invitationId: string,
  ageMs: number,
) {
  await mergeAsAdmin(env, paths(groupId).invitation(invitationId), {
    createdAt: Timestamp.fromMillis(Date.now() - ageMs),
  });
}

/** 同時に送った操作の成否（../../support/race.ts）。 */
export async function settle(
  label: string,
  operations: Promise<unknown>[],
): Promise<boolean[]> {
  const { results } = await race(label, operations, {
    accept: SERVER_REJECTIONS,
  });
  return results.map((result) => result.status === "fulfilled");
}
