/*
 * The toast text for an install, shared by Settings → Plugins (its own
 * install button) and AppShell (a `.rnpp` the app was given). Plain text
 * only: names and errors come from a package, so they are never HTML.
 */

/** The fields an install reports: `PluginInstalled` (events) and `InstallOutcome` (command) both fit. */
export interface InstallReport {
  name: string;
  version: string;
  /** The install replaced an older folder of the same plugin. */
  upgraded: boolean;
  /** The replaced version, when its old manifest could be read. */
  previous_version: string | null;
  /** Still on after the install: only for an upgrade of code the user already confirmed. */
  enabled: boolean;
  error: string | null;
}

export interface InstallNotice {
  type: "success" | "destructive";
  message: string;
}

export function installFailedNotice(error: string): InstallNotice {
  return { type: "destructive", message: `Could not install plugin: ${error}` };
}

export function installNotice(report: InstallReport): InstallNotice {
  if (report.error) return installFailedNotice(report.error);
  const version = report.version ? ` ${report.version}` : "";
  const was = report.previous_version ? ` (was ${report.previous_version})` : "";
  const next = report.enabled ? "It is still on." : "Turn it on in Settings → Plugins.";
  // Decided by `upgraded`, not by `previous_version`: an upgrade over an unreadable manifest has no old version to name.
  const verb = report.upgraded ? "Replaced" : "Installed";
  return { type: "success", message: `${verb} "${report.name}"${version}${was}. ${next}` };
}
