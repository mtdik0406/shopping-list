/** Emulator だけで実行するため、`demo-` で始まるプロジェクトでなければ止める。 */
export function assertDemoProject(projectId: string): void {
  if (!projectId.startsWith("demo-")) {
    throw new Error(`demo- で始まるプロジェクトで実行すること: ${projectId}`);
  }
}
