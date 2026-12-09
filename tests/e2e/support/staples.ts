// アプリの E2E で、定番の画面を通さずに、Rules を外して定番を置く操作。
import type { RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { setAsAdmin } from "../../support/env";
import { stapleDoc } from "../../support/firestore/documents";
import { sha256Hex } from "../../support/firestore/hash";
import { paths } from "../../support/firestore/paths";

export interface SeedStaple {
  readonly storeId: string;
  readonly name: string;
  readonly usualQty: number;
}

export async function seedStaples(
  env: RulesTestEnvironment,
  groupId: string,
  staples: readonly SeedStaple[],
) {
  const p = paths(groupId);
  for (const { storeId, name, usualQty } of staples)
    await setAsAdmin(
      env,
      p.staple(await sha256Hex(`${storeId}/${name}`)),
      stapleDoc({ storeId, name, nameKey: name, usualQty }),
    );
}
