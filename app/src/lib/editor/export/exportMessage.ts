import { t } from "#lib/i18n/index.svelte.ts";

/**
 * The toast after several files were exported. `path` is the first file written:
 * a desktop export names its folder, a web download is a bare file name.
 */
export function exportedFilesMessage(count: number, path: string): string {
  const folder = path.replace(/[\\/][^\\/]*$/, "");
  return folder === path
    ? t("exporting.toast.files", { n: count })
    : t("exporting.toast.files-to", { n: count, folder });
}
