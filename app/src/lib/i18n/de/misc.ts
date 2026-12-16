import type { Message } from "../messages.ts";
import type { misc as enMisc } from "../en/misc.ts";

/** German strings of one area; a missing key is a type error. */
export const misc: Record<keyof typeof enMisc, Message> = {
  "misc.study.grade.no-notebook": "Öffne ein Notizbuch, um seine Karteikarten zu wiederholen.",
  "misc.study.grade.linked": "Den Fortschritt speichert das Fenster, dem dieses Notizbuch gehört. Wiederhole die Karteikarten dort.",
  "misc.study.grade.view-only": "Du bist diesem Notizbuch nur zum Ansehen beigetreten, daher kann der Fortschritt hier nicht gespeichert werden.",

  "misc.study.due.today": "heute",
  "misc.study.due.tomorrow": "morgen",
  "misc.study.due.in-days": { one: "in {n} Tag", other: "in {n} Tagen" },
  "misc.study.due.date": "{day}. {month}",
  "misc.study.due.date-year": "{day}. {month} {year}",

  "misc.tape.count": { one: "{n} Abdeckband", other: "{n} Abdeckbänder" },
  "misc.tape.removed.page": "{count} von dieser Seite entfernt.",
  "misc.tape.removed.notebook": "{count} aus diesem Notizbuch entfernt.",
  "misc.tape.none.page": "Auf dieser Seite gibt es kein Abdeckband zum Entfernen.",
  "misc.tape.none.notebook": "In diesem Notizbuch gibt es kein Abdeckband zum Entfernen.",
  "misc.tape.kept": { one: "{count} auf gesperrten Ebenen blieb erhalten.", other: "{count} auf gesperrten Ebenen blieben erhalten." },

  "misc.math.too-long": "Die Formel ist länger als {max} Zeichen",
  "misc.math.too-deep": "Die Formel ist zu tief verschachtelt oder braucht einen Zeichensatz, den die App nicht enthält",
  "misc.math.engine-failed": "Die Formel-Engine ist fehlgeschlagen",
  "misc.math.timeout": "Hat zu lange gedauert",

  "misc.links.missing": "Fehlt: {label}",
  "misc.links.aim.this-page": "Verlinkt auf diese Seite",
  "misc.links.aim.other-page": "Verlinkt auf eine andere Seite",
  "misc.links.aim.notebook": "Verlinkt auf das ganze Notizbuch",
  "misc.links.page-number": "Seite {n}",
  "misc.links.untitled": "Ohne Titel",

  "misc.sections.default-name": "Abschnitt {n}",
};
