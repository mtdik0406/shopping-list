import { defineMain } from "@storybook/vue3-vite/node";
import type { PluginOption } from "vite";

function isPwaPlugin(plugin: PluginOption): boolean {
  return (
    !!plugin && "name" in plugin && plugin.name.startsWith("vite-plugin-pwa")
  );
}

export default defineMain({
  framework: "@storybook/vue3-vite",
  stories: ["../src/**/*.stories.ts"],
  core: { disableTelemetry: true },
  // Service Worker と manifest はアプリのためのもので、Storybook には出力しない。
  viteFinal: (config) => ({
    ...config,
    plugins: config.plugins?.flat().filter((plugin) => !isPwaPlugin(plugin)),
  }),
});
