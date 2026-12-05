import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'

export default defineConfig({
  root: fileURLToPath(new URL('./tests/e2e/poc-01/client', import.meta.url)),
  // オフラインの試験では SDK の接続失敗の警告が大量に出て、試験の結果が読みにくくなる。
  server: { forwardConsole: false },
})
