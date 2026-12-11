/// <reference no-default-lib="true"/>
/// <reference lib="esnext" />
/// <reference lib="webworker" />
/// <reference types="@sveltejs/kit" />

import { assets, immutable } from "$app/manifest";
import { version } from "$app/env";
import mathWorker from "./lib/editor/math/math.worker.ts?worker&url";

const sw = self as unknown as ServiceWorkerGlobalScope;
const PREFIX = "rednotes-plus-";
const CACHE = `${PREFIX}${version}`;
/** Every route is the same single-page shell, so navigations share this one entry. */
const SHELL = new URL("./", sw.registration.scope).href;
// `$app/manifest` lists `{ path }` objects relative to the base path, which is this
// worker's scope. (`$app/paths` does not export `base` in SvelteKit 3.)
const ASSETS = [
  ...[...immutable, ...assets].map((entry) => new URL(entry.path.replace(/^\/+/, ""), sw.registration.scope).href),
  // The formula engine's worker chunk, which `$app/manifest` does not list. Vite resolves its URL against this
  // worker's own location, so it is already absolute and must not be mapped onto the scope a second time.
  new URL(mathWorker, sw.location.href).href,
];
const ASSET_SET = new Set(ASSETS.map((href) => new URL(href).pathname));

sw.addEventListener("install", (event) => {
  // No `skipWaiting()`: a tab that is still open loads its lazy chunks and WASM
  // from this worker's cache, so the new version waits until no tab uses the old one.
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll([...ASSETS, SHELL])));
});

sw.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        // Only this app's caches: the origin may hold others.
        Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))),
      )
      .then(() => sw.clients.claim()),
  );
});

sw.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== sw.location.origin) return;
  if (url.protocol !== "http:" && url.protocol !== "https:") return;

  const navigation = request.mode === "navigate";

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);

      // Immutable build & static assets (JS, CSS, fonts, WASM): cache-first.
      if (ASSET_SET.has(url.pathname)) {
        const cached = await cache.match(url.href);
        if (cached) return cached;
      }

      try {
        const response = await fetch(request);
        if (response.status === 200 && response.type === "basic") {
          if (navigation) {
            // Keep the shell fresh, but do not store one copy per /edit/<id>.
            event.waitUntil(cache.put(SHELL, response.clone()));
          } else {
            event.waitUntil(cache.put(request, response.clone()));
          }
        }
        return response;
      } catch {
        if (navigation) {
          const shell = await cache.match(SHELL);
          if (shell) return shell;
        } else {
          const cached = await cache.match(request);
          if (cached) return cached;
        }
        return new Response("Offline", { status: 503, statusText: "Offline" });
      }
    })(),
  );
});
