// @vitest-environment node
import { ESLint } from 'eslint'
import { describe, expect, it } from 'vitest'

const eslint = new ESLint()

// 型情報を使うルールのために、既存のファイルのパスを借りて別の内容を検査する。
async function restrictedImports(filePath: string, code: string): Promise<number> {
  const [result] = await eslint.lintText(code, { filePath })
  expect(result?.messages.filter((m) => m.fatal)).toEqual([])
  return (result?.messages ?? []).filter((m) => m.ruleId === 'no-restricted-imports').length
}

const STAPLES_DOMAIN = 'src/features/staples/domain/staple.ts'
const SHARED_DOMAIN = 'src/shared/domain/name-policy.ts'
const SHARED_UTILS = 'src/shared/utils/result.ts'

describe('ESLint による依存の向きの検査', () => {
  it.each([
    [
      '表にない機能の domain（型だけの import）',
      STAPLES_DOMAIN,
      "import type { UserUid } from '@/features/groups/domain/user-uid'",
    ],
    [
      '相対パスでほかの機能へ',
      STAPLES_DOMAIN,
      "import type { StoreId } from '../../stores/domain/store'",
    ],
    [
      '同じ機能の domain の外',
      STAPLES_DOMAIN,
      "import type { X } from '@/features/staples/application/x'",
    ],
    [
      '同じ domain から .. で表にない機能へ',
      STAPLES_DOMAIN,
      "import type { UserUid } from './../../groups/domain/user-uid'",
    ],
    [
      '許可する接頭辞から .. で表にない機能へ',
      STAPLES_DOMAIN,
      "import type { UserUid } from '@/features/staples/domain/../../groups/domain/user-uid'",
    ],
    ['Vue', STAPLES_DOMAIN, "import { ref } from 'vue'"],
    [
      'shared/domain から features',
      SHARED_DOMAIN,
      "import type { StoreId } from '@/features/stores/domain/store'",
    ],
    [
      'shared/utils から shared/domain',
      SHARED_UTILS,
      "import type { NameError } from '@/shared/domain/name-policy'",
    ],
  ])('拒否する：%s', async (_label, filePath, code) => {
    expect(await restrictedImports(filePath, `${code}\n`)).toBe(1)
  })

  it.each([
    [
      '表にある機能の domain',
      STAPLES_DOMAIN,
      "import type { StoreId } from '@/features/stores/domain/store'",
    ],
    [
      '同じ domain の相対パス',
      STAPLES_DOMAIN,
      "import type { UsualQuantityError } from './usual-quantity'",
    ],
    [
      'shared/domain と shared/utils',
      STAPLES_DOMAIN,
      "import type { NameError } from '@/shared/domain/name-policy'\nimport type { Result } from '@/shared/utils/result'",
    ],
    [
      'shared/domain から shared/utils',
      SHARED_DOMAIN,
      "import type { Result } from '@/shared/utils/result'",
    ],
  ])('許可する：%s', async (_label, filePath, code) => {
    expect(await restrictedImports(filePath, `${code}\n`)).toBe(0)
  })

  // shared/components などにはまだファイルがないので、適用される設定を確かめる。
  it('shared のほかのフォルダから features を拒否する設定がある', async () => {
    const config = (await eslint.calculateConfigForFile('src/shared/components/x.vue')) as {
      rules: Record<string, unknown>
    }
    expect(JSON.stringify(config.rules['no-restricted-imports'])).toContain('features')
  })

  it.each([
    ['@/features/stores/domain/store', true],
    ['../../features/stores/domain/store', true],
    ['@/shared/../features/stores/domain/store', true],
    ['./../features/stores/domain/store', true],
    ['@/shared/domain/name-policy', false],
    ['./features-list', false],
  ])('shared のほかのフォルダの検査：%s を拒否するか %s', async (source, rejected) => {
    const config = (await eslint.calculateConfigForFile('src/shared/components/x.vue')) as {
      rules: Record<string, unknown>
    }
    const [, { patterns }] = config.rules['no-restricted-imports'] as [
      unknown,
      { patterns: { regex: string }[] },
    ]
    expect(patterns.some((p) => new RegExp(p.regex, 'iu').test(source))).toBe(rejected)
  })
})
