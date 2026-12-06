import type { RulesTestEnvironment } from "@firebase/rules-unit-testing";
import type { Firestore } from "firebase/firestore";
import { device, type Token } from "./env";
import {
  createGroup,
  createInvitation,
  registerUser,
} from "./poc-02/operations";

export interface Scenario {
  groupId: string;
  invitationId: string;
  db: (uid: string, slot?: number, claims?: Token) => Firestore;
}

/**
 * 管理者 A のグループと、B 宛ての有効な招待を作り、B・C・D を登録する。
 * 宛先は大文字で入力し、照合で大文字・小文字を区別しないことも通す（FR-005）。
 */
export async function groupWithInvitation(
  env: RulesTestEnvironment,
): Promise<Scenario> {
  const db = (uid: string, slot?: number, claims?: Token) =>
    device(env, uid, slot, claims);
  for (const uid of ["A", "B", "C", "D"]) await registerUser(db(uid), uid);
  const groupId = await createGroup(db("A"), "A", "太郎");
  const invitationId = await createInvitation(
    db("A"),
    groupId,
    " B@Example.com ",
  );
  return { groupId, invitationId, db };
}
