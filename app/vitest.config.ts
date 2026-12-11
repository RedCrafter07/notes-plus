import { defineConfig, configDefaults } from "vitest/config";
import { resolve } from "node:path";
import { svelte, vitePreprocess } from "@sveltejs/vite-plugin-svelte";

// `*.reactive.svelte.test.ts` runs in its own project: Svelte's client build,
// where effects and deriveds run. The other tests run Svelte's server build.
const REACTIVE = "src/**/*.reactive.svelte.test.ts";

const shared = {
  // Compiles `.svelte.ts` modules, so a `*.svelte.test.ts` can use real `$state`.
  plugins: [svelte({ preprocess: vitePreprocess(), configFile: false })],
  resolve: {
    alias: { $lib: resolve(__dirname, "src/lib") },
  },
};

export default defineConfig({
  test: {
    projects: [
      {
        ...shared,
        test: {
          name: "unit",
          environment: "node",
          include: ["src/**/*.test.ts", "scripts/**/*.test.ts"],
          exclude: [...configDefaults.exclude, REACTIVE],
        },
      },
      {
        ...shared,
        resolve: {
          ...shared.resolve,
          conditions: ["browser"],
        },
        ssr: {
          resolve: { conditions: ["browser"], externalConditions: ["browser"] },
        },
        test: {
          name: "reactive",
          environment: resolve(__dirname, "vitest.reactive-env.ts"),
          include: [REACTIVE],
          server: { deps: { inline: ["svelte"] } },
        },
      },
    ],
  },
});
