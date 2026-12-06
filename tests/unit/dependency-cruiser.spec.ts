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
};

const STAPLES_DOMAIN = "src/features/staples/domain/staple.ts";
const SHARED_DOMAIN = "src/shared/domain/name.ts";
const SHARED_UTILS = "src/shared/utils/x.ts";
const SHARED_COMPONENTS = "src/shared/components/x.ts";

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

async function violations(filePath: string, code: string): Promise<number> {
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
    return (result.output as ICruiseResult).summary.violations.length;
  } finally {
    rmSync(join(dir, filePath));
  }
}

describe("dependency-cruiser による依存の向きの検査", () => {
  it.each([
    [
      "表にない機能の domain（型だけの import）",
      STAPLES_DOMAIN,
      "import type { UserUid } from '@/features/groups/domain/user-uid'",
    ],
    [
      "相対パスでほかの機能へ",
      STAPLES_DOMAIN,
      "import type { UserUid } from '../../groups/domain/user-uid'",
    ],
    [
      "同じ domain から .. で表にない機能へ",
      STAPLES_DOMAIN,
      "import type { UserUid } from './../../groups/domain/user-uid'",
    ],
    [
      "許可する接頭辞から .. で表にない機能へ",
      STAPLES_DOMAIN,
      "import type { UserUid } from '@/features/staples/domain/../../groups/domain/user-uid'",
    ],
    ["外部のパッケージ", STAPLES_DOMAIN, "import { ref } from 'vue'"],
    [
      "shared/domain から features",
      SHARED_DOMAIN,
      "import type { StoreId } from '@/features/stores/domain/store'",
    ],
    [
      "shared/utils から shared/domain",
      SHARED_UTILS,
      "import type { NameError } from '@/shared/domain/name-policy'",
    ],
    [
      "shared のほかのフォルダから .. で features",
      SHARED_COMPONENTS,
      "import type { StoreId } from '@/shared/../features/stores/domain/store'",
    ],
  ])("拒否する：%s", async (_label, filePath, code) => {
    expect(await violations(filePath, code)).toBe(1);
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
  ])("許可する：%s", async (_label, filePath, code) => {
    expect(await violations(filePath, code)).toBe(0);
  });
});
