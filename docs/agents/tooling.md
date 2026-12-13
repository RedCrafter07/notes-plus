# Tooling

Commands, project lint, bindings, driving the running app, smoke tests, CI and the web image.

## Commands

Task runner is [mise](https://mise.jdx.dev). Package manager is **bun** (not npm).

```bash
mise run dev            # alias: d   -- start in dev mode (cd app && bun tauri dev)
mise run build-wasm     #              -- build common-wasm & collab-wasm bindings (dev)
mise run dev-web        # alias: dw    -- build wasm + start the web dev server (TARGET=web bun run dev)
mise run build-web      #              -- release wasm + production static web PWA build (app/build/)
mise run build          # alias: b   -- production build
mise run check          # alias: c   -- rust + frontend checks + project lint
mise run check-rust     # alias: crs -- cargo check + clippy, every workspace crate
mise run check-frontend # alias: cfr -- svelte-check
mise run lint           # alias: l   -- project rules (app/scripts/lint.ts)
mise run smoke          #              -- smoke tests against the running dev app (see below)
cd app && bunx vitest run  # frontend tests, as CI runs them
cd app && bun run licenses  # regenerate src/lib/licenses/licenses.json (run after any dependency change)
mise run bump alpha     # version in package.json, tauri.conf.json, every crate's Cargo.toml, Cargo.lock
                        # (alpha|beta|rc|patch|minor|major or an exact x.y.z[-pre.N])
```

`app/vitest.config.ts` has two projects. `*.reactive.svelte.test.ts` runs in
Svelte's client build (`vitest.reactive-env.ts`), where `$derived` and
`$effect` run, so a test of a reactive read goes there; every other test runs
Svelte's server build, where effects do not run.

`bun test` runs Bun's own test runner, not vitest; it happens to pass the
same tests, but CI uses vitest, so use `bunx vitest run` (`bun run test`
starts vitest in watch mode in a terminal). The plugins in `plugins/` are
the exception: they test with `bun test`.

**Project lint** (`app/scripts/lint.ts`, rules in `lintRules.ts`, tested)
checks what svelte-check and clippy cannot: icon-only buttons need `title`
and `aria-label` (docs/agents/style.md), layers are never indexed with
`state.current_layer` outside `contentManager` (use `activeLayer`),
runtime `@tauri-apps/*` and `bindings.ts` `commands`/`events` imports stay
inside `app/src/lib/platform/tauri.ts` (callers use `#lib/platform/index.ts`,
swapped to `web.ts` at build time when `TARGET=web`), every event
`collect_events!` lists in Rust has a wrapper in `platform/tauri.ts` (an event
without one is never heard, and nothing fails), and no
dependency in `package.json` goes unused. A rule that a review keeps
finding by hand belongs here; add its test beside the others.

**Regenerating TypeScript bindings:** `app/src/lib/tauri/bindings.ts` is generated
by specta and kept out of git. Dev builds export it on every start; a
production build runs `prebuild`. Manually:

```bash
cd app && bun run bindings       # release profile, as `tauri build` compiles it
cd app && bun run bindings dev   # debug profile (CI, quick local runs)
```

Both run the `export_bindings` example (`app/scripts/bindings.ts`). The
release variant uses the same profile and `tauri/custom-protocol` feature as
`tauri build`, so the two share every compiled dependency; the old
`cargo test` export built the whole tree a second time in the debug profile.
Never hand-edit `bindings.ts`. Change the Rust type, then regenerate.

**Driving the running app** (Windows): start the dev build with WebView2
remote debugging, `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS="--remote-debugging-port=9333" bun tauri dev`
(from `app/`), then speak the Chrome DevTools Protocol to the targets
listed at `http://127.0.0.1:9333/json`: `Runtime.evaluate` to click
buttons by `aria-label`, read state or call
`window.__TAURI_INTERNALS__.invoke(...)`, `Page.captureScreenshot`, and
`Input.dispatchMouseEvent` for real pointer drags. Notes:

- Every window is its own target (`/`, `/edit/<id>`, `/present`,
  `/plugin-consent`); pick by URL, not the first in the list.
- Screenshots are in device pixels; input coordinates are CSS pixels.
- `import()` of a module from CDP gives the app's own instance only with
  the exact URL the app loaded (see `performance.getEntriesByType("resource")`),
  e.g. `/src/lib/state/popupManager.svelte.ts`.
- Attaching replays earlier console messages, so old errors show again.
- Changing a Rust file, a capability or `tauri.conf.json` rebuilds and
  restarts the app; the first page load after a start may be blank while
  Vite bundles dependencies (reload).
- It works on the real library: use a new notebook and close it unedited.

**Smoke tests** (`app/scripts/smoke/`, `mise run smoke`) drive the running
dev app this way with real pointer input: `zoomStrip.ts` (strip strokes
undo, other tools do not draw, auto-advance only in the tint) and
`editing.ts` (pen, highlighter, shapes, eraser, lasso, pages, undo/redo).
Both fail on any `[history]` warning. They work in a new notebook marked
unfiled, so autosave never writes it, and close it; drags are placed on
the page (`onPage`) and refused if they would start on a bar. `cdp.ts` is
the small CDP client to build more on. They need the app running with
remote debugging, so CI does not run them.

**Tab bar smoke test** (`app/scripts/smoke/topbar.ts`, `mise run smoke-topbar`) sets
six widths with `Emulation.setDeviceMetricsOverride` and checks the bar at each:
the active tab stays in view, every action shows once (inline or in More
actions), the strip keeps its minimum, and the unread badge sits where the bell
is. It has the same portable-build guard as `features.ts`, and it clears the
emulation and the notification centre when it ends.

**Feature smoke test** (`app/scripts/smoke/features.ts`, `mise run smoke-features`)
covers study tape, formulas and links on one connection. It refuses to run
unless the app is the portable build (`rednotes-plus.exe` under
`temp/measure/target/debug`, with its WebView2 profile in that `data/`), so
it never writes the real library. It saves its new notebooks into that
portable `data/` folder and checks the real library's folder before and
after. The first formula typeset makes Vite optimise its dependencies and
reload the page once; run the script again in that case. Clipboard steps use
synthetic `ClipboardEvent`s with a `DataTransfer`, not the system clipboard.

**CI** (`.github/workflows/`): `ci.yml` runs clippy (`-D warnings`), the Rust
and frontend tests and svelte-check on Windows and Ubuntu for every push to
`main` and every PR. `release.yml` builds the installers on a `v*` tag and
attaches them to a draft release. Commits follow Conventional Commits.

**Web image** (`Dockerfile`, `docker/web-server/`): `docker build -t rednotes-plus-web .`
builds the web PWA (the `build-web` steps, without mise) and packs it with a
stdlib Go server into a distroless `nonroot` image with no shell. The context
has no `.git`, so the commit shown in the app comes from
`--build-arg RNP_COMMIT=$(git rev-parse --short HEAD)` (CI passes it; without
it the build says "unknown"). Run it with
`docker run --rm -p 8080:8080 --read-only --cap-drop ALL --security-opt no-new-privileges:true rednotes-plus-web`.
It serves the web build only: collaboration is off there, per `capabilities`.
A service worker needs HTTPS or localhost, so production use needs a
TLS-terminating reverse proxy in front. The Go tests run during the image build.
