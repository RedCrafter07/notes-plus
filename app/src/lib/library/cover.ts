/*
 * Notebook covers (`Meta.cover`): a palette key and/or a picture. The file
 * stores the key, never a colour, so a theme maps keys to its own colours.
 * `common` accepts any key of 1-32 lowercase letters; a key that is not in
 * this palette is kept in the file and drawn as no colour.
 */
import type { CropRect } from "#lib/tauri/bindings.ts";

export const COVER_COLORS = [
  { key: "red", name: "Red" },
  { key: "peach", name: "Peach" },
  { key: "yellow", name: "Yellow" },
  { key: "green", name: "Green" },
  { key: "teal", name: "Teal" },
  { key: "blue", name: "Blue" },
  { key: "mauve", name: "Mauve" },
  { key: "pink", name: "Pink" },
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

/** Whether a notebook is drawn with its cover: a picture, or a colour this build knows. */
export function hasCover(color: string | null | undefined, image: string | null | undefined): boolean {
  return !!image || coverColor(color) !== null;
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
