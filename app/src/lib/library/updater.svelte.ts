import { commands, updater as platformUpdater, type PlatformUpdate } from "#lib/platform/index.ts";
import { t } from "#lib/i18n/index.svelte.ts";
import { saveTab } from "#lib/editor/handleSave.svelte.ts";
import { textEditor } from "#lib/editor/state/textEditor.svelte.ts";
import { mathEditor } from "#lib/editor/state/mathEditor.svelte.ts";
import { jotStore } from "#lib/state/jotStore.svelte.ts";
import { popupManager } from "#lib/state/popupManager.svelte.ts";
import { settingsStore } from "#lib/state/settingsStore.svelte.ts";
import { tabManager } from "#lib/state/tabManager.svelte.ts";
import type { UpdateSupport } from "#lib/tauri/bindings.ts";

export type UpdateStatus =
  | "idle"
  | "checking"
  | "up-to-date"
  | "available"
  | "downloading"
  | "installing"
  | "error";

/*
 * Updates, from the `updater` release on GitHub (its `latest.json`, signed
 * by CI; see release.yml and updater.yml). Only for copies that can replace
 * themselves (`update_support`): the Windows installer and the AppImage.
 *
 * Nothing happens without the user: a check on start only with the
 * `update_checks` setting on (asked once on the home page), and an update is
 * downloaded and installed only from the button in Settings > About, after
 * every open note is saved.
 */
class Updater {
  support = $state<UpdateSupport>();
  status = $state<UpdateStatus>("idle");
  /** The update found by the last check, if any. */
  update = $state.raw<PlatformUpdate>();
  /** Download progress, 0 to 1, or undefined when the size is unknown. */
  progress = $state<number>();
  error = $state<string>();

  get supported() {
    return this.support === "supported";
  }

  /** On start, once settings are loaded. */
  async init() {
    this.support = await commands.updateSupport();
    if (this.supported && settingsStore.store.update_checks === true) await this.check(false);
  }

  /**
   * Asks the update server for a newer version. `manual`: from the button,
   * so the result is reported either way; on start, only a found update is.
   */
  async check(manual: boolean) {
    if (!this.supported || this.status === "checking" || this.status === "downloading") return;
    this.status = "checking";
    this.error = undefined;
    try {
      const update = await platformUpdater.check();
      this.update = update ?? undefined;
      this.status = update ? "available" : "up-to-date";
      if (update && !manual)
        popupManager.add({
          type: "info",
          title: t("settings.updater.available.title"),
          message: t("settings.updater.available.message", { version: update.version }),
        });
    } catch (e) {
      // Offline or the server unreachable: quiet on start, shown on request.
      this.status = manual ? "error" : "idle";
      this.error = String(e);
    }
  }

  /** Saves everything, downloads and installs the update, and restarts. */
  async install() {
    const update = this.update;
    if (!update || this.status === "downloading" || this.status === "installing") return;

    if (!(await saveEverything())) {
      popupManager.add({
        type: "warning",
        title: t("settings.updater.not-installed.title"),
        message: t("settings.updater.not-installed.message"),
      });
      return;
    }

    this.status = "downloading";
    this.progress = 0;
    let total = 0;
    let received = 0;
    try {
      await update.download((event) => {
        if (event.event === "Started") total = event.data.contentLength ?? 0;
        else if (event.event === "Progress") {
          received += event.data.chunkLength;
          this.progress = total ? Math.min(1, received / total) : undefined;
        }
      });
      this.status = "installing";
      // On Windows the installer takes over here and restarts the app.
      await update.install();
      await platformUpdater.relaunch();
    } catch (e) {
      this.status = "error";
      this.error = String(e);
    }
  }
}

/** What quitting does, regardless of the autosave setting: an update closes the app. */
async function saveEverything(): Promise<boolean> {
  mathEditor.commit(true);
  await mathEditor.settled();
  textEditor.commit();
  await jotStore.save();
  await Promise.all(tabManager.tabs.map((t) => t.savePromise).filter(Boolean));
  await Promise.all(tabManager.tabs.filter((t) => t.unsaved).map((t) => saveTab(t, { silent: true })));
  return !tabManager.tabs.some((t) => t.unsaved);
}

export const updater = new Updater();
