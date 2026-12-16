import { lassoManager } from "#lib/editor/state/lassoManager.svelte.ts";
import { t } from "#lib/i18n/index.svelte.ts";
import { capabilities, commands, shell } from "#lib/platform/index.ts";
import { contentManager } from "#lib/state/contentManager.svelte.ts";
import { popupManager } from "#lib/state/popupManager.svelte.ts";
import { settingsStore } from "#lib/state/settingsStore.svelte.ts";
import { tabManager } from "#lib/state/tabManager.svelte.ts";
import type { Page } from "#lib/tauri/bindings.ts";
import { boundsFromRect, type ContentBounds } from "#lib/util/canvasBounds.ts";
import { snapshotNote } from "../plain.svelte";
import { assetDataUrl, type Assets } from "../assets";
import { usedAssets } from "../blocks";
import { pageDateLabel } from "../pageDate";
import { pageArea, renderArea } from "../render/page";
import { loadMath, mathSourcesOfPage } from "../render/math";
import { areaToSvg } from "../render/svg";
import { exportedFilesMessage } from "./exportMessage";
import { buildVectorPdf, type VectorPdfPage } from "./pdfWriter";
import { buildVectorPdfPage } from "./vectorPdf";
import { base64ToBytes, bytesToBase64, embedInPng, embedInSvg } from "./embed";
import { nominalSize, regionBounds } from "./regions";
import { CSS_PX_PER_UNIT, UNITS_PER_INCH } from "../pageFormats";
import { isDarkPaper } from "../inkColor";
import { resolveBackground, type BackgroundOptions, type ResolvedBackground } from "../render/background";
import { embeddedNote, type EmbedJob, type EmbedOptions } from "./embedNote";
import { DEFAULT_NAME_TEMPLATE, exportStems, isoDate } from "./fileName";
import type { PrivacyOptions } from "#lib/library/share.ts";

export type ExportMode = "pages" | "selection" | "regions";
export type ExportFormat = "pdf" | "png" | "jpg" | "svg";

/** What one output page/file is made of. */
export interface ExportJob {
  name: string;
  page: Page;
  /** The part of the page to render, in content units. */
  area: ContentBounds;
  /** Output size at 1x, in content units (`UNITS_PER_INCH`). */
  size: { width: number; height: number };
  /** Only these blocks (selection export). */
  only?: Set<string>;
}

/** For "pages": every page, the open one, or the pages with these ids. */
export type PageChoice = "all" | "current" | string[];

export interface ExportOptions {
  mode: ExportMode;
  pages: PageChoice;
  format: ExportFormat;
  /** Pixels per CSS pixel (96 per inch) for PNG/JPG. */
  scale: number;
  /** What is drawn behind the ink: the page's paper, white, a colour, or nothing. */
  background: BackgroundOptions;
  /**
   * Draw the tape covered over the content. Off leaves it out, so the notes
   * read as if revealed. The embedded notebook always keeps the tape.
   */
  keepTape?: boolean;
  /** Embed editable `.rnpf` data of what was exported (PDF, PNG, SVG only). */
  embed?: boolean;
  /** What the embedded copy leaves out; the share dialog's defaults (links to other notebooks). */
  embedOptions?: PrivacyOptions;
  /** Keep the notebook's cover in the embedded copy. Off unless chosen: the picture is large. */
  embedCover?: boolean;
  /** The file name template (see `fileName.ts`); the notebook's name when left out. */
  nameTemplate?: string;
}

/**
 * The background a page is exported on in this format. PDF and JPEG have no
 * transparency, so "transparent" is white there.
 */
export function exportBackground(o: Pick<ExportOptions, "background" | "format">, page: Page): ResolvedBackground {
  return resolveBackground(o.background, page.background_color, o.format === "pdf" || o.format === "jpg");
}

const UNITS_TO_PT = 72 / UNITS_PER_INCH;
const SELECTION_MARGIN = 16;

/*
 * `filter` is the save dialog's file type name, so it is a getter: it reads the
 * language when used, not when this module loads. Labels are format names.
 */
export const FORMAT_INFO: Record<ExportFormat, { label: string; filter: string; mime: string }> = {
  pdf: { label: "PDF", get filter() { return t("exporting.file.filter.pdf"); }, mime: "application/pdf" },
  png: { label: "PNG", get filter() { return t("exporting.file.filter.png"); }, mime: "image/png" },
  jpg: { label: "JPG", get filter() { return t("exporting.file.filter.jpg"); }, mime: "image/jpeg" },
  svg: { label: "SVG", get filter() { return t("exporting.file.filter.svg"); }, mime: "image/svg+xml" },
};

/** Turns the chosen mode into a list of things to render. */
export function planJobs(opts: Pick<ExportOptions, "mode" | "pages">): ExportJob[] {
  const pages = contentManager.pages;

  switch (opts.mode) {
    case "pages": {
      const choice = opts.pages;
      const indices =
        choice === "all"
          ? pages.map((_, i) => i)
          : choice === "current"
            ? [contentManager.currentPage]
            : pages.flatMap((p, i) => (choice.includes(p.id) ? [i] : []));
      return indices.flatMap((i) => {
        const area = pageArea(pages[i]);
        return area
          ? [{ name: pages[i].name, page: pages[i], area, size: { width: area.width, height: area.height } }]
          : [];
      });
    }
    case "selection": {
      const b = lassoManager.boundingBox;
      if (!lassoManager.selection || !b || b.width === 0) return [];
      const m = SELECTION_MARGIN;
      const area = boundsFromRect(b.x - m, b.y - m, b.width + 2 * m, b.height + 2 * m);
      return [
        {
          name: t("exporting.mode.selection"),
          page: contentManager.page,
          area,
          size: { width: area.width, height: area.height },
          only: new Set(lassoManager.selectedIds),
        },
      ];
    }
    case "regions":
      // Export order: page order, then each page's own region order.
      return pages.flatMap((page) =>
        page.regions.map((r) => ({
          name: r.name,
          page,
          area: regionBounds(r),
          size: nominalSize(r),
        })),
      );
  }
}

/*
 * Pages picked elsewhere (the page overview's selection, a section) for the
 * export page to start with. Handed over in memory: the export page takes
 * them once when it opens.
 */
let requestedPages: string[] | undefined;

/** Opens the export page with these pages picked. */
export function exportPages(ids: string[]) {
  requestedPages = ids;
}

/** The pages `exportPages` asked for, once. */
export function takeRequestedPages(): string[] | undefined {
  const ids = requestedPages;
  requestedPages = undefined;
  return ids;
}

function toBase64(bytes: Uint8Array) {
  return bytesToBase64(bytes);
}

/**
 * Packs the notebook an export embeds (see `embeddedNote`) into `.rnpf`
 * bytes via the backend.
 */
async function packEmbeddedRnpf(jobs: EmbedJob[], o: ExportOptions): Promise<{ base64: string; bytes: Uint8Array } | null> {
  const tab = tabManager.tab;
  if (!tab || jobs.length === 0) return null;
  const embed: EmbedOptions = {
    // Only the paper mode carries the imported PDF of selected pages.
    includePaper: o.background.mode === "paper",
    privacy: o.embedOptions ?? { timestamps: false, bookmarks: false, regions: false, links: true },
    cover: o.embedCover ?? false,
  };
  const now = String(Math.floor(Date.now() / 1000));
  const trimmed = embeddedNote(snapshotNote(tab.note), jobs, embed, now);

  const b64 = await commands.packNoteBytes(tab.assets, trimmed);
  if (!b64) return null;
  return { base64: b64, bytes: base64ToBytes(b64) };
}

async function canvasBytes(canvas: HTMLCanvasElement, type: string, quality?: number) {
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, type, quality));
  if (!blob) throw new Error(t("exporting.error.encode"));
  return new Uint8Array(await blob.arrayBuffer());
}

/**
 * The file names (without extensions) an export of these jobs writes, from
 * the template. PDF is one file, named by its first page.
 */
export function exportNames(template: string, jobs: ExportJob[], format: ExportFormat): string[] {
  const pages = (format === "pdf" ? jobs.slice(0, 1) : jobs).map((job) => job.name);
  return exportStems(
    template,
    { notebook: contentManager.title, date: isoDate(new Date()), untitled: t("exporting.file.untitled") },
    pages,
  );
}

/**
 * The page's attachments as data URLs, so an SVG file stands on its own
 * (inside the app they are `rnasset:` URLs, meaningless anywhere else).
 */
async function embeddedAssets(page: Page): Promise<Assets> {
  const urls = contentManager.assets;
  const data = new Map<string, string>();
  await Promise.all(
    [...usedAssets([page])].map(async (id) => {
      const url = await assetDataUrl(urls(id));
      if (url) data.set(id, url);
    }),
  );
  return (id) => data.get(id);
}

/** Maximum pixel dimension for raster export so huge infinite pages don't fail canvas allocation. */
const MAX_RASTER_PX = 8192;

async function raster(job: ExportJob, o: ExportOptions) {
  let width = job.size.width * o.scale * CSS_PX_PER_UNIT;
  let height = job.size.height * o.scale * CSS_PX_PER_UNIT;
  const maxDim = Math.max(width, height);
  if (maxDim > MAX_RASTER_PX) {
    const k = MAX_RASTER_PX / maxDim;
    width *= k;
    height *= k;
  }
  return renderArea(job.page, contentManager.assets, job.area, {
    width,
    height,
    background: exportBackground(o, job.page),
    tapes: o.keepTape ? "cover" : "omit",
  });
}

/**
 * Renders and saves. PDF is always one file (one page per job); images are
 * one file per job, written into a chosen folder when there are several.
 * Returns whether anything was written.
 */
export async function runExport(o: ExportOptions): Promise<boolean> {
  const jobs = planJobs(o);
  if (jobs.length === 0) {
    popupManager.add({ type: "warning", message: t("exporting.toast.nothing") });
    return false;
  }

  const ext = o.format;
  const info = FORMAT_INFO[ext];
  const stems = exportNames(o.nameTemplate ?? DEFAULT_NAME_TEMPLATE, jobs, ext);

  if (ext === "pdf") {
    const base = stems[0];
    const pages: VectorPdfPage[] = [];
    for (const job of jobs) {
      const dateLabel = settingsStore.store.page_dates ? pageDateLabel(job.page) : undefined;
      pages.push(
        await buildVectorPdfPage(job.page, contentManager.assets, job.area, {
          background: exportBackground(o, job.page),
          only: job.only,
          dateLabel,
          tapes: o.keepTape,
          widthPt: job.size.width * UNITS_TO_PT,
          heightPt: job.size.height * UNITS_TO_PT,
        }),
      );
    }
    const embedded = o.embed ? await packEmbeddedRnpf(jobs, o) : null;
    const pdfBytes = buildVectorPdf(
      pages,
      embedded ? { name: `${base}.rnpf`, bytes: embedded.bytes } : undefined,
    );
    return done(await commands.exportFile(toBase64(pdfBytes), `${base}.pdf`, info.filter, ext));
  }

  const files: { name: string; data_base64: string }[] = [];
  for (const [i, job] of jobs.entries()) {
    let bytes: Uint8Array;
    if (ext === "svg") {
      const assets = await embeddedAssets(job.page);
      await loadMath(mathSourcesOfPage(job.page));
      const dateLabel = settingsStore.store.page_dates ? pageDateLabel(job.page) : undefined;
      let svg = areaToSvg(job.page, assets, job.area, {
        background: exportBackground(o, job.page),
        only: job.only,
        // Sized in CSS pixels, so it has its real size when printed.
        size: { width: job.size.width * CSS_PX_PER_UNIT, height: job.size.height * CSS_PX_PER_UNIT },
        dateLabel,
        tapes: o.keepTape,
      });
      if (o.embed) {
        const embedded = await packEmbeddedRnpf([job], o);
        if (embedded) svg = embedInSvg(svg, embedded.base64);
      }
      bytes = new TextEncoder().encode(svg);
    } else {
      const canvas = await raster(job, o);
      if (!canvas) continue;
      bytes = await canvasBytes(canvas, info.mime, ext === "jpg" ? 0.92 : undefined);
      if (ext === "png" && o.embed) {
        const embedded = await packEmbeddedRnpf([job], o);
        if (embedded) bytes = embedInPng(bytes, embedded.bytes);
      }
    }
    files.push({ name: `${stems[i]}.${ext}`, data_base64: toBase64(bytes) });
  }

  if (files.length === 1)
    return done(await commands.exportFile(files[0].data_base64, files[0].name, info.filter, ext));
  return done(await commands.exportFiles(files), files.length);
}

/** Whether `copyExport` can copy these options: one image, not a PDF. */
export function canCopy(o: Pick<ExportOptions, "mode" | "pages" | "format">): boolean {
  return o.format !== "pdf" && planJobs(o).length === 1;
}

/**
 * Copies a single-image export to the clipboard instead of saving it: a
 * bitmap for PNG and JPG (always as PNG, which every app pastes), the
 * markup for SVG. Returns whether it was copied.
 */
export async function copyExport(o: ExportOptions): Promise<boolean> {
  const jobs = planJobs(o);
  if (jobs.length !== 1 || o.format === "pdf") {
    popupManager.add({ type: "warning", message: t("exporting.toast.single-image") });
    return false;
  }
  const job = jobs[0];
  let result;
  if (o.format === "svg") {
    await loadMath(mathSourcesOfPage(job.page));
    const svg = areaToSvg(job.page, await embeddedAssets(job.page), job.area, {
      background: exportBackground(o, job.page),
      only: job.only,
      size: { width: job.size.width * CSS_PX_PER_UNIT, height: job.size.height * CSS_PX_PER_UNIT },
      dateLabel: settingsStore.store.page_dates ? pageDateLabel(job.page) : undefined,
      tapes: o.keepTape,
    });
    result = await commands.copyText(svg);
  } else {
    const canvas = await raster(job, o);
    if (!canvas) return false;
    result = await commands.copyImage(toBase64(await canvasBytes(canvas, "image/png")));
  }
  if (result.status === "error") {
    popupManager.add({ type: "destructive", message: result.error });
    return false;
  }
  popupManager.add({
    type: "success",
    message: o.format === "svg" ? t("exporting.toast.svg-copied") : t("exporting.toast.image-copied"),
  });
  return true;
}

/**
 * The lasso menu's "Copy as image": the selection as a PNG, on white (or
 * on its paper, for dark paper, whose ink is lightened to suit it), at
 * twice the size for sharp text when pasted.
 */
export function copySelectionImage() {
  const dark = isDarkPaper(contentManager.page.background_color);
  // "jpg" only makes the background opaque white; the clipboard gets a PNG.
  return copyExport({
    mode: "selection",
    pages: "current",
    format: dark ? "png" : "jpg",
    scale: 2,
    background: dark ? { mode: "paper", pattern: true } : { mode: "white", pattern: false },
  });
}

/** `path` is the (first) file written; several files are named by their folder. */
function done(path: string | null, count = 1) {
  if (path)
    popupManager.add({
      type: "success",
      message:
        count > 1
          ? exportedFilesMessage(count, path)
          : t("exporting.toast.exported", { path }),
      action: capabilities.revealInFolder
        ? {
            label: t("exporting.toast.reveal"),
            onClick: async () => {
              try {
                await shell.revealItemInDir(path);
              } catch (e) {
                popupManager.add({ type: "destructive", message: t("exporting.toast.reveal-failed", { error: String(e) }) });
              }
            },
          }
        : undefined,
    });
  return !!path;
}
