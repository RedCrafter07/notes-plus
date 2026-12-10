import { defineConfig } from "vitest/config";
import { resolve } from "node:path";
import { svelte, vitePreprocess } from "@sveltejs/vite-plugin-svelte";

export default defineConfig({
  // Compiles `.svelte.ts` modules, so a `*.svelte.test.ts` can use real `$state`.
  plugins: [svelte({ preprocess: vitePreprocess(), configFile: false })],
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "scripts/**/*.test.ts"],
  },
  resolve: {
    alias: { $lib: resolve(__dirname, "src/lib") },
  },
});
