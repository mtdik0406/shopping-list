// @vitest-environment node
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { cruise, type ICruiseResult } from "dependency-cruiser";
import extractDepcruiseOptions from "dependency-cruiser/config-utl/extract-depcruise-options";
import extractTSConfig from "dependency-cruiser/config-utl/extract-ts-config";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// 本物の src を変えずに試すため、同じ構成の小さなファイル群を一時フォルダに作る。
const BASE_FILES: Record<string, string> = {
  "tsconfig.json": JSON.stringify({
    compilerOptions: { paths: { "@/*": ["./src/*"] } },
  }),
  "src/features/groups/domain/user-uid.ts": "export type UserUid = string\n",
  "src/features/stores/domain/store.ts": "export type StoreId = string\n",
  "src/features/staples/domain/usual-quantity.ts":
    "export type UsualQuantity = number\n",
  "src/shared/domain/name-policy.ts": "export type NameError = string\n",
  "src/shared/utils/result.ts": "export type Result = boolean\n",
  "src/features/groups/application/group-repository.ts":
    "export type GroupRepository = string\n",
  "src/features/groups/infrastructure/firestore-group-repository.ts":
    "export const repository = 1\n",
  "src/features/groups/components/nickname-field.ts":
    "export const field = 1\n",
  "src/features/stores/application/store-repository.ts":
    "export type StoreRepository = string\n",
  "src/features/stores/infrastructure/firestore-store-repository.ts":
    "export const repository = 1\n",
  "src/shared/components/button.ts": "export const button = 1\n",
  "src/shared/firebase/index.ts": "export const services = 1\n",
  "src/app/providers/services.ts": "export const services = 1\n",
};

const STAPLES_DOMAIN = "src/features/staples/domain/staple.ts";
const SHARED_DOMAIN = "src/shared/domain/name.ts";
const SHARED_UTILS = "src/shared/utils/x.ts";
const SHARED_COMPONENTS = "src/shared/components/x.ts";
const SHARED_FIREBASE = "src/shared/firebase/x.ts";
const GROUPS_COMPONENTS = "src/features/groups/components/x.ts";
const GROUPS_APPLICATION = "src/features/groups/application/x.ts";
const GROUPS_INFRASTRUCTURE = "src/features/groups/infrastructure/x.ts";
const APP = "src/app/x.ts";

let dir: string;
const options = await extractDepcruiseOptions("./.dependency-cruiser.mjs");

beforeAll(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "depcruise-")));
  for (const [path, content] of Object.entries(BASE_FILES))
    write(path, content);
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

function write(path: string, content: string) {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), content);
}

/** 違反した規則の名前（重複を除いて並べたもの）。 */
async function violations(filePath: string, code: string): Promise<string[]> {
  write(filePath, `${code}\nexport {}\n`);
  try {
    const tsConfigFile = join(dir, "tsconfig.json");
    const result = await cruise(
      ["src"],
      {
        ...options,
        tsConfig: { fileName: tsConfigFile },
        baseDir: dir,
        validate: true,
      },
      {},
      { tsConfig: extractTSConfig(tsConfigFile) },
    );
    return [
      ...new Set(
        (result.output as ICruiseResult).summary.violations.map(
          (v) => v.rule.name,
        ),
      ),
    ].sort();
  } finally {
    rmSync(join(dir, filePath));
  }
}

describe("dependency-cruiser による依存の向きの検査", () => {
  it.each<[string, string, string, string[]]>([
    [
      "表にない機能の domain（型だけの import）",
      STAPLES_DOMAIN,
      "import type { UserUid } from '@/features/groups/domain/user-uid'",
      ["staples-domain"],
    ],
    [
      "相対パスでほかの機能へ",
      STAPLES_DOMAIN,
      "import type { UserUid } from '../../groups/domain/user-uid'",
      ["staples-domain"],
    ],
    [
      "同じ domain から .. で表にない機能へ",
      STAPLES_DOMAIN,
      "import type { UserUid } from './../../groups/domain/user-uid'",
      ["staples-domain"],
    ],
    [
      "許可する接頭辞から .. で表にない機能へ",
      STAPLES_DOMAIN,
      "import type { UserUid } from '@/features/staples/domain/../../groups/domain/user-uid'",
      ["staples-domain"],
    ],
    [
      "外部のパッケージ",
      STAPLES_DOMAIN,
      "import { ref } from 'vue'",
      ["staples-domain"],
    ],
    [
      "shared/domain から features",
      SHARED_DOMAIN,
      "import type { StoreId } from '@/features/stores/domain/store'",
      ["shared-domain"],
    ],
    [
      "shared/utils から shared/domain",
      SHARED_UTILS,
      "import type { NameError } from '@/shared/domain/name-policy'",
      ["shared-utils"],
    ],
    [
      "shared のほかのフォルダから .. で features",
      SHARED_COMPONENTS,
      "import type { StoreId } from '@/shared/../features/stores/domain/store'",
      ["shared-components", "shared-to-features"],
    ],
    [
      "components から同じ機能の application",
      GROUPS_COMPONENTS,
      "import type { GroupRepository } from '../application/group-repository'",
      ["features-components"],
    ],
    [
      "components から infrastructure",
      GROUPS_COMPONENTS,
      "import { repository } from '../infrastructure/firestore-group-repository'",
      ["features-components"],
    ],
    [
      "components からほかの機能の components",
      "src/features/stores/components/x.ts",
      "import { field } from '@/features/groups/components/nickname-field'",
      ["features-components"],
    ],
    [
      "components から shared/firebase",
      GROUPS_COMPONENTS,
      "import { services } from '@/shared/firebase'",
      ["features-components"],
    ],
    [
      "components から Firebase の SDK",
      GROUPS_COMPONENTS,
      "import { doc } from 'firebase/firestore'",
      ["firebase-sdk"],
    ],
    [
      "application から同じ機能の infrastructure",
      GROUPS_APPLICATION,
      "import { repository } from '../infrastructure/firestore-group-repository'",
      ["features-application"],
    ],
    [
      "application からほかの機能の application",
      GROUPS_APPLICATION,
      "import type { StoreRepository } from '@/features/stores/application/store-repository'",
      ["features-application"],
    ],
    [
      "application から shared/components",
      GROUPS_APPLICATION,
      "import { button } from '@/shared/components/button'",
      ["features-application"],
    ],
    [
      "application から Firebase の SDK",
      GROUPS_APPLICATION,
      "import { getAuth } from 'firebase/auth'",
      ["firebase-sdk"],
    ],
    [
      "infrastructure からほかの機能の infrastructure",
      GROUPS_INFRASTRUCTURE,
      "import { repository } from '@/features/stores/infrastructure/firestore-store-repository'",
      ["features-infrastructure"],
    ],
    [
      "infrastructure からほかの機能の application",
      GROUPS_INFRASTRUCTURE,
      "import type { StoreRepository } from '@/features/stores/application/store-repository'",
      ["features-infrastructure"],
    ],
    [
      "infrastructure から components",
      GROUPS_INFRASTRUCTURE,
      "import { field } from '../components/nickname-field'",
      ["features-infrastructure"],
    ],
    [
      "shared/firebase から shared/domain",
      SHARED_FIREBASE,
      "import type { NameError } from '@/shared/domain/name-policy'",
      ["shared-firebase"],
    ],
    [
      "shared/components から shared/firebase",
      SHARED_COMPONENTS,
      "import { services } from '@/shared/firebase'",
      ["shared-components"],
    ],
    [
      "shared/utils から Firebase の SDK",
      SHARED_UTILS,
      "import { doc } from 'firebase/firestore'",
      ["firebase-sdk", "shared-utils"],
    ],
    [
      "src/app から Firebase の SDK",
      APP,
      "import { getAuth } from 'firebase/auth'",
      ["firebase-sdk"],
    ],
    [
      "infrastructure から src/app",
      GROUPS_INFRASTRUCTURE,
      "import { services } from '@/app/providers/services'",
      ["composition-root", "features-infrastructure"],
    ],
  ])("拒否する：%s", async (_label, filePath, code, rules) => {
    expect(await violations(filePath, code)).toEqual(rules);
  });

  it.each([
    [
      "表にある機能の domain",
      STAPLES_DOMAIN,
      "import type { StoreId } from '@/features/stores/domain/store'",
    ],
    [
      "同じ domain の相対パス",
      STAPLES_DOMAIN,
      "import type { UsualQuantity } from './usual-quantity'",
    ],
    [
      "shared/domain と shared/utils",
      STAPLES_DOMAIN,
      "import type { NameError } from '@/shared/domain/name-policy'\nimport type { Result } from '@/shared/utils/result'",
    ],
    [
      "shared/domain から shared/utils",
      SHARED_DOMAIN,
      "import type { Result } from '@/shared/utils/result'",
    ],
    [
      "components から同じ機能の components、ほかの機能の domain、shared/components",
      GROUPS_COMPONENTS,
      "import { field } from './nickname-field'\nimport type { StoreId } from '@/features/stores/domain/store'\nimport { button } from '@/shared/components/button'",
    ],
    [
      "application からほかの機能の domain",
      GROUPS_APPLICATION,
      "import type { GroupRepository } from './group-repository'\nimport type { StoreId } from '@/features/stores/domain/store'",
    ],
    [
      "infrastructure から同じ機能の application、shared/firebase、Firebase の SDK",
      GROUPS_INFRASTRUCTURE,
      "import type { GroupRepository } from '../application/group-repository'\nimport { services } from '@/shared/firebase'\nimport { doc } from 'firebase/firestore'\nimport type { UserUid } from '@/features/groups/domain/user-uid'",
    ],
    [
      "src/app から各層",
      APP,
      "import { repository } from '@/features/groups/infrastructure/firestore-group-repository'\nimport type { GroupRepository } from '@/features/groups/application/group-repository'\nimport { field } from '@/features/groups/components/nickname-field'\nimport { services } from '@/shared/firebase'",
    ],
  ])("許可する：%s", async (_label, filePath, code) => {
    expect(await violations(filePath, code)).toEqual([]);
  });
});
