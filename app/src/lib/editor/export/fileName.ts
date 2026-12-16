/*
 * The file name of an export, built from a template such as
 * "{notebook} - {page}". Pure, so the rules are tested apart from the app:
 * `export.ts` names the files with it, and the export page previews them.
 */

/** The longest name (without its extension) an export writes. */
export const MAX_NAME_LENGTH = 120;

/** What exports were always named: the notebook's name. */
export const DEFAULT_NAME_TEMPLATE = "{notebook}";

export interface NameContext {
  notebook: string;
  /** The page (or region) a file is of. `{page}` is empty without one. */
  page?: string;
  /** The day as `YYYY-MM-DD`, see `isoDate`. */
  date: string;
  /** The name when nothing else is left (default "Untitled"). */
  untitled?: string;
}

/** Splits a template at its tokens: odd indices of the split are the token names. */
const TOKEN = /\{(notebook|page|date)\}/;

/** A separator left beside a token that came out empty ("Notes - {page}" without a page). */
const SEPARATOR_END = /\s*[-–—·|,_]+\s*$/;
const SEPARATOR_START = /^\s*[-–—·|,_]+\s*/;

/** Whether the template names the page, so each file of a multi-file export gets its own. */
export function templateHasPage(template: string): boolean {
  return template.includes("{page}");
}

/** The day as `YYYY-MM-DD` in local time, the form `{date}` takes. */
export function isoDate(d: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/**
 * Text made safe as a file name on Windows and Linux: control characters
 * and `\ / : * ? " < > |` out, whitespace collapsed, dots and spaces off
 * the ends (Windows drops trailing ones), and capped in length. Characters
 * are counted by code point, so an emoji is never split.
 */
export function cleanName(text: string): string {
  const cleaned = text
    .replace(/\p{Cc}+/gu, " ")
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, " ")
    .replace(/^[\s.]+|[\s.]+$/g, "");
  return Array.from(cleaned).slice(0, MAX_NAME_LENGTH).join("").replace(/[\s.]+$/, "");
}

/**
 * The name for one template, without an extension. Tokens are filled in
 * first and the result cleaned, so a value (a notebook called "{page}") is
 * never read as a token. Other text stays. A token with nothing to fill
 * takes its separator with it, so "Notes - {page}" is "Notes". If nothing is
 * left, the notebook's name is used, then "Untitled".
 */
export function exportFileName(template: string, ctx: NameContext): string {
  // Even indices are the text between tokens, odd ones the token names.
  const parts = template.split(TOKEN).map((part, i) => (i % 2 === 0 ? part : cleanName(tokenValue(part, ctx))));
  for (let i = 1; i < parts.length; i += 2) {
    if (parts[i] !== "") continue;
    if (SEPARATOR_END.test(parts[i - 1])) parts[i - 1] = parts[i - 1].replace(SEPARATOR_END, "");
    else parts[i + 1] = parts[i + 1].replace(SEPARATOR_START, "");
  }
  return cleanName(parts.join("")) || cleanName(ctx.notebook) || cleanName(ctx.untitled ?? "Untitled");
}

function tokenValue(token: string, ctx: NameContext): string {
  if (token === "notebook") return ctx.notebook;
  if (token === "page") return ctx.page ?? "";
  return ctx.date;
}

/**
 * The names (without extensions) of the files one export writes, one per
 * page. A single file takes the page's name. Several files get a two-digit
 * number so they sort: with `{page}` in the template the number leads the
 * name ("01 - Notebook - Page A"); without it the page's name follows
 * the number after the notebook's name ("Notebook - 01 Page A"), as exports
 * always were named. `pages` is empty for a single file with no page.
 */
export function exportStems(template: string, ctx: Omit<NameContext, "page">, pages: string[]): string[] {
  const names: (string | undefined)[] = pages.length > 0 ? pages : [undefined];
  if (names.length === 1) return [exportFileName(template, { ...ctx, page: names[0] })];
  const perPage = templateHasPage(template);
  return names.map((page, i) => {
    const number = String(i + 1).padStart(2, "0");
    return perPage
      ? `${number} - ${exportFileName(template, { ...ctx, page })}`
      : `${exportFileName(template, ctx)} - ${number} ${cleanName(page ?? "")}`;
  });
}
