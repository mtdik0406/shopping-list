// 依存の向き（docs/development.md「リポジトリ推奨構成」）を import の書き方で検査する。
// 許可する参照先だけを並べ、それ以外の import をすべて拒否する。型だけの import も対象にする。
// import() と require() は検査しない。
// 接頭辞だけで判定するので、`..` を含むパスは正規化せずにすべて拒否する。

/** domain を持つ機能と、表で参照してよいほかの機能。 */
const DOMAIN_REFERENCES = {
  auth: [],
  groups: [],
  invitations: ['groups'],
  stores: [],
  staples: ['stores'],
  'shopping-lists': ['stores', 'groups'],
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function allowOnly(prefixes, message) {
  const alternatives = ['\\./', ...prefixes.map(escape)].join('|')
  return [
    'error',
    {
      patterns: [
        {
          regex: `^(?!(?:${alternatives}))|(?:^|/)\\.\\.(?:/|$)`,
          message: `${message}\`..\` を含むパスは使いません。`,
        },
      ],
    },
  ]
}

const SHARED_PURE = ['@/shared/domain/', '@/shared/utils/']

export const boundaries = [
  {
    name: 'app/boundaries/shared-utils',
    files: ['src/shared/utils/**/*.ts'],
    rules: {
      'no-restricted-imports': allowOnly(
        ['@/shared/utils/'],
        'shared/utils から参照してよいのは shared/utils だけです。',
      ),
    },
  },
  {
    name: 'app/boundaries/shared-domain',
    files: ['src/shared/domain/**/*.ts'],
    rules: {
      'no-restricted-imports': allowOnly(
        SHARED_PURE,
        'shared/domain から参照してよいのは shared/domain と shared/utils だけです。',
      ),
    },
  },
  {
    name: 'app/boundaries/shared-others',
    files: ['src/shared/**/*.{ts,vue}'],
    ignores: ['src/shared/utils/**', 'src/shared/domain/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^[@.].*/features(?:/|$)',
              message: 'shared から features は参照しません。',
            },
          ],
        },
      ],
    },
  },
  ...Object.entries(DOMAIN_REFERENCES).map(([feature, targets]) => ({
    name: `app/boundaries/${feature}-domain`,
    files: [`src/features/${feature}/domain/**/*.ts`],
    rules: {
      'no-restricted-imports': allowOnly(
        [feature, ...targets].map((f) => `@/features/${f}/domain/`).concat(SHARED_PURE),
        `features/${feature}/domain から参照してよいのは、同じ domain、${
          targets.length ? targets.map((t) => `features/${t}/domain、`).join('') : ''
        }shared/domain、shared/utils だけです。`,
      ),
    },
  })),
]
