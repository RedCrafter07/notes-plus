import type { Message } from "../messages.ts";

/** English strings of one area; see `../en.ts`. */
export const common = {
  // Shared by several components below.
  "common.close": "Close",

  // WindowControls.svelte: the buttons of the merged title bar.
  "common.window.group": "Window",
  "common.window.minimise": "Minimise",
  "common.window.maximise": "Maximise",
  "common.window.restore": "Restore",

  // ColorEditPopup.svelte
  "common.color-edit.title": "Edit colour",
  "common.color-edit.remove": "Remove colour",

  // TagInput.svelte
  "common.tags.label": "Tags",
  "common.tags.remove": "Remove tag {tag}",
  "common.tags.add": "Add a tag",
  "common.tags.example": "e.g. Maths, Exam",

  // Unsaved.svelte
  "common.unsaved.title": "Unsaved changes",
  "common.unsaved.heading": "You have unsaved changes.",
  "common.unsaved.continue": "Keep editing",
  "common.unsaved.discard": "Don't save",

  // UnsavedClose.svelte
  "common.unsaved-close.title": "Unsaved tabs are still open.",
  "common.unsaved-close.body": "When you close now, all unsaved changes will be lost. Would you like to continue?",
  "common.unsaved-close.return": "Back to editing",
  "common.unsaved-close.close-anyway": "Close anyway",

  // Overlay.svelte
  "common.overlay.close-title": "Close (Esc)",

  // FolderPicker.svelte
  "common.folder.none": "No folder",
  "common.folder.search-label": "Search or create a folder",
  "common.folder.search-placeholder": "Search, or type a new folder like Uni/Physics",
  "common.folder.create": "Create",

  // PageThumbnail.svelte
  "common.page-thumbnail.empty": "Empty",

  // PagePickerGrid.svelte
  "common.page-picker.leave-out": "Leave out this section",
  "common.page-picker.pick-all": "Pick all pages of this section",
  "common.page-picker.label": "Page {n}: {name}",

  // ColorSwatch.svelte
  "common.color-swatch.label": "Choose colour",

  // routes/present: the audience window's title, after "RedNotes Plus".
  "common.present.title": "Audience",

  // routes/edit/[id]/+layout.svelte: the banner for a notebook opened from outside the library.
  "common.edit-layout.unfiled": "This notebook was opened from another file and is not saved yet.",
  "common.edit-layout.external": "This notebook is a file outside your library: it is not on Home or in search.",
  "common.edit-layout.save": "Save to library…",

  // LinkPicker.svelte
  "common.link-picker.heading": "Link to a page",

  // linkActions.ts: the menu of a link group.
  "common.link.open": "Open",
  "common.link.change": "Change link…",
  "common.link.select": "Select ink",
  "common.link.remove": "Remove link",

  // Undo and redo labels of steps, shown as "Undo {label}" in the toolbar.
  "common.history.move-page": "Move page",
  "common.history.switch-tool": "Switch tool",
  "common.history.add-formula": "Add formula",
  "common.history.edit-formula": "Edit formula",
  "common.history.add-text": "Add text",
  "common.history.edit-text": "Edit text",
  "common.history.paste": "Paste",
  "common.history.remove-tape": "Remove tape",
  "common.history.remove-notebook-tape": "Remove notebook tape",
  "common.history.remove-link": "Remove link",
} satisfies Record<string, Message>;
