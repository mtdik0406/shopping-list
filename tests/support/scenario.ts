import type { RulesTestEnvironment } from "@firebase/rules-unit-testing";
import type { Firestore } from "firebase/firestore";
import { device, setAsAdmin, type Token } from "./env";
import { allowedCreatorPath } from "./firestore/paths";
import {
  createGroup,
  createInvitation,
  registerUser,
} from "./operations/membership";

/** 利用者がコンソールで行う許可リストへの登録の代わり。 */
export async function allowCreators(
  env: RulesTestEnvironment,
  uids: readonly string[],
): Promise<void> {
  for (const uid of uids) await setAsAdmin(env, allowedCreatorPath(uid), {});
}

export interface Scenario {
  groupId: string;
  invitationId: string;
  db: (uid: string, slot?: number, claims?: Token) => Firestore;
}

/**
 * 管理者 A のグループと、B 宛ての有効な招待を作り、B・C・D を登録する。全員を許可リストに載せる。
 * 宛先は大文字で入力し、照合で大文字・小文字を区別しないことも通す（FR-005）。
 */
export async function groupWithInvitation(
  env: RulesTestEnvironment,
): Promise<Scenario> {
  const db = (uid: string, slot?: number, claims?: Token) =>
    device(env, uid, slot, claims);
  const uids = ["A", "B", "C", "D"];
  await allowCreators(env, uids);
  for (const uid of uids) await registerUser(db(uid), uid);
  const groupId = await createGroup(db("A"), "A", "太郎");
  const invitationId = await createInvitation(
    db("A"),
    groupId,
    " B@Example.com ",
  );
  return { groupId, invitationId, db };
}
