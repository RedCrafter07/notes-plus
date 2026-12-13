<script lang="ts">
  import { tick } from "svelte";
  import { IconCheck, IconCircleOff, IconCopy, IconNotebook, IconPhoto, IconPhotoX, IconShare } from "@tabler/icons-svelte";
  import {
    libraryDialog,
    moveNotebooks,
    renameFolder,
    renameNotebook,
    saveToLibrary,
    setNotebookCover,
    setNotebookTags,
    shareNotebook,
    shareNotebookViaTicket,
  } from "#lib/library/actions.svelte.ts";
  import {
    COVER_BG,
    COVER_COLORS,
    type CoverEdit,
    type CoverSource,
    PictureTooLargeError,
    COVER_H,
    COVER_W,
    coverEditDirty,
    coverEditFor,
    coverEditStyle,
    hasCover,
    loadCoverSource,
    prepareCoverImage,
  } from "#lib/library/cover.ts";
  import { COVER_ICONS } from "#lib/library/coverIcons.ts";
  import { gridArrowKey } from "#lib/util/gridNav.ts";
  import { pickFiles } from "#lib/editor/import/image.ts";
  import { cropDialog } from "#lib/editor/state/cropDialog.svelte.ts";
  import type { CoverPicture, CropRect } from "#lib/tauri/bindings.ts";
  import NotebookCover from "./NotebookCover.svelte";
  import { qrCodeSvg } from "#lib/collab/qr.ts";
  import { capabilities, commands } from "#lib/platform/index.ts";
  import { popupManager } from "#lib/state/popupManager.svelte.ts";
  import { formatPageRanges, parsePageRanges } from "#lib/editor/import/pageRanges.ts";
  import { sessionAssets } from "#lib/editor/assets.ts";
  import PagePickerGrid from "./PagePickerGrid.svelte";
  import Switch from "./Switch.svelte";
  import { allTags } from "#lib/library/tags.ts";
  import { fsStore } from "#lib/state/fsStore.svelte.ts";
  import TagInput from "./TagInput.svelte";
  import FolderPicker from "./FolderPicker.svelte";
  import Overlay from "./Overlay.svelte";

  /*
   * The dialogs behind the notebook context menu: rename a notebook, move it
   * to a folder, rename a folder, set a cover. Enter confirms, Escape cancels.
   */
  const d = $derived(libraryDialog.current);

  let text = $state("");
  let folder = $state<string | null>(null);
  let tags = $state<string[]>([]);
  let input = $state<HTMLInputElement>();
  let busy = $state(false);
  /* The P2P ticket has its own flag, or its label would show the file share's progress. */
  let busyTicket = $state(false);

  // Cover: the parts as edited, and the picture (`Keep` leaves the notebook's own).
  let coverEdit = $state<CoverEdit>({ color: null, title: "", subtitle: "", icon: null });
  let coverPicture = $state<CoverPicture>({ kind: "Keep" });

  // Share: what the copy leaves out, and which pages it has.
  let strip = $state({ folder: true, tags: true, timestamps: false, bookmarks: false, regions: false, links: true });
  let allPages = $state(true);
  let pickedIds = $state<string[]>([]);
  let rangeDraft = $state<string>();
  let p2pTicket = $state<string | null>(null);
  let p2pCopied = $state(false);
  const p2pQr = $derived(p2pTicket ? qrCodeSvg(p2pTicket) : null);
  const sharePages = $derived(d?.kind === "share" ? d.tab.note.content.pages : []);
  const shareAssets = $derived(d?.kind === "share" ? sessionAssets(d.tab.assets) : undefined);
  const pageCount = $derived(sharePages.length);
  const pickedNumbers = $derived(
    sharePages.flatMap((p, i) => (pickedIds.includes(p.id) ? [i + 1] : [])),
  );
  // The picture the cover shows: the one picked, the notebook's own, or none.
  const coverImage = $derived(
    d?.kind !== "cover"
      ? null
      : coverPicture.kind === "Replace"
        ? coverPicture.data_url
        : coverPicture.kind === "Keep"
          ? (d.file.cover_image ?? null)
          : null,
  );
  // The preview is the cover as Save would store it, so the names and the icon show as typed.
  const coverPreview = $derived(
    d?.kind === "cover" ? { ...coverEditStyle(coverEdit, d.file.title), image: coverImage } : null,
  );
  const coverDirty = $derived(
    d?.kind === "cover" && coverEditDirty(coverEditFor(d.file), coverEdit, d.file.title, coverPicture.kind !== "Keep"),
  );
  const rangeValid = $derived(
    rangeDraft === undefined || rangeDraft.trim() === "" || parsePageRanges(rangeDraft, pageCount) !== null,
  );

  function setPickedIds(next: string[]) {
    rangeDraft = undefined;
    pickedIds = next;
  }

  function typeShareRange(val: string) {
    rangeDraft = val;
    const nums = parsePageRanges(val, pageCount);
    if (nums) pickedIds = nums.map((n) => sharePages[n - 1].id);
    else if (val.trim() === "") pickedIds = [];
  }

  // Prefill when a dialog opens, and select the text so typing replaces it.
  $effect(() => {
    if (!d) return;
    if (d.kind === "rename") text = d.file.title;
    else if (d.kind === "renameFolder") text = d.folder;
    else if (d.kind === "tags") tags = [...d.file.tags];
    else if (d.kind === "saveToLibrary") {
      text = d.tab.note.meta.title;
      folder = d.tab.note.meta.folder;
      tags = [...d.tab.note.meta.tags];
    } else if (d.kind === "cover") {
      coverEdit = coverEditFor(d.file);
      coverPicture = { kind: "Keep" };
    } else if (d.kind === "share") {
      allPages = true;
      rangeDraft = undefined;
      p2pTicket = null;
      p2pCopied = false;
      pickedIds = d.tab.note.content.pages.map((p) => p.id);
    } else folder = d.files[0]?.folder ?? null;
    tick().then(() => input?.select());
  });

  const close = () => (libraryDialog.current = undefined);

  const PICTURE_TYPES = "image/png,image/jpeg,image/webp,image/gif,image/bmp";

  /** Picks a picture and opens the crop on it, locked to the cover's 3:4 shape so the crop is the cover. */
  async function choosePicture() {
    const [file] = await pickFiles(PICTURE_TYPES);
    if (!file) return;
    let source: CoverSource;
    try {
      source = await loadCoverSource(file);
    } catch {
      popupManager.add({ type: "warning", message: `"${file.name}" is not a picture that can be opened.` });
      return;
    }
    cropDialog.open({
      title: "Crop cover",
      src: source.src,
      initial: null,
      aspect: COVER_W / COVER_H,
      onApply: (crop) => {
        void encodePicture(source, crop);
      },
    });
  }

  async function encodePicture(source: CoverSource, crop: CropRect | null) {
    try {
      const data_url = await prepareCoverImage(source, crop);
      if (libraryDialog.current?.kind === "cover") coverPicture = { kind: "Replace", data_url };
    } catch (e) {
      const message =
        e instanceof PictureTooLargeError
          ? "The picture is too large for a cover. Choose a smaller one."
          : "The picture could not be prepared for a cover.";
      popupManager.add({ type: "warning", message });
    }
  }

  async function sendViaTicket() {
    if (!d || d.kind !== "share" || busyTicket) return;
    busyTicket = true;
    try {
      const ids = allPages ? undefined : pickedIds;
      p2pTicket = await shareNotebookViaTicket(d.tab, { ...strip, pages: ids });
    } finally {
      busyTicket = false;
    }
  }

  async function copyP2pTicket() {
    if (!p2pTicket) return;
    const res = await commands.copyText(p2pTicket);
    if (res.status === "ok") {
      p2pCopied = true;
      setTimeout(() => (p2pCopied = false), 1500);
    } else {
      popupManager.add({ type: "destructive", message: `Could not copy ticket: ${res.error}` });
    }
  }

  async function confirm() {
    if (!d || busy) return;
    busy = true;
    try {
      if (d.kind === "rename") await renameNotebook(d.file, text);
      else if (d.kind === "move") await moveNotebooks(d.files, folder);
      else if (d.kind === "tags") await setNotebookTags(d.file, tags);
      else if (d.kind === "cover") {
        // Enter in a text box submits the form too, so it must not save an unchanged cover.
        if (!coverDirty || !(await setNotebookCover(d.file, coverEditStyle(coverEdit, d.file.title), coverPicture))) return;
      } else if (d.kind === "saveToLibrary") {
        if (!(await saveToLibrary(d.tab, { title: text, folder, tags }))) return;
      } else if (d.kind === "share") {
        const ids = allPages ? undefined : pickedIds;
        if (!(await shareNotebook(d.tab, { ...strip, pages: ids }))) return;
      } else {
        const to = text.split("/").map((s) => s.trim()).filter(Boolean).join("/");
        if (to && to !== d.folder) await renameFolder(d.folder, to);
      }
      close();
    } finally {
      busy = false;
    }
  }

  const titles = {
    rename: "Rename notebook",
    move: "Move to folder",
    tags: "Tags",
    cover: "Cover",
    renameFolder: "Rename folder",
    saveToLibrary: "Save to library",
    share: "Share notebook",
  } as const;

  const coverSwatch =
    "w-10 h-10 shrink-0 grid place-items-center rounded-xl hover:bg-overlay/30 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary active:scale-90 transition-all";
  const iconCell =
    "w-11 h-11 grid place-items-center rounded-xl text-content-2 hover:bg-overlay/30 hover:text-content-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary active:scale-90 transition-all";

  const confirmLabel = $derived(
    !d
      ? ""
      : d.kind === "move"
        ? "Move"
        : d.kind === "tags" || d.kind === "cover"
          ? "Save"
          : d.kind === "saveToLibrary"
            ? "Save to library"
            : d.kind === "share"
              ? "Save copy…"
              : "Rename",
  );
  const canConfirm = $derived(
    !d
      ? false
      : d.kind === "share"
        ? allPages || (rangeValid && pickedIds.length > 0)
        : d.kind === "cover"
          ? coverDirty
          : d.kind === "move" || d.kind === "tags" || !!text.trim(),
  );
</script>

<Overlay visible={!!d} closeCb={close} title={d ? titles[d.kind] : ""} minHeight>
  {#if d}
    <form
      class="flex flex-col gap-4"
      onsubmit={(e) => {
        e.preventDefault();
        confirm();
      }}
    >
      {#if d.kind === "saveToLibrary"}
        <p class="text-content-2">
          This notebook is a file outside your library, so it is not on Home
          or in search. A copy goes into your library and this tab continues
          with it; the original file stays where it is.
        </p>
        <input
          bind:this={input}
          bind:value={text}
          class="h-12 px-3 rounded-xl bg-base-3 text-lg focus:outline-none focus:ring-2 focus:ring-primary"
          aria-label="Notebook name"
          autocomplete="off"
        />
        <FolderPicker id="library-folder" bind:value={folder} />
        <TagInput
          id="library-tags"
          {tags}
          suggestions={allTags(fsStore.store.allFiles)}
          onChange={(t) => (tags = t)}
        />
      {:else if d.kind === "share"}
        <p class="text-content-2">
          Saves a copy of <span class="font-semibold text-content-1">{d.tab.note.meta.title}</span> to
          send to someone. It gets its own identity and opens on the first page;
          your notebook is not changed.
        </p>
        <div class="flex flex-col gap-3">
          <Switch id="share-folder" label="Leave out the folder" checked={strip.folder} onChange={(v) => { strip.folder = v; }} />
          <Switch id="share-tags" label="Leave out the tags" checked={strip.tags} onChange={(v) => { strip.tags = v; }} />
          <Switch
            id="share-dates"
            label="Leave out dates"
            description="When the notebook and its pages were created and edited."
            checked={strip.timestamps}
            onChange={(v) => { strip.timestamps = v; }}
          />
          <Switch id="share-bookmarks" label="Leave out bookmarks" checked={strip.bookmarks} onChange={(v) => { strip.bookmarks = v; }} />
          <Switch id="share-regions" label="Leave out export regions" checked={strip.regions} onChange={(v) => { strip.regions = v; }} />
          <Switch
            id="share-links"
            label="Leave out links to other notebooks"
            description="Links to your other notebooks, with their titles. Links within this notebook stay."
            checked={strip.links}
            onChange={(v) => { strip.links = v; }}
          />
          <Switch
            id="share-all-pages"
            label="All {pageCount} pages"
            description="Off: share only some pages, with only their images."
            checked={allPages}
            onChange={(v) => { allPages = v; }}
          />
          {#if !allPages && pageCount > 1}
            <div class="flex flex-col gap-3">
              <div class="flex flex-row gap-2">
                <input
                  value={rangeDraft ?? formatPageRanges(pickedNumbers)}
                  oninput={(e) => typeShareRange(e.currentTarget.value)}
                  onblur={() => {
                    if (rangeValid) rangeDraft = undefined;
                  }}
                  class={[
                    "flex-1 min-w-0 h-11 px-3 rounded-xl bg-base-3 focus:outline-none focus:ring-2",
                    rangeValid ? "focus:ring-primary" : "ring-2 ring-destructive",
                  ]}
                  placeholder="e.g. 1-3, 7"
                  aria-label="Pages to share"
                  aria-invalid={!rangeValid}
                  autocomplete="off"
                />
                <button
                  type="button"
                  class="h-11 px-3 rounded-xl border-2 border-content-1/10 text-content-2 hover:text-content-1 hover:bg-overlay/30 font-semibold active:scale-95 transition-all"
                  onclick={() => setPickedIds(sharePages.map((p) => p.id))}
                >
                  All
                </button>
                <button
                  type="button"
                  class="h-11 px-3 rounded-xl border-2 border-content-1/10 text-content-2 hover:text-content-1 hover:bg-overlay/30 font-semibold active:scale-95 transition-all"
                  onclick={() => setPickedIds([])}
                >
                  None
                </button>
              </div>
              <div class="max-h-72 overflow-y-auto p-3 rounded-xl bg-base-1/60 border border-content-1/10">
                <PagePickerGrid
                  pages={sharePages}
                  selected={pickedIds}
                  onChange={setPickedIds}
                  assets={shareAssets}
                  compact
                />
              </div>
            </div>
          {/if}
          {#if p2pTicket}
            <div class="flex flex-col gap-3 p-3 rounded-xl bg-base-2 border border-content-1/10">
              <span class="text-sm font-semibold">Peer-to-peer share ticket</span>
              {#if p2pQr}
                <div class="mx-auto w-44 h-44 rounded-xl overflow-hidden bg-white p-2">
                  <!-- eslint-disable-next-line svelte/no-at-html-tags -->
                  {@html p2pQr}
                </div>
              {/if}
              <div class="flex flex-row gap-2 items-center">
                <input
                  type="text"
                  readonly
                  value={p2pTicket}
                  aria-label="Peer-to-peer share ticket"
                  class="flex-1 min-w-0 h-10 px-3 rounded-xl bg-base-1 text-xs font-mono text-content-2 border border-content-1/10"
                />
                <button
                  type="button"
                  class="h-10 px-3 flex flex-row items-center gap-1.5 rounded-xl bg-primary text-base-1 text-sm font-semibold active:scale-95 transition-all"
                  onclick={copyP2pTicket}
                >
                  {#if p2pCopied}<IconCheck size={16} /> Copied{:else}<IconCopy size={16} /> Copy{/if}
                </button>
              </div>
            </div>
          {/if}
        </div>
      {:else if d.kind === "move"}
        <p class="text-content-2">
          {#if d.files.length === 1}
            Where should <span class="font-semibold text-content-1">{d.files[0].title}</span> go?
          {:else}
            Where should these <span class="font-semibold text-content-1">{d.files.length} notebooks</span> go?
          {/if}
        </p>
        <FolderPicker id="move-folder" bind:value={folder} />
      {:else if d.kind === "tags"}
        <p class="text-content-2">
          Tags for <span class="font-semibold text-content-1">{d.file.title}</span>, to find and
          filter it on the dashboard and in search (Ctrl+K).
        </p>
        <TagInput
          id="notebook-tags"
          {tags}
          suggestions={allTags(fsStore.store.allFiles)}
          onChange={(t) => (tags = t)}
        />
      {:else if d.kind === "cover"}
        <p class="text-content-2">
          Shown in your library for <span class="font-semibold text-content-1">{d.file.title}</span>:
          a colour, a picture, a title, a subtitle or an icon. Leave them all empty for no cover.
        </p>
        <div class="flex flex-col sm:flex-row gap-4">
        <div class="mx-auto sm:mx-0 self-center sm:self-start w-36 shrink-0 aspect-[3/4] relative overflow-hidden rounded-lg bg-base-3 shadow-sm">
          {#if coverPreview && hasCover(coverPreview)}
            <NotebookCover
              color={coverPreview.color}
              image={coverPreview.image}
              title={coverPreview.title ?? d.file.title}
              subtitle={coverPreview.subtitle}
              icon={coverPreview.icon}
            />
          {:else}
            <div class="absolute inset-0 grid place-items-center text-content-3">
              <IconNotebook size={40} />
            </div>
          {/if}
        </div>
        <div class="flex-1 min-w-0 flex flex-col gap-4">
        <div class="flex flex-col gap-2">
          <span class="text-sm font-semibold text-content-2">Colour</span>
          <div class="flex flex-row flex-wrap gap-1" role="group" aria-label="Colour">
            <button
              type="button"
              class={coverSwatch}
              aria-label="No colour"
              title="No colour"
              aria-pressed={coverEdit.color === null}
              onclick={() => (coverEdit.color = null)}
            >
              <span
                class={[
                  "grid place-items-center rounded-full border border-content-1/30 text-content-2 transition-all",
                  coverEdit.color === null ? "w-7 h-7 ring-2 ring-primary ring-offset-2 ring-offset-base-1" : "w-6 h-6",
                ]}
              >
                <IconCircleOff size={14} />
              </span>
            </button>
            {#each COVER_COLORS as c (c.key)}
              {@const active = coverEdit.color === c.key}
              <button
                type="button"
                class={coverSwatch}
                aria-label={c.name}
                title={c.name}
                aria-pressed={active}
                onclick={() => (coverEdit.color = c.key)}
              >
                <span
                  class={[
                    "rounded-full border border-content-1/30 transition-all",
                    COVER_BG[c.key],
                    active ? "w-7 h-7 ring-2 ring-primary ring-offset-2 ring-offset-base-1" : "w-6 h-6",
                  ]}
                ></span>
              </button>
            {/each}
          </div>
        </div>
        <div class="flex flex-col gap-2">
          <span class="text-sm font-semibold text-content-2">Picture</span>
          <div class="flex flex-row flex-wrap gap-2">
            <button
              type="button"
              class="h-10 px-3 flex flex-row items-center gap-2 rounded-xl text-content-2 hover:bg-overlay/30 hover:text-content-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary active:scale-95 transition-all"
              onclick={choosePicture}
            >
              <IconPhoto size={18} /> Choose picture…
            </button>
            {#if coverImage}
              <button
                type="button"
                class="h-10 px-3 flex flex-row items-center gap-2 rounded-xl text-content-2 hover:text-destructive hover:bg-destructive/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary active:scale-95 transition-all"
                onclick={() => (coverPicture = { kind: "Remove" })}
              >
                <IconPhotoX size={18} /> Remove picture
              </button>
            {/if}
          </div>
        </div>
          <label class="flex flex-col gap-2">
            <span class="text-sm font-semibold text-content-2">Title</span>
            <input
              bind:value={coverEdit.title}
              placeholder={d.file.title}
              maxlength={80}
              class="h-11 px-3 rounded-xl bg-base-3 focus:outline-none focus:ring-2 focus:ring-primary"
              autocomplete="off"
            />
          </label>
          <label class="flex flex-col gap-2">
            <span class="text-sm font-semibold text-content-2">Subtitle</span>
            <input
              bind:value={coverEdit.subtitle}
              placeholder="Semester 3"
              maxlength={80}
              class="h-11 px-3 rounded-xl bg-base-3 focus:outline-none focus:ring-2 focus:ring-primary"
              autocomplete="off"
            />
          </label>
        </div>
        </div>
        <div class="flex flex-col gap-2">
          <span class="text-sm font-semibold text-content-2">Icon</span>
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div
            class="grid grid-cols-[repeat(auto-fill,2.75rem)] gap-1 max-h-48 overflow-y-auto touch-pan-y p-1"
            onkeydown={gridArrowKey}
          >
            <button
              type="button"
              data-cell
              class={iconCell}
              aria-label="No icon"
              title="No icon"
              aria-pressed={coverEdit.icon === null}
              onclick={() => (coverEdit.icon = null)}
            >
              <IconCircleOff size={20} />
            </button>
            {#each COVER_ICONS as ci (ci.key)}
              {@const Glyph = ci.icon}
              {@const active = coverEdit.icon === ci.key}
              <button
                type="button"
                data-cell
                class={[iconCell, active && "bg-primary/15 text-primary"]}
                aria-label={ci.name}
                title={ci.name}
                aria-pressed={active}
                onclick={() => (coverEdit.icon = ci.key)}
              >
                <Glyph size={22} />
              </button>
            {/each}
          </div>
        </div>
      {:else}
        {#if d.kind === "renameFolder"}
          <p class="text-content-2">
            Every notebook in this folder moves along. Use slashes to nest it,
            like <span class="font-mono">Uni/Physics</span>.
          </p>
        {/if}
        <input
          bind:this={input}
          bind:value={text}
          class="h-12 px-3 rounded-xl bg-base-3 text-lg focus:outline-none focus:ring-2 focus:ring-primary"
          aria-label={d.kind === "rename" ? "Notebook name" : "Folder path"}
          autocomplete="off"
        />
      {/if}
      <!-- Stays at the bottom of the scrolling dialog, so a long one (cover, share) shows its buttons. -->
      <div class="sticky -bottom-4 z-10 -mx-4 -mb-4 px-4 py-3 flex flex-row justify-end gap-2 flex-wrap bg-base-1 border-t border-content-1/10">
        <button
          type="button"
          class="h-11 px-4 rounded-xl text-content-2 hover:bg-overlay/30 active:scale-95 transition-all"
          onclick={close}
        >
          Cancel
        </button>
        {#if d.kind === "share" && capabilities.collab}
          <button
            type="button"
            disabled={busyTicket || !canConfirm}
            class="h-11 px-4 flex flex-row gap-2 items-center rounded-xl border-2 border-primary text-primary hover:bg-primary hover:text-base-1 font-semibold active:scale-95 transition-all disabled:opacity-40 disabled:pointer-events-none"
            onclick={sendViaTicket}
          >
            <IconShare size={18} />
            {busyTicket ? "Preparing…" : "Send via P2P ticket"}
          </button>
        {/if}
        <button
          type="submit"
          disabled={busy || !canConfirm}
          class="h-11 px-4 flex flex-row gap-2 items-center rounded-xl border-2 border-success text-success hover:bg-success hover:text-success-content font-semibold active:scale-95 transition-all disabled:opacity-40 disabled:pointer-events-none"
        >
          <IconCheck size={20} />
          {confirmLabel}
        </button>
      </div>
    </form>
  {/if}
</Overlay>
