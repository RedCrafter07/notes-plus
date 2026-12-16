import { popupManager } from "#lib/state/popupManager.svelte.ts";
import { openPdf, type PdfSource } from "./pdf.svelte";
import { t } from "#lib/i18n/index.svelte.ts";

/** The PDF import dialog: open while a source is loaded. */
class PdfImport {
  source = $state<PdfSource>();
  loading = $state(false);

  async start(file: File) {
    if (this.loading) return;
    await this.close();
    this.loading = true;
    try {
      this.source = await openPdf(file);
    } catch (e) {
      console.error(e);
      popupManager.add({
        type: "destructive",
        message: t("pages.import.pdf-not-opened", { name: file.name }),
      });
    } finally {
      this.loading = false;
    }
  }

  async close() {
    const s = this.source;
    this.source = undefined;
    await s?.close();
  }
}

export const pdfImport = new PdfImport();

export const isPdf = (f: File) => f.type === "application/pdf" || /\.pdf$/i.test(f.name);
