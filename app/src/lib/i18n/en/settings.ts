import type { Message } from "../messages.ts";

/** English strings of one area; see `../en.ts`. */
export const settings = {
  "settings.language.label": "Language",
  "settings.language.system": "System",
  "settings.language.en": "English",
  "settings.language.de": "Deutsch",

  // The page: heading, category names (also the section headings), search.
  "settings.title": "Settings",
  "settings.nav.label": "Settings categories",
  "settings.search.placeholder": "Search settings…",
  "settings.search.label": "Search settings",
  "settings.search.clear": "Clear search",
  "settings.search.none": "No settings match “{query}”.",
  "settings.category.general": "General",
  "settings.category.pen": "Pen and touch",
  "settings.category.editing": "Editing",
  "settings.category.pages": "Pages",
  "settings.category.saving": "Saving",
  "settings.category.window": "Window",
  "settings.category.presenting": "Presenting",
  "settings.category.collaboration": "Collaboration",
  "settings.category.plugins": "Plugins",
  "settings.category.about": "About",

  "settings.option.off": "Off",
  "settings.option.light": "Light",
  "settings.option.strong": "Strong",

  "settings.pen.stylus.label": "Stylus tool switching",
  "settings.pen.stylus.description":
    "The eraser end of your stylus erases while it touches the page, and the side button does what you choose below. The tip always uses the tool chosen in the toolbar. Turn this off if your stylus has no such buttons, or if it switches unintentionally.",
  "settings.pen.side-button": "Side button",
  "settings.pen.side-button.lasso": "Lasso",
  "settings.pen.side-button.lasso.hint": "Switches to the lasso, which stays until nothing is selected.",
  "settings.pen.side-button.eraser": "Eraser while held",
  "settings.pen.side-button.eraser.hint": "Erases while you hold it; lifting the pen brings your tool back.",
  "settings.pen.side-button.highlighter": "Highlighter while held",
  "settings.pen.side-button.highlighter.hint": "Highlights with the highlighter's colour and width while you hold it.",
  "settings.pen.double.label": "Side button double-press",
  "settings.pen.double.hint": "Double-press while hovering, or hold the side button and double-tap the screen.",
  "settings.pen.double.last-tool": "Last tool",
  "settings.pen.double.last-tool.hint": "Flips between your current and previous tool.",
  "settings.pen.double.two-tools": "Two tools",
  "settings.pen.double.two-tools.hint": "Swaps between the two tools you pick below, such as pen and lasso.",
  "settings.pen.double.cycle": "Cycle presets",
  "settings.pen.double.cycle.hint": "Steps through your saved pen presets.",
  "settings.pen.double.undo": "Undo",
  "settings.pen.double.undo.hint": "Undoes the last edit.",
  "settings.pen.double.focus": "Hide toolbars",
  "settings.pen.double.focus.hint": "Hides or shows the tab bar and toolbars.",
  "settings.pen.double.off": "Off",
  "settings.pen.double.off.hint": "Double-pressing the side button does nothing.",
  "settings.pen.two-tools.first": "First tool",
  "settings.pen.two-tools.second": "Second tool",
  "settings.pen.two-tools.same": "Pick two different tools; until then a double-press does nothing.",
  "settings.pen.two-tools.swap":
    "A double-press switches from the first tool to the second, and from any other tool to the first.",
  "settings.pen.pressure.label": "Pen pressure",
  "settings.pen.pressure.description":
    "How much pressing harder widens the pen's line. Applies to new strokes; what you have written keeps its look. The highlighter always draws an even line.",
  "settings.pen.pressure.preview": "Preview: a line drawn light, then firm, then light",
  "settings.pen.touch.label": "Draw with a finger",
  "settings.pen.touch.description":
    "One finger draws, erases or selects with the current tool, as the pen does; two fingers move and zoom the page. For touch screens without a stylus. Also the hand button in the toolbar.",
  "settings.pen.shift.label": "Shift swaps scroll axes",
  "settings.pen.shift.description":
    "Hold Shift while scrolling to move the canvas sideways instead of up and down, and vice versa. Turn this off if your system already swaps the axes itself — otherwise the two cancel each other out.",

  "settings.editing.transform-anywhere.label": "Move selections from anywhere",
  "settings.editing.transform-anywhere.description":
    "With something selected, drag anywhere on the page to move it, and use two fingers to scale and rotate it instead of the view. A tap outside the selection still deselects. Text and images stay upright when rotated.",
  "settings.editing.shape-snap.label": "Hold to draw shapes",
  "settings.editing.shape-snap.description":
    "Draw a line, rectangle, triangle, circle or ellipse and keep the pen still at the end: it turns into a clean shape. A line's end then follows the pen until you lift it. Small strokes, like handwriting, never change.",
  "settings.editing.ruler-grid.label": "Ruler follows the grid",
  "settings.editing.ruler-grid.description":
    "On grid and dot paper, the ruler counts grid boxes instead of centimetres and snaps onto the grid lines when level or upright, so lines drawn along it lie on the grid. On other paper it measures in centimetres.",
  "settings.editing.attachments-layer.label": "Put attachments on their own layer",
  "settings.editing.attachments-layer.description":
    'Inserted images and PDF pages placed onto a page go onto a dedicated "Attachments" layer below the Background pattern layer instead of the active layer, so ruling can sit above them and ink stays separate.',

  "settings.pages.last-page.label": "New pages copy the current page",
  "settings.pages.last-page.description":
    "A new page gets the size, paper and colour of the page you are on. Turn this off to always start from a blank A4 page.",
  "settings.pages.dates.label": "Show the date on pages",
  "settings.pages.dates.description":
    "Writes the day and time each page was added in its top right margin, to date your lectures. Also in exports, thumbnails and the presenter view. You can edit or set any page's date in Page setup.",
  "settings.pages.dark.label": "Dark pages",
  "settings.pages.dark.description":
    "Shows light pages dark while you work, e.g. in a dim lecture hall: white paper turns dark grey, imported PDF pages are inverted, and dark ink is shown light. Your notes keep their colours: exports, thumbnails and the presenter view are unchanged. Ink that is hard to read on dark paper is always shown lighter.",
  "settings.pages.rail.label": "Page switcher bar",
  "settings.pages.rail.description":
    "A bar along one side of the editor with a tick for each page: hover, drag or tap it to change page. Pick the hand you write with, so the bar sits on the edge that hand does not rest on.",
  "settings.pages.rail.aria": "Page switcher bar",
  "settings.pages.rail.off": "Off",
  "settings.pages.rail.off.hint":
    "No page bar. Change pages with the page counter, the page overview or by scrolling.",
  "settings.pages.rail.left": "Left hand",
  "settings.pages.rail.left.hint":
    "On the right edge. Moves to the left when the toolbar is docked on the right.",
  "settings.pages.rail.right": "Right hand",
  "settings.pages.rail.right.hint":
    "On the left edge. Moves to the right when the toolbar is docked on the left.",

  "settings.saving.autosave.label": "Save automatically",
  "settings.saving.autosave.description":
    "Saves open notes a moment after you stop writing. New notes are saved into your notebooks folder. Turn this off to save only with Ctrl+S or the save button on the tab.",
  "settings.saving.prompt-external.label": "Offer to save external notebooks to the library",
  "settings.saving.prompt-external.description":
    "When you open a .rnpf file from outside your library (e.g. Downloads, drag and drop, or Open with), open the “Save to library…” dialog right away. Off: show a banner in the editor instead.",
  "settings.saving.versions.label": "Keep earlier versions",
  "settings.saving.versions.description":
    "Saves periodic backups of a note before overwriting it, so you can restore an earlier copy from Version history.",
  "settings.saving.retention.label": "Keep versions for",
  "settings.saving.retention.days": { one: "{n} day", other: "{n} days" },
  "settings.saving.retention.year": "1 year",
  "settings.saving.retention.forever": "Forever",
  "settings.saving.retention.hint":
    "Thinned to hourly after an hour and daily after a day, within a per-note size budget.",
  "settings.saving.folder.label": "Notebooks folder",
  "settings.saving.folder.description":
    "Where your library notebooks are stored. Switching folders does not move or delete existing files.",
  "settings.saving.folder.description-web":
    "Store notebooks in a folder on your device instead of browser storage. Switching folders does not move or delete existing files.",
  "settings.saving.folder.default": "Default",
  "settings.saving.folder.needs-permission":
    "Your browser requires permission again after reloading to access this folder.",
  "settings.saving.folder.insecure":
    "Folder access requires HTTPS or localhost; notebooks are stored in browser storage.",
  "settings.saving.folder.unsupported":
    "This browser does not support folder access; notebooks are stored in browser storage.",
  "settings.saving.folder.grant": "Grant access",
  "settings.saving.folder.choose": "Choose folder…",
  "settings.saving.folder.reset": "Use default",
  "settings.saving.folder.open": "Open folder",
  "settings.saving.folder.set": "Notebooks folder set to {label}.",
  "settings.saving.folder.connected": "Connected to {label}.",
  "settings.saving.folder.reset-done": "Switched back to the default notebooks folder.",
  "settings.saving.folder.reset-web": "Switched back to browser storage.",
  "settings.saving.folder.open-failed": "Could not open the folder: {error}",

  "settings.window.system-title-bar.label": "Use the system title bar",
  "settings.window.system-title-bar.description":
    "Show your operating system's title bar above the tabs instead of putting the window buttons into the tab bar. Useful with tiling window managers, or if moving and resizing the window misbehaves.",
  "settings.window.restart":
    "Restart RedNotes Plus to apply this. On Linux the title bar can only be chosen when the window opens.",

  "settings.presenting.fullscreen.label": "Full screen on a second display",
  "settings.presenting.fullscreen.description":
    "Presenter mode (F5) fills your second display. Turn this off to open it as a maximized window there instead, e.g. to keep the taskbar. Without a second display it always opens as a window behind the editor.",

  "settings.collab.name.label": "Display name",
  "settings.collab.name.placeholder": "Guest",
  "settings.collab.relay.label": "Relay URL (optional)",
  "settings.collab.relay.placeholder": "Default (n0 public relays)",
  "settings.collab.relay.hint":
    "Leave empty to use n0's public relays. Enter a self-hosted iroh-relay URL for school or private networks.",
  "settings.collab.relay.invalid": "Enter a valid http:// or https:// relay URL.",

  "settings.about.tagline": "A free, offline, stylus-first notes app.",
  "settings.about.version": "Version",
  "settings.about.commit": "Commit",
  "settings.about.build": "Build",
  "settings.about.commit-unknown": "unknown",
  "settings.about.commit-link": "Show this commit on GitHub",
  "settings.about.build.dev": "Development",
  "settings.about.build.release": "Release",
  "settings.about.build.portable": "Release (portable)",
  "settings.about.debug": "Copy debug info",
  "settings.about.debug.title": "Version, commit, system and webview, for a bug report",
  "settings.about.copied": "Copied",
  "settings.about.source": "Source code",
  "settings.about.licences": "Third-party licences",
  "settings.about.updates": "Updates",
  "settings.about.updates.unsupported.dev": "Development builds do not update themselves.",
  "settings.about.updates.unsupported.package":
    "This copy was installed with your system's package manager (.deb or .rpm), which also updates it.",
  "settings.about.updates.unsupported.portable":
    "Portable copies do not update themselves. Download a newer release and replace the app file.",
  "settings.about.updates.unsupported.other": "Updates are not available on this platform yet.",
  "settings.about.updates.auto.label": "Check for updates automatically",
  "settings.about.updates.auto.description":
    "Looks for a new version each time the app starts and tells you when there is one. Nothing is downloaded until you choose to install it. Off: the app never contacts the internet by itself.",
  "settings.about.update.available": "Version {version} is available",
  "settings.about.update.notes": "What's new",
  "settings.about.update.install": "Install and restart",
  "settings.about.update.saved": "Your open notes are saved first.",
  "settings.about.update.progress": "Update download",
  "settings.about.update.downloading": "Downloading…",
  "settings.about.update.installing": "Installing, the app restarts in a moment…",
  "settings.about.update.check": "Check for updates",
  "settings.about.update.latest": "You have the latest version.",
  "settings.about.update.error": "Could not reach the update server. Are you online?",
  "settings.about.update.privacy":
    "A check is one request for a small file on GitHub, which sees your IP address and the app version, like any download. No account, notes or other data are sent.",

  "settings.licences.title": "Third-party licences",
  "settings.licences.search": "Search by name or licence",
  "settings.licences.count": { one: "{n} package", other: "{n} packages" },
  "settings.licences.count-of": "{shown} of {total} packages",
  "settings.licences.loading": "Loading…",
  "settings.licences.no-licence": "No licence id",
  "settings.licences.authors": "Authors",
  "settings.licences.repository": "Repository",
  "settings.licences.no-file": "This package ships no licence file.",
  "settings.licences.none-match": "No package matches.",

  "settings.plugins.warning":
    "A plugin runs inside RedNotes Plus with the same access as the app: it can read, change and delete your notebooks. Only enable plugins from people you trust. Plugins are always off until you turn them on here and confirm.",
  "settings.plugins.safe-mode.before": "Started in safe mode (",
  "settings.plugins.safe-mode.after": "): no plugins are loaded. Restart normally to load the enabled ones.",
  "settings.plugins.install": "Install plugin (.rnpp)…",
  "settings.plugins.install.title": "Install a .rnpp plugin package",
  "settings.plugins.open-folder": "Open plugins folder",
  "settings.plugins.open-folder.title": "Each plugin is a folder with a manifest.json",
  "settings.plugins.refresh": "Refresh",
  "settings.plugins.refresh.title": "Look for added or changed plugins",
  "settings.plugins.double-click": "You can also double-click a .rnpp file or drop it on the window.",
  "settings.plugins.none": "No plugins installed.",
  "settings.plugins.by": "By {author}",
  "settings.plugins.status.error": "Error",
  "settings.plugins.status.on": "On",
  "settings.plugins.status.off": "Off",
  "settings.plugins.enabled": "Enabled",
  "settings.plugins.details": "Details",
  "settings.plugins.uninstall": "Uninstall…",
  "settings.plugins.id": "ID",
  "settings.plugins.data": "Data",
  "settings.plugins.files": "Files",
  "settings.plugins.files-opened": "Files it opens",
  "settings.plugins.loading": "Loading…",
  "settings.plugins.unknown": "Unknown",
  "settings.plugins.adds": "Adds",
  "settings.plugins.commands": "Commands",
  "settings.plugins.sidebar": "Sidebar",
  "settings.plugins.toolbar": "Toolbar",
  "settings.plugins.importers": "Importers",
  "settings.plugins.none-adds": "None",
  "settings.plugins.turn-on-to-see": "Turn the plugin on to see what it adds.",
  "settings.plugins.clear-data": "Clear data…",
  "settings.plugins.cancel": "Cancel",
  "settings.plugins.uninstall-failed": "Could not uninstall plugin: {error}",
  "settings.plugins.uninstalled": 'Uninstalled "{name}".',
  "settings.plugins.clear-failed": "Could not delete the saved data: {error}",
  "settings.plugins.cleared": 'Deleted the saved data of "{name}".',
  "settings.plugins.folder-failed": "Could not open the folder: {error}",
  "settings.plugins.uninstall-ask.title": 'Uninstall "{name}"?',
  "settings.plugins.uninstall-ask.body":
    "Its code and saved data are deleted from the plugins folder. This cannot be undone.",
  "settings.plugins.uninstall-ask.action": "Uninstall",
  "settings.plugins.clear-ask.title": 'Clear the data of "{name}"?',
  "settings.plugins.clear-ask.body":
    "Delete the data this plugin saved? The plugin itself stays installed. A running plugin may write it again.",
  "settings.plugins.clear-ask.action": "Clear data",

  // Install and start messages (`lib/plugins/`), shown as toasts.
  "settings.plugins.notice.install-failed": "Could not install plugin: {error}",
  "settings.plugins.notice.installed": 'Installed "{name}"',
  "settings.plugins.notice.replaced": 'Replaced "{name}"',
  "settings.plugins.notice.was": "(was {version})",
  "settings.plugins.notice.still-on": "It is still on.",
  "settings.plugins.notice.turn-on": "Turn it on in Settings → Plugins.",
  "settings.plugins.notice.start-failed": 'The plugin "{name}" could not start: {error}',

  // The window that asks before a plugin is enabled (`routes/plugin-consent`).
  "settings.consent.title": "Enable plugin?",
  "settings.consent.by": "by {author}",
  "settings.consent.warning":
    "A plugin can do everything RedNotes Plus can: read, change and delete your notebooks, and use your files and network. Only enable plugins from people you trust.",
  "settings.consent.only-if": "Only continue if you turned this plugin on yourself in Settings → Plugins.",
  "settings.consent.cancel": "Cancel",
  "settings.consent.enable": "Enable",

  "settings.updater.available.title": "Update available",
  "settings.updater.available.message": "RedNotes Plus {version} is ready to install from Settings > About.",
  "settings.updater.not-installed.title": "Update not installed",
  "settings.updater.not-installed.message":
    "Some notes could not be saved. Save or close them, then try again.",

  // The colour picker (`components/ColorPicker.svelte`).
  "settings.color.area": "Saturation and brightness",
  "settings.color.hue": "Hue",
  "settings.color.saturation": "Saturation",
  "settings.color.value": "Value",
  "settings.color.hex": "Hex color value",
} satisfies Record<string, Message>;
