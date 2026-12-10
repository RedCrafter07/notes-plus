# RedNotes Plus

An SVG-based, stylus-first note-taking app built with Tauri 2 + Svelte 5 + Rust.
Primary targets are **Windows** and **Linux** (both must work; Windows is
the daily driver), then Android tablets, maybe phones (see `ROADMAP.md`). The
author uses it for taking notes in class.
Goal: a free, offline, no-subscription alternative to OneNote/Notability.

## Working here (AI assistants)

This file is the one instruction file for every coding assistant on this
repo. Codex and others read `AGENTS.md` directly, Gemini CLI through
`.gemini/settings.json` (`context.fileName`), and Claude Code through
`CLAUDE.md`, which only imports this file. Put nothing else in `CLAUDE.md`
and add no `GEMINI.md`: one file, so the assistants never disagree.

It holds only what every task needs, because every assistant and worker
loads all of it. The details are in the files under "Project docs": read the
ones your task touches, and only those. Do not import them with `@`.

**Before any UI change, read `docs/agents/style.md`** (colours, sizes, buttons, chips,
pen/touch interaction, wording). Copy the closest existing component before
inventing a look, and add any new pattern to `docs/agents/style.md` in the same change.

## Project docs

All in `docs/agents/`. Search a file for its heading and read that part when
you need only one.

| File | Read it when you touch |
| --- | --- |
| `style.md` | Any UI change |
| `tooling.md` | Commands, lint, bindings, driving the app over CDP, smoke tests, CI, the web image |
| `file-format.md` | `NoteData`, `.rnpf`, migrations, saving |
| `attachments.md` | Images, PDF backgrounds, assets |
| `editor.md` | State managers, history, canvas rendering, ink, pointer input, tools |
| `pages.md` | Page formats, sections, layers, rotation, crop, scroll mode |
| `features.md` | Export, import, search, selection, presets, zoom writing box, reordering |
| `app-shell.md` | Shortcuts, quick open, slots, toolbar, settings, notifications, jot notes |
| `windows.md` | Several windows, linked notes, presenter |
| `collaboration.md` | Live sessions, `collab/`, `collab-wasm/` |
| `library.md` | Dashboard files, recent/pinned, notebook menus, version history |
| `plugins.md` | Plugins, `.rnpp` packages, importers, consent |
| `release.md` | Updater, release channels, portable mode |
| `decisions.md` | Framework choices, known issues and tech debt |

### Keeping the docs current

- **These files are the shared memory** for facts about the project. When a
  change adds or alters architecture, a convention, a file format detail or
  a decision, update the matching section in the same commit, written as the
  current state (no change logs).
- A fact goes in the `docs/agents/` file for its area. Only a rule that
  almost any task can break belongs here, in a line or two.

### How to work

**Default workflow (`dev-orchestrator` / `dev-worker`):** Unless the user
explicitly asks to work directly (`"work directly"`, `"no subagents"`,
`"disable orchestrator"`), the main model MUST load
`.agents/skills/dev-orchestrator/SKILL.md` and act as planner, orchestrator
and reviewer. It delegates implementation and verification to worker
subagents (`.agents/skills/dev-worker/SKILL.md`) — **Gemini 4 Hydrogen** when
running on Gemini, **Claude Haiku** when running on Claude — and edits files
itself only for the small changes the skill allows.

1. **Understand first.** Find the code you will change and what calls it.
   Look for an existing helper or component before writing a new one. Check
   APIs in the code or the generated bindings; do not guess.
2. **Small, reviewable changes.** The author writes much of the code and
   reviews yours: one concern per change, following the existing
   structure, no unrelated rewrites, renames or reformatting.
3. **Match the code around you**: names, file layout, short comments in
   plain prose that say why.
4. **Verify** before calling work done: `mise run check`, `cd app && bunx
   vitest run`, `cargo test` for Rust. After changing a Rust type or command,
   regenerate the bindings (`cd app && bun run bindings dev`). Add or
   update tests for pure logic (`*.test.ts` beside the file).
5. **Report honestly**: what changed, what ran and its result, and what
   could not be tested (pen input, several windows and the presenter
   usually need the running app).
6. **Ask only when blocked** on a decision that is the author's to make;
   otherwise take the conventional choice and say so.
7. **Commit only when asked.** Conventional Commits, one concern per
   commit, staged by file, with a body that says why for anything
   non-trivial. Never commit `bindings.ts`, logs or secrets; never skip
   hooks.

## Commands

Task runner is [mise](https://mise.jdx.dev). Package manager is **bun** (not npm).
More in `docs/agents/tooling.md`.

```bash
mise run dev                  # start the desktop app in dev mode
mise run dev-web              # web dev server (builds the wasm first)
mise run check                # rust + frontend checks + project lint
mise run lint                 # project rules only (app/scripts/lint.ts)
cd app && bunx vitest run     # frontend tests, as CI runs them (not `bun test`)
cargo test -p <crate>         # Rust tests of one crate
cd app && bun run bindings dev  # regenerate bindings.ts; never hand-edit it
```

The plugins in `plugins/` are the exception: they test with `bun test`.

## Architecture

Cargo workspace with five crates plus a SvelteKit 3 frontend:

- **`common/`** — the data model and file I/O. UI-independent on purpose; this is
  what makes a future renderer swap cheap. Compiles to `wasm32-unknown-unknown`
  (`Rnpf<R: Read + Seek = File>` with `ruzstd` for reading desktop Zstd entries).
- **`common-wasm/`** — `wasm-bindgen` wrapper over `common/` for the web target
  (`mise run build-wasm` outputs to `app/src/lib/platform/wasm/`, gitignored).
  The web wasm is built with wasm-bindgen only; wasm-opt is off because binaryen
  108 (what Ubuntu and Debian ship) breaks the externref table.
- **`collab/`** — real-time collaboration (`yrs` CRDT, wire protocol, `iroh`
  P2P behind the `iroh-net` feature). See `docs/agents/collaboration.md`.
- **`collab-wasm/`** — its separate, lazy-loaded `wasm-bindgen` wrapper for the web.
- **`app/src-tauri/`** — Tauri commands, settings, window/lifecycle, drag-drop,
  and native `iroh` collaboration runtime (`commands/collab.rs`).
- **`app/src/`** — SvelteKit (static adapter) frontend. There is no
  `svelte.config.js`: the adapter and preprocessor are options of the
  `sveltekit()` plugin in `vite.config.ts`, and `tsconfig.json` extends the
  generated `$app/tsconfig`.

## Invariants

- **Immutability:** blocks, pages and layer lists are never edited in place.
  A change assigns a new object or array, and a changed block gets a new id.
  History, the renderer and the geometry caches all rely on identity.
- **Undo:** note edits run inside `history.begin`/`commit` or `transact`
  (`contentManager.restructure` for pages and sections).
- **Layers:** use `contentManager.activeLayer`, never `state.current_layer`.
  The "pdf" and "pattern" layers hold no blocks and are never active.
- **Hot paths** read `plainBlocks` / `plainBlock`, not the `$state` proxies.
- **Tools** are defined once in `lib/editor/tools/registry.ts`; call them
  through `toolDef(...).handlers`.
- **Platform boundary:** runtime `@tauri-apps/*` and `bindings.ts`
  `commands`/`events` stay inside `app/src/lib/platform/tauri.ts`. Listen per
  window, never with Tauri's global `listen()`.
- **`common/`** stays UI-independent and compiles to wasm.
- **Writes** that replace a note or version file go through
  `io::atomic::atomic_replace`. A format change bumps `CURRENT_VERSION` and
  adds a migration, except the unreleased v11, which holds note links, study tape, formulas and
  the compact ink encoding (`io::ink`) without a version of their own (`docs/agents/file-format.md`).
- **App data paths** come from `util/paths.rs`, never `app.path()` (portable
  mode).
- **Plugins:** never add `store:`, `fs:` or window-creating permissions to
  the `default` capability; the consent design depends on it.
- **Stay on Tauri:** a GPUI rewrite was evaluated and rejected
  (`docs/agents/decisions.md`).

## Red flags in a diff

Check every hit before calling work done.

| Pattern in `git diff` | Needed |
| --- | --- |
| `remove_dir_all`, `remove_file`, `rename`, `fs::write` | Old user data survives failure at every step, with a failure-path test |
| `.blocks =`, `.pages =`, `.layers =` | Covered by `begin`/`commit` or `transact` |
| `current_layer`, `current_page` outside `contentManager` | Use the accessor |
| `addPoint`, `finishStroke`, tool internals outside `tools/` | Go through `toolDef(...).handlers` |
| New `emit`/`listen`, or `await` before `ready()` | Say what must load first and what guarantees the cold-start order |
| Changed shape, density or units of an exported function | Check every caller and what it stores; budget test if persisted |
| `add_filter(`, `title:`, `message:` strings in Rust | `docs/agents/style.md` wording and default-filter order |
| Removed or replaced dependency or helper | Unused package removed, stale comments and docs updated |

## Conventions

- UI follows `docs/agents/style.md`.

- Features with no browser equivalent are gated on `capabilities`
  (`platform/types.ts`), never stubbed into a visible button. Web-only
  behaviour with no desktop twin is gated the same way: `unloadGuard`
  (`editor/unloadGuard.ts`) saves unsaved tabs when the page hides and
  asks before leaving, because the web close request is a no-op.

- Import library code via `#lib/...` **with the file extension**
  (`#lib/tauri/bindings.ts`, `#lib/state/tabManager.svelte.ts`); it is a Node
  subpath import in `package.json`. `$lib` no longer exists in SvelteKit 3.
- `resolve()` takes route ids, which include route groups: home is
  `resolve("/(dashboard)")`, not `resolve("/")`.
- Runes (`$state`, `$state.snapshot`, ...) only in `.svelte` / `.svelte.ts`
  files. In a plain `.ts` file they type-check and build, then throw
  `rune_outside_svelte` at runtime; `src/lib/runes.test.ts` guards this.
- Rendering errors show `ErrorPanel` (a `<svelte:boundary>` in the editor
  layout and the app shell) instead of silently navigating away; other
  uncaught errors and rejected promises show a toast (`AppShell`).
- No `<style>` blocks in components; put shared CSS in `app.css` (Tailwind
  `@theme` / `@layer components`). Component style blocks become virtual CSS
  modules, and a stale webview after a dev-server restart could make Tailwind
  parse a whole `.svelte` file as CSS ("Invalid declaration").
- `specta`/`tauri-specta` are pinned to their current release candidates on
  purpose: newer ones type every `f32` as `number | null`.

- Svelte 5 runes (`$state`, `$derived`, `$effect`, `$props`) — not stores.
- Tailwind v4 with semantic tokens (`bg-base-1`, `text-content-2`, `fill-primary`),
  derived from Catppuccin Mocha. Do not hard-code palette hexes in components.
- Icons come from `@tabler/icons-svelte`.
- Interactive elements use `active:scale-95` / `active:scale-90` for feedback.
- UI that overlays the canvas must carry `data-ui="true"` so `isUIEvent()` in
  `canvasController` ignores it — only needed for elements _inside_ the
  `use:canvasController` element.
- The author writes much of the code and hands parts of the work to AI assistants
  when asked. Keep changes reviewable: one concern per commit, following the
  existing structure, no unrelated rewrites.
