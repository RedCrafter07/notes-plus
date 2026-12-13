// Tauri doesn't have a Node.js server to do proper SSR
// so we use adapter-static with a fallback to index.html to put the site in SPA mode
// See: https://svelte.dev/docs/kit/single-page-apps
// See: https://v2.tauri.app/start/frontend/sveltekit/ for more info
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import adapter from "@sveltejs/adapter-static";

import { vitePreprocess } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";
import { sveltekit } from "@sveltejs/kit/vite";
import tailwindcss from "@tailwindcss/vite";

const host = process.env.TAURI_DEV_HOST;

/**
 * The commit being built, `-dirty` with uncommitted changes (`lib/buildInfo.ts`).
 * A build without `.git`, such as the Docker one, passes it in `RNP_COMMIT`.
 */
function commit(): string {
  if (process.env.RNP_COMMIT) return process.env.RNP_COMMIT.slice(0, 7);
  const git = (args: string) => execSync(`git ${args}`, { encoding: "utf8" }).trim();
  try {
    return git("rev-parse --short HEAD") + (git("status --porcelain") ? "-dirty" : "");
  } catch {
    return "unknown";
  }
}

const pkg = JSON.parse(readFileSync(resolve(import.meta.dirname, "package.json"), "utf8")) as {
  version: string;
};

// The web target swaps `platform/impl.ts` for `web.ts`. Import specifiers may
// omit the extension, and absolute ids use the OS's separators, so match all forms.
const webImpl = resolve(import.meta.dirname, "src/lib/platform/web.ts");
const platformImpl = /^(#lib\/platform\/impl(\.ts)?|.*[\\/]src[\\/]lib[\\/]platform[\\/]impl(\.ts)?)$/;

// https://vite.dev/config/
export default defineConfig(async ({ command }) => ({
  plugins: [
    sveltekit({
      preprocess: vitePreprocess(),
      adapter: adapter({ fallback: "index.html" }),
      // Only the web build of the app: in `vite dev` a worker would serve stale modules.
      serviceWorker:
        process.env.TARGET === "web" && command === "build"
          ? { register: true }
          : { register: false },
    }),
    tailwindcss()
  ],

  define: {
    __COMMIT__: JSON.stringify(commit()),
    __APP_VERSION__: JSON.stringify(pkg.version),
  },

  resolve: {
    alias:
      process.env.TARGET === "web"
        ? [{ find: platformImpl, replacement: webImpl }]
        : undefined,
  },

  // Module workers (the MathJax typesetter); their chunks are ES modules.
  worker: { format: "es" as const },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
}));
