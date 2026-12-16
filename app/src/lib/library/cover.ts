/*
 * Notebook covers (`Meta.cover`): a palette key, a picture, a title, a
 * subtitle and an icon; any one of them makes a cover. The file stores the
 * key, never a colour, so a theme maps keys to its own colours. `common`
 * accepts any key of 1-32 lowercase letters; a key that is not in this
 * palette is kept in the file and drawn as no colour.
 */
import { encodeCanvas } from "#lib/util/encode.ts";
import type { CoverPicture, CoverStyle, CropRect, NoteCover } from "#lib/tauri/bindings.ts";
import { coverIcon } from "#lib/library/coverIcons.ts";
import { t } from "#lib/i18n/index.svelte.ts";

export const COVER_COLORS = [
  { key: "red", get name() { return t("library.cover.color.red"); } },
  { key: "peach", get name() { return t("library.cover.color.peach"); } },
  { key: "yellow", get name() { return t("library.cover.color.yellow"); } },
  { key: "green", get name() { return t("library.cover.color.green"); } },
  { key: "teal", get name() { return t("library.cover.color.teal"); } },
  { key: "blue", get name() { return t("library.cover.color.blue"); } },
  { key: "mauve", get name() { return t("library.cover.color.mauve"); } },
  { key: "pink", get name() { return t("library.cover.color.pink"); } },
] as const;

export type CoverColor = (typeof COVER_COLORS)[number]["key"];

/** The palette key `key` names, or null for none or a key this build does not know. */
export function coverColor(key: string | null | undefined): CoverColor | null {
  return COVER_COLORS.find((c) => c.key === key)?.key ?? null;
}

/** Tailwind needs whole class names in the source, so they are spelled out. */
export const COVER_BG: Record<CoverColor, string> = {
  red: "bg-cover-red",
  peach: "bg-cover-peach",
  yellow: "bg-cover-yellow",
  green: "bg-cover-green",
  teal: "bg-cover-teal",
  blue: "bg-cover-blue",
  mauve: "bg-cover-mauve",
  pink: "bg-cover-pink",
};

export const COVER_TEXT: Record<CoverColor, string> = {
  red: "text-cover-red",
  peach: "text-cover-peach",
  yellow: "text-cover-yellow",
  green: "text-cover-green",
  teal: "text-cover-teal",
  blue: "text-cover-blue",
  mauve: "text-cover-mauve",
  pink: "text-cover-pink",
};

/** The parts of a cover, as `NoteCover` has them or a listing names them. */
export interface CoverParts {
  color?: string | null;
  image?: string | null;
  title?: string | null;
  subtitle?: string | null;
  icon?: string | null;
}

/**
 * Whether a notebook is drawn with its cover (a card): any picture or text, or
 * a colour or icon this build knows. An unknown key is drawn as none.
 */
export function hasCover(parts: CoverParts): boolean {
  return !!(parts.image || parts.title || parts.subtitle || coverIcon(parts.icon) || coverColor(parts.color));
}

/**
 * Whether a small tile (a list row, a picker) draws its cover. Such a tile has
 * no room for the text, so only a picture, a known colour or a known icon
 * counts; otherwise it keeps the notebook's first-page preview.
 */
export function hasCoverLook(parts: CoverParts): boolean {
  return !!(parts.image || coverColor(parts.color) || coverIcon(parts.icon));
}

/** Same as `MAX_COVER_BYTES` in `common/src/io/archive.rs`: a save refuses a bigger picture. */
export const MAX_COVER_BYTES = 1024 * 1024;

/** The largest cover picture, in pixels. 3:4 like the card well (`NoteCard`). */
export const COVER_W = 600;
export const COVER_H = 800;

/**
 * Where a cover picture comes from in a `w` x `h` source and how large it is
 * drawn: the largest 3:4 area centred in `crop` (0..1 of the source, or the
 * whole source), scaled down to fit `COVER_W` x `COVER_H` and never up.
 */
export function coverGeometry(
  w: number,
  h: number,
  crop: CropRect | null,
): { sx: number; sy: number; sw: number; sh: number; dw: number; dh: number } {
  const c = crop ?? { x: 0, y: 0, width: 1, height: 1 };
  const rx = c.x * w;
  const ry = c.y * h;
  const rw = c.width * w;
  const rh = c.height * h;
  const aspect = COVER_W / COVER_H;
  let sw = rw;
  let sh = rh;
  if (rw / rh > aspect) sw = rh * aspect;
  else sh = rw / aspect;
  const dw = Math.max(1, Math.round(Math.min(COVER_W, sw)));
  const dh = Math.max(1, Math.round((dw * COVER_H) / COVER_W));
  return { sx: rx + (rw - sw) / 2, sy: ry + (rh - sh) / 2, sw, sh, dw, dh };
}

/** The cover a notebook has after a change; no part set is no cover (`CoverChange::apply` in the Rust command). */
export function coverFor(parts: CoverParts): NoteCover | null {
  const cover: NoteCover = {
    color: parts.color ?? null,
    image: parts.image ?? null,
    title: parts.title ?? null,
    subtitle: parts.subtitle ?? null,
    icon: parts.icon ?? null,
  };
  return Object.values(cover).some((part) => part) ? cover : null;
}

/**
 * The cover dialog's five parts as it edits them: the colour key, the title and
 * subtitle as typed, and the icon key. The keys are kept as stored, so a key
 * this build does not know is sent back unchanged. Text is kept raw until it is saved.
 */
export interface CoverEdit {
  color: string | null;
  title: string;
  subtitle: string;
  icon: string | null;
}

/**
 * The dialog's starting values: the notebook's stored parts. A colour or icon
 * key this build does not have stays in the edit, so Save sends it back unchanged.
 */
export function coverEditFor(file: {
  cover_color?: string | null;
  cover_title?: string | null;
  cover_subtitle?: string | null;
  cover_icon?: string | null;
}): CoverEdit {
  return {
    color: file.cover_color ?? null,
    title: file.cover_title ?? "",
    subtitle: file.cover_subtitle ?? "",
    icon: file.cover_icon ?? null,
  };
}

/**
 * A cover text as it is saved: control characters become spaces (as
 * `normalize_cover_text` makes them in Rust), then it is trimmed, and none when
 * empty. A title equal to the notebook's name (`name`) is none too, so a rename still shows.
 */
export function coverText(text: string, name?: string): string | null {
  const t = text.replace(/\p{Cc}/gu, " ").trim();
  return t === "" || t === name?.trim() ? null : t;
}

/** The style `set_note_cover` takes for the dialog's edit; `name` is the notebook's name. */
export function coverEditStyle(edit: CoverEdit, name: string): CoverStyle {
  return {
    color: edit.color,
    title: coverText(edit.title, name),
    subtitle: coverText(edit.subtitle),
    icon: edit.icon,
  };
}

/**
 * Whether the dialog has anything to save: the style it would save differs from
 * the one it opened with (both through `coverEditStyle`, so a title equal to the
 * notebook's name is no change), or a picture was chosen or removed.
 */
export function coverEditDirty(before: CoverEdit, after: CoverEdit, name: string, pictureChanged: boolean): boolean {
  const a = coverEditStyle(before, name);
  const b = coverEditStyle(after, name);
  return pictureChanged || a.color !== b.color || a.title !== b.title || a.subtitle !== b.subtitle || a.icon !== b.icon;
}

/** The decoded size of a base64 data URL: what the backend's cover cap counts. */
export function dataUrlBytes(url: string): number {
  const b64 = url.slice(url.indexOf(",") + 1);
  const padding = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
  return Math.floor((b64.length * 3) / 4) - padding;
}

/** The encodings a picture is tried in, in order, until one fits: size, then JPEG quality. */
export const COVER_ENCODINGS = [
  { scale: 1, quality: 0.85 },
  { scale: 1, quality: 0.7 },
  { scale: 0.85, quality: 0.7 },
  { scale: 0.7, quality: 0.6 },
  { scale: 0.5, quality: 0.6 },
] as const;

/** Even the smallest encoding of a picture is over `MAX_COVER_BYTES`. */
export class PictureTooLargeError extends Error {}

/**
 * The first encoding of a picture that fits `cap`. `encode` returns a JPEG
 * data URL for one step; the picture is only refused when the last step is
 * still too large.
 */
export async function fitCoverPicture(
  encode: (step: { scale: number; quality: number }) => Promise<string>,
  cap = MAX_COVER_BYTES,
): Promise<string> {
  for (const step of COVER_ENCODINGS) {
    const url = await encode(step);
    if (dataUrlBytes(url) <= cap) return url;
  }
  throw new PictureTooLargeError("The picture is too large for a cover.");
}

/** A notebook open in a tab, as `changeCover` needs it. */
export interface OpenNoteCover {
  /** The tab's cover now. A Keep takes its picture from here. */
  cover: NoteCover | null;
  /** Stores a picture in the tab's session: its asset id, or null if that failed. */
  addPicture: (dataUrl: string) => Promise<string | null>;
  /** Sets the cover in the tab and saves it; false if the save failed. */
  setAndSave: (cover: NoteCover | null) => Promise<boolean>;
  /** Puts `cover` back in the tab, without saving, after a failed save. */
  restore: (cover: NoteCover | null) => void;
}

/**
 * Applies a cover change through the open tab (`open`), or with `closed`
 * (`set_note_cover`) when the notebook is not open. A failure leaves the note
 * as it was: the tab gets its old cover back and the new picture is dropped
 * on the next save.
 */
export async function changeCover(
  change: { style: CoverStyle; picture: CoverPicture },
  open: OpenNoteCover | undefined,
  closed: () => Promise<boolean>,
): Promise<boolean> {
  if (!open) return closed();
  const before = open.cover;
  const { style, picture } = change;
  let image: string | null;
  if (picture.kind === "Keep") image = before?.image ?? null;
  else if (picture.kind === "Remove") image = null;
  else {
    image = await open.addPicture(picture.data_url);
    if (!image) return false;
  }
  if (await open.setAndSave(coverFor({ ...style, image }))) return true;
  open.restore(before);
  return false;
}

/** A picked picture, decoded and ready to crop. */
export interface CoverSource {
  src: string;
  img: HTMLImageElement;
}

/** Reads and decodes a picked file. Throws if this webview cannot open it. */
export async function loadCoverSource(file: Blob): Promise<CoverSource> {
  if (file.type === "image/svg+xml") throw new Error("SVG is not a cover picture");
  const src = await blobToDataUrl(file);
  const img = new Image();
  img.src = src;
  await img.decode();
  if (!(img.naturalWidth > 0 && img.naturalHeight > 0)) throw new Error("The picture has no size");
  return { src, img };
}

/** The part of `source` inside `crop` (null: all of it), as a JPEG data URL that fits the cap. */
export function prepareCoverImage(source: CoverSource, crop: CropRect | null): Promise<string> {
  const g = coverGeometry(source.img.naturalWidth, source.img.naturalHeight, crop);
  return fitCoverPicture(async ({ scale, quality }) => {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(g.dw * scale));
    canvas.height = Math.max(1, Math.round(g.dh * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("No canvas to draw the cover on");
    // A JPEG has no transparency, so a transparent picture is drawn on white.
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(source.img, g.sx, g.sy, g.sw, g.sh, 0, 0, canvas.width, canvas.height);
    return encodeCanvas(canvas, "image/jpeg", quality);
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
