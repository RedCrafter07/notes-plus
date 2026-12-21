import type { Message } from "../messages.ts";
import type { common as enCommon } from "../en/common.ts";

/** German strings of one area; a missing key is a type error. */
export const common: Record<keyof typeof enCommon, Message> = {
  "common.close": "Schließen",

  "common.window.group": "Fenster",
  "common.window.minimise": "Minimieren",
  "common.window.maximise": "Maximieren",
  "common.window.restore": "Wiederherstellen",

  "common.color-edit.title": "Farbe bearbeiten",
  "common.color-edit.remove": "Farbe entfernen",

  "common.tags.label": "Tags",
  "common.tags.remove": "Tag {tag} entfernen",
  "common.tags.add": "Tag hinzufügen",
  "common.tags.example": "z. B. Mathe, Klausur",

  "common.unsaved.title": "Ungespeicherte Änderungen",
  "common.unsaved.heading": "Du hast ungespeicherte Änderungen.",
  "common.unsaved.continue": "Weiter bearbeiten",
  "common.unsaved.discard": "Nicht speichern",

  "common.unsaved-close.title": "Ungespeicherte Tabs sind noch offen.",
  "common.unsaved-close.body":
    "Wenn du jetzt schließt, gehen alle ungespeicherten Änderungen verloren. Möchtest du fortfahren?",
  "common.unsaved-close.return": "Zurück",
  "common.unsaved-close.close-anyway": "Trotzdem schließen",

  "common.overlay.close-title": "Schließen (Esc)",

  "common.folder.none": "Kein Ordner",
  "common.folder.search-label": "Ordner suchen oder erstellen",
  "common.folder.search-placeholder": "Suchen oder neuen Ordner eingeben, z. B. Uni/Physik",
  "common.folder.create": "Erstellen:",

  "common.page-thumbnail.empty": "Leer",

  "common.page-picker.leave-out": "Diesen Abschnitt abwählen",
  "common.page-picker.pick-all": "Alle Seiten dieses Abschnitts auswählen",
  "common.page-picker.label": "Seite {n}: {name}",

  "common.color-swatch.label": "Farbe wählen",

  "common.present.title": "Publikum",

  "common.edit-layout.unfiled": "Dieses Notizbuch wurde aus einer anderen Datei geöffnet und ist noch nicht gespeichert.",
  "common.edit-layout.external":
    "Dieses Notizbuch ist eine Datei außerhalb deiner Bibliothek: Es steht nicht auf der Startseite und nicht in der Suche.",
  "common.edit-layout.save": "In Bibliothek speichern…",

  "common.link-picker.heading": "Zu einer Seite verlinken",

  "common.link.open": "Öffnen",
  "common.link.change": "Link ändern…",
  "common.link.select": "Striche auswählen",
  "common.link.remove": "Link entfernen",

  "common.history.move-page": "Seite verschieben",
  "common.history.switch-tool": "Werkzeug wechseln",
  "common.history.add-formula": "Formel hinzufügen",
  "common.history.edit-formula": "Formel bearbeiten",
  "common.history.add-text": "Text hinzufügen",
  "common.history.edit-text": "Text bearbeiten",
  "common.history.paste": "Einfügen",
  "common.history.remove-tape": "Abdeckband entfernen",
  "common.history.remove-notebook-tape": "Notizbuch-Abdeckband entfernen",
  "common.history.remove-link": "Link entfernen",
};
