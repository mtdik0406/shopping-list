import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/security-rules/**/*.spec.ts'],
    // すべてのファイルが同じ Emulator のデータを消して作り直すので、並行して実行しない。
    fileParallelism: false,
  },
})
