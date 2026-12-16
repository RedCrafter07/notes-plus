import type { Message } from "../messages.ts";
import type { settings as enSettings } from "../en/settings.ts";

/** German strings of one area; a missing key is a type error. */
export const settings: Record<keyof typeof enSettings, Message> = {
  "settings.language.label": "Sprache",
  "settings.language.system": "System",
  "settings.language.en": "English",
  "settings.language.de": "Deutsch",

  "settings.title": "Einstellungen",
  "settings.nav.label": "Einstellungskategorien",
  "settings.search.placeholder": "Einstellungen durchsuchen…",
  "settings.search.label": "Einstellungen durchsuchen",
  "settings.search.clear": "Suche leeren",
  "settings.search.none": "Keine Einstellungen passen zu „{query}“.",
  "settings.category.general": "Allgemein",
  "settings.category.pen": "Stift und Touch",
  "settings.category.editing": "Bearbeiten",
  "settings.category.pages": "Seiten",
  "settings.category.saving": "Speichern",
  "settings.category.window": "Fenster",
  "settings.category.presenting": "Präsentieren",
  "settings.category.collaboration": "Zusammenarbeit",
  "settings.category.plugins": "Plugins",
  "settings.category.about": "Info",

  "settings.option.off": "Aus",
  "settings.option.light": "Leicht",
  "settings.option.strong": "Stark",

  "settings.pen.stylus.label": "Werkzeugwechsel mit dem Stift",
  "settings.pen.stylus.description":
    "Das Radierende deines Stifts radiert, solange es die Seite berührt, und die Seitentaste macht, was du unten wählst. Die Spitze verwendet immer das Werkzeug aus der Werkzeugleiste. Schalte dies aus, wenn dein Stift solche Tasten nicht hat oder ungewollt umschaltet.",
  "settings.pen.side-button": "Seitentaste",
  "settings.pen.side-button.lasso": "Lasso",
  "settings.pen.side-button.lasso.hint": "Wechselt zum Lasso, das bleibt, bis nichts mehr ausgewählt ist.",
  "settings.pen.side-button.eraser": "Radierer, solange gehalten",
  "settings.pen.side-button.eraser.hint":
    "Radiert, solange du die Taste hältst; wenn du den Stift abhebst, kommt dein Werkzeug zurück.",
  "settings.pen.side-button.highlighter": "Textmarker, solange gehalten",
  "settings.pen.side-button.highlighter.hint":
    "Markiert mit Farbe und Breite des Textmarkers, solange du die Taste hältst.",
  "settings.pen.double.label": "Doppeldruck der Seitentaste",
  "settings.pen.double.hint":
    "Doppeldrücke beim Schweben oder halte die Seitentaste und tippe zweimal auf den Bildschirm.",
  "settings.pen.double.last-tool": "Letztes Werkzeug",
  "settings.pen.double.last-tool.hint": "Wechselt zwischen deinem aktuellen und dem vorherigen Werkzeug.",
  "settings.pen.double.two-tools": "Zwei Werkzeuge",
  "settings.pen.double.two-tools.hint":
    "Wechselt zwischen den zwei Werkzeugen, die du unten wählst, z. B. Stift und Lasso.",
  "settings.pen.double.cycle": "Vorgaben durchschalten",
  "settings.pen.double.cycle.hint": "Schaltet durch deine gespeicherten Stiftvorgaben.",
  "settings.pen.double.undo": "Rückgängig",
  "settings.pen.double.undo.hint": "Macht die letzte Änderung rückgängig.",
  "settings.pen.double.focus": "Werkzeugleisten ausblenden",
  "settings.pen.double.focus.hint": "Blendet die Tab-Leiste und die Werkzeugleisten ein oder aus.",
  "settings.pen.double.off": "Aus",
  "settings.pen.double.off.hint": "Ein Doppeldruck auf die Seitentaste bewirkt nichts.",
  "settings.pen.two-tools.first": "Erstes Werkzeug",
  "settings.pen.two-tools.second": "Zweites Werkzeug",
  "settings.pen.two-tools.same": "Wähle zwei verschiedene Werkzeuge; bis dahin bewirkt ein Doppeldruck nichts.",
  "settings.pen.two-tools.swap":
    "Ein Doppeldruck wechselt vom ersten zum zweiten Werkzeug und von jedem anderen Werkzeug zum ersten.",
  "settings.pen.pressure.label": "Stiftdruck",
  "settings.pen.pressure.description":
    "Wie stark die Linie breiter wird, wenn du fester drückst. Gilt für neue Striche; was du schon geschrieben hast, behält sein Aussehen. Der Textmarker zeichnet immer eine gleichmäßige Linie.",
  "settings.pen.pressure.preview": "Vorschau: eine Linie, erst leicht, dann fest, dann wieder leicht",
  "settings.pen.touch.label": "Mit dem Finger zeichnen",
  "settings.pen.touch.description":
    "Ein Finger zeichnet, radiert oder wählt mit dem aktuellen Werkzeug, so wie es der Stift tut; zwei Finger verschieben und zoomen die Seite. Für Touchscreens ohne Stift. Auch der Hand-Knopf in der Werkzeugleiste.",
  "settings.pen.shift.label": "Shift tauscht die Scroll-Achsen",
  "settings.pen.shift.description":
    "Halte Shift beim Scrollen gedrückt, um die Ansicht seitlich statt auf und ab zu bewegen, und umgekehrt. Schalte dies aus, wenn dein System die Achsen schon selbst tauscht, sonst heben sich beide auf.",

  "settings.editing.transform-anywhere.label": "Auswahl an beliebiger Stelle ziehen",
  "settings.editing.transform-anywhere.description":
    "Ist etwas ausgewählt, verschiebst du es, indem du an einer beliebigen Stelle der Seite ziehst, nicht nur auf der Auswahl selbst. Mit zwei Fingern skalierst und drehst du die Auswahl, statt die Ansicht zu bewegen. Ein Tippen neben die Auswahl hebt sie weiterhin auf. Text und Bilder bleiben beim Drehen aufrecht.",
  "settings.editing.shape-snap.label": "Zum Zeichnen von Formen halten",
  "settings.editing.shape-snap.description":
    "Zeichne eine Linie, ein Rechteck, Dreieck, einen Kreis oder eine Ellipse und halte den Stift am Ende still: Daraus wird eine saubere Form. Das Ende einer Linie folgt dann dem Stift, bis du ihn abhebst. Kleine Striche, etwa Handschrift, ändern sich nie.",
  "settings.editing.ruler-grid.label": "Lineal folgt dem Raster",
  "settings.editing.ruler-grid.description":
    "Auf Raster- und Punktpapier zählt das Lineal Rasterkästchen statt Zentimeter und rastet auf den Rasterlinien ein, wenn es waagerecht oder senkrecht liegt. So liegen daran gezeichnete Linien auf dem Raster. Auf anderem Papier misst es in Zentimetern.",
  "settings.editing.attachments-layer.label": "Anhänge auf eine eigene Ebene legen",
  "settings.editing.attachments-layer.description":
    "Eingefügte Bilder und PDF-Seiten, die auf eine Seite gelegt werden, landen auf einer eigenen Ebene „Attachments“ unter der Ebene Hintergrundmuster, statt auf der aktiven Ebene. So kann die Linierung über ihnen liegen und die Tinte bleibt getrennt.",

  "settings.pages.last-page.label": "Neue Seiten übernehmen die aktuelle Seite",
  "settings.pages.last-page.description":
    "Eine neue Seite bekommt Größe, Papier und Farbe der Seite, auf der du gerade bist. Schalte dies aus, um immer mit einer leeren A4-Seite zu beginnen.",
  "settings.pages.dates.label": "Datum auf Seiten anzeigen",
  "settings.pages.dates.description":
    "Schreibt oben rechts in den Rand, wann jede Seite hinzugefügt wurde, damit du Vorlesungen datieren kannst. Auch in Exporten, Miniaturansichten und der Präsentationsansicht. Das Datum jeder Seite kannst du unter Seiteneinrichtung ändern oder setzen.",
  "settings.pages.dark.label": "Dunkle Seiten",
  "settings.pages.dark.description":
    "Zeigt helle Seiten beim Arbeiten dunkel an, z. B. in einem dunklen Hörsaal: weißes Papier wird dunkelgrau, importierte PDF-Seiten werden invertiert und dunkle Tinte wird hell angezeigt. Deine Notizen behalten ihre Farben: Exporte, Miniaturansichten und die Präsentationsansicht bleiben unverändert. Tinte, die auf dunklem Papier schlecht lesbar ist, wird immer heller angezeigt.",
  "settings.pages.rail.label": "Seitenwechsel-Leiste",
  "settings.pages.rail.description":
    "Eine Leiste an einer Seite des Editors mit einem Strich für jede Seite: Fahre darüber, ziehe sie oder tippe darauf, um die Seite zu wechseln. Wähle die Hand, mit der du schreibst, damit die Leiste an der Kante sitzt, auf der diese Hand nicht aufliegt.",
  "settings.pages.rail.aria": "Seitenwechsel-Leiste",
  "settings.pages.rail.off": "Aus",
  "settings.pages.rail.off.hint":
    "Keine Seitenleiste. Wechsle Seiten über den Seitenzähler, die Seitenübersicht oder durch Scrollen.",
  "settings.pages.rail.left": "Linke Hand",
  "settings.pages.rail.left.hint":
    "Am rechten Rand. Wechselt nach links, wenn die Werkzeugleiste rechts angedockt ist.",
  "settings.pages.rail.right": "Rechte Hand",
  "settings.pages.rail.right.hint":
    "Am linken Rand. Wechselt nach rechts, wenn die Werkzeugleiste links angedockt ist.",

  "settings.saving.autosave.label": "Automatisch speichern",
  "settings.saving.autosave.description":
    "Speichert geöffnete Notizen kurz, nachdem du aufgehört hast zu schreiben. Neue Notizen werden in deinem Notizbuch-Ordner gespeichert. Schalte dies aus, um nur mit Strg+S oder der Schaltfläche zum Speichern am Tab zu speichern.",
  "settings.saving.prompt-external.label": "Externe Notizbücher in der Bibliothek speichern anbieten",
  "settings.saving.prompt-external.description":
    "Wenn du eine .rnpf-Datei von außerhalb deiner Bibliothek öffnest (z. B. aus Downloads, per Drag & Drop oder über „Öffnen mit“), öffnet sich sofort der Dialog „In Bibliothek speichern…“. Aus: stattdessen erscheint ein Banner im Editor.",
  "settings.saving.versions.label": "Frühere Versionen behalten",
  "settings.saving.versions.description":
    "Speichert regelmäßige Sicherungen einer Notiz, bevor sie überschrieben wird, damit du eine frühere Kopie über den Versionsverlauf wiederherstellen kannst.",
  "settings.saving.retention.label": "Versionen behalten für",
  "settings.saving.retention.days": { one: "{n} Tag", other: "{n} Tage" },
  "settings.saving.retention.year": "1 Jahr",
  "settings.saving.retention.forever": "Für immer",
  "settings.saving.retention.hint":
    "Nach einer Stunde auf stündlich und nach einem Tag auf täglich ausgedünnt, innerhalb eines Größenbudgets pro Notiz.",
  "settings.saving.folder.label": "Notizbuch-Ordner",
  "settings.saving.folder.description":
    "Hier werden deine Bibliotheks-Notizbücher gespeichert. Ein Ordnerwechsel verschiebt oder löscht keine vorhandenen Dateien.",
  "settings.saving.folder.description-web":
    "Speichert Notizbücher in einem Ordner auf deinem Gerät statt im Browserspeicher. Ein Ordnerwechsel verschiebt oder löscht keine vorhandenen Dateien.",
  "settings.saving.folder.default": "Standard",
  "settings.saving.folder.needs-permission":
    "Dein Browser braucht nach einem Neuladen wieder die Erlaubnis, auf diesen Ordner zuzugreifen.",
  "settings.saving.folder.insecure":
    "Ordnerzugriff braucht HTTPS oder localhost; Notizbücher werden im Browserspeicher abgelegt.",
  "settings.saving.folder.unsupported":
    "Dieser Browser unterstützt keinen Ordnerzugriff; Notizbücher werden im Browserspeicher abgelegt.",
  "settings.saving.folder.grant": "Zugriff erlauben",
  "settings.saving.folder.choose": "Ordner wählen…",
  "settings.saving.folder.reset": "Standard verwenden",
  "settings.saving.folder.open": "Ordner öffnen",
  "settings.saving.folder.set": "Notizbuch-Ordner auf {label} gesetzt.",
  "settings.saving.folder.connected": "Mit {label} verbunden.",
  "settings.saving.folder.reset-done": "Zurück zum Standard-Notizbuch-Ordner gewechselt.",
  "settings.saving.folder.reset-web": "Zurück zum Browserspeicher gewechselt.",
  "settings.saving.folder.open-failed": "Der Ordner konnte nicht geöffnet werden: {error}",

  "settings.window.system-title-bar.label": "Systemeigene Titelleiste verwenden",
  "settings.window.system-title-bar.description":
    "Zeigt die Titelleiste deines Betriebssystems über den Tabs, statt die Fensterknöpfe in die Tab-Leiste zu setzen. Nützlich mit Fenster-Kachelprogrammen oder wenn das Verschieben und Größenändern des Fensters Probleme macht.",
  "settings.window.restart":
    "Starte RedNotes Plus neu, damit dies wirkt. Unter Linux kann die Titelleiste nur beim Öffnen des Fensters gewählt werden.",

  "settings.presenting.fullscreen.label": "Vollbild auf einem zweiten Bildschirm",
  "settings.presenting.fullscreen.description":
    "Der Präsentationsmodus (F5) füllt deinen zweiten Bildschirm. Schalte dies aus, um ihn dort stattdessen als maximiertes Fenster zu öffnen, z. B. um die Taskleiste zu behalten. Ohne zweiten Bildschirm öffnet er sich immer als Fenster hinter dem Editor.",

  "settings.collab.name.label": "Anzeigename",
  "settings.collab.name.placeholder": "Gast",
  "settings.collab.relay.label": "Relay-URL (optional)",
  "settings.collab.relay.placeholder": "Standard (öffentliche n0-Relays)",
  "settings.collab.relay.hint":
    "Leer lassen, um die öffentlichen Relays von n0 zu verwenden. Gib für Schul- oder private Netzwerke die URL eines selbst gehosteten iroh-relay ein.",
  "settings.collab.relay.invalid": "Gib eine gültige Relay-URL mit http:// oder https:// ein.",

  "settings.about.tagline": "Eine kostenlose, offline nutzbare Notiz-App für den Stift.",
  "settings.about.version": "Version",
  "settings.about.commit": "Commit",
  "settings.about.build": "Build",
  "settings.about.commit-unknown": "unbekannt",
  "settings.about.commit-link": "Diesen Commit auf GitHub anzeigen",
  "settings.about.build.dev": "Entwicklung",
  "settings.about.build.release": "Release",
  "settings.about.build.portable": "Release (portabel)",
  "settings.about.debug": "Debug-Infos kopieren",
  "settings.about.debug.title": "Version, Commit, System und Webview, für einen Fehlerbericht",
  "settings.about.copied": "Kopiert",
  "settings.about.source": "Quellcode",
  "settings.about.licences": "Lizenzen von Drittanbietern",
  "settings.about.updates": "Updates",
  "settings.about.updates.unsupported.dev": "Entwicklungsversionen aktualisieren sich nicht selbst.",
  "settings.about.updates.unsupported.package":
    "Diese Kopie wurde über den Paketmanager deines Systems installiert (.deb oder .rpm), der sie auch aktualisiert.",
  "settings.about.updates.unsupported.portable":
    "Portable Kopien aktualisieren sich nicht selbst. Lade eine neuere Version herunter und ersetze die App-Datei.",
  "settings.about.updates.unsupported.other": "Updates sind auf dieser Plattform noch nicht verfügbar.",
  "settings.about.updates.auto.label": "Automatisch nach Updates suchen",
  "settings.about.updates.auto.description":
    "Sucht bei jedem Start der App nach einer neuen Version und meldet dir, wenn es eine gibt. Heruntergeladen wird erst, wenn du die Installation wählst. Aus: die App kontaktiert von selbst nie das Internet.",
  "settings.about.update.available": "Version {version} ist verfügbar",
  "settings.about.update.notes": "Was ist neu",
  "settings.about.update.install": "Installieren und neu starten",
  "settings.about.update.saved": "Deine offenen Notizen werden vorher gespeichert.",
  "settings.about.update.progress": "Update-Download",
  "settings.about.update.downloading": "Wird heruntergeladen…",
  "settings.about.update.installing": "Wird installiert, die App startet gleich neu…",
  "settings.about.update.check": "Nach Updates suchen",
  "settings.about.update.latest": "Du hast die neueste Version.",
  "settings.about.update.error": "Der Update-Server ist nicht erreichbar. Bist du online?",
  "settings.about.update.privacy":
    "Eine Prüfung ist eine Anfrage nach einer kleinen Datei auf GitHub, die wie jeder Download deine IP-Adresse und die App-Version sieht. Es werden kein Konto, keine Notizen und keine anderen Daten gesendet.",

  "settings.licences.title": "Lizenzen von Drittanbietern",
  "settings.licences.search": "Nach Name oder Lizenz suchen",
  "settings.licences.count": { one: "{n} Paket", other: "{n} Pakete" },
  "settings.licences.count-of": "{shown} von {total} Paketen",
  "settings.licences.loading": "Wird geladen…",
  "settings.licences.no-licence": "Keine Lizenzkennung",
  "settings.licences.authors": "Autoren",
  "settings.licences.repository": "Repository",
  "settings.licences.no-file": "Dieses Paket enthält keine Lizenzdatei.",
  "settings.licences.none-match": "Kein Paket passt.",

  "settings.plugins.warning":
    "Ein Plugin läuft in RedNotes Plus mit denselben Rechten wie die App: Es kann deine Notizbücher lesen, ändern und löschen. Aktiviere nur Plugins von Leuten, denen du vertraust. Plugins sind immer aus, bis du sie hier einschaltest und bestätigst.",
  "settings.plugins.safe-mode.before": "Im abgesicherten Modus gestartet (",
  "settings.plugins.safe-mode.after": "): Es sind keine Plugins geladen. Starte normal neu, um die aktivierten zu laden.",
  "settings.plugins.install": "Plugin installieren (.rnpp)…",
  "settings.plugins.install.title": "Ein Plugin-Paket (.rnpp) installieren",
  "settings.plugins.open-folder": "Plugin-Ordner öffnen",
  "settings.plugins.open-folder.title": "Jedes Plugin ist ein Ordner mit einer manifest.json",
  "settings.plugins.refresh": "Aktualisieren",
  "settings.plugins.refresh.title": "Nach hinzugefügten oder geänderten Plugins suchen",
  "settings.plugins.double-click": "Du kannst auch auf eine .rnpp-Datei doppelklicken oder sie auf das Fenster ziehen.",
  "settings.plugins.none": "Keine Plugins installiert.",
  "settings.plugins.by": "Von {author}",
  "settings.plugins.status.error": "Fehler",
  "settings.plugins.status.on": "An",
  "settings.plugins.status.off": "Aus",
  "settings.plugins.enabled": "Aktiviert",
  "settings.plugins.details": "Details",
  "settings.plugins.uninstall": "Deinstallieren…",
  "settings.plugins.id": "ID",
  "settings.plugins.data": "Daten",
  "settings.plugins.files": "Dateien",
  "settings.plugins.files-opened": "Geöffnete Dateien",
  "settings.plugins.loading": "Wird geladen…",
  "settings.plugins.unknown": "Unbekannt",
  "settings.plugins.adds": "Fügt hinzu",
  "settings.plugins.commands": "Befehle",
  "settings.plugins.sidebar": "Seitenleiste",
  "settings.plugins.toolbar": "Werkzeugleiste",
  "settings.plugins.importers": "Importer",
  "settings.plugins.none-adds": "Keine",
  "settings.plugins.turn-on-to-see": "Schalte das Plugin ein, um zu sehen, was es hinzufügt.",
  "settings.plugins.clear-data": "Daten löschen…",
  "settings.plugins.cancel": "Abbrechen",
  "settings.plugins.uninstall-failed": "Plugin konnte nicht deinstalliert werden: {error}",
  "settings.plugins.uninstalled": "„{name}“ deinstalliert.",
  "settings.plugins.clear-failed": "Die gespeicherten Daten konnten nicht gelöscht werden: {error}",
  "settings.plugins.cleared": "Die gespeicherten Daten von „{name}“ wurden gelöscht.",
  "settings.plugins.folder-failed": "Der Ordner konnte nicht geöffnet werden: {error}",
  "settings.plugins.uninstall-ask.title": "„{name}“ deinstallieren?",
  "settings.plugins.uninstall-ask.body":
    "Sein Code und seine gespeicherten Daten werden aus dem Plugin-Ordner gelöscht. Das kann nicht rückgängig gemacht werden.",
  "settings.plugins.uninstall-ask.action": "Deinstallieren",
  "settings.plugins.clear-ask.title": "Die Daten von „{name}“ löschen?",
  "settings.plugins.clear-ask.body":
    "Die Daten löschen, die dieses Plugin gespeichert hat? Das Plugin selbst bleibt installiert. Ein laufendes Plugin kann sie wieder schreiben.",
  "settings.plugins.clear-ask.action": "Daten löschen",

  "settings.plugins.notice.install-failed": "Plugin konnte nicht installiert werden: {error}",
  "settings.plugins.notice.installed": "„{name}“ installiert",
  "settings.plugins.notice.replaced": "„{name}“ ersetzt",
  "settings.plugins.notice.was": "(war {version})",
  "settings.plugins.notice.still-on": "Es ist noch an.",
  "settings.plugins.notice.turn-on": "Schalte es unter Einstellungen → Plugins ein.",
  "settings.plugins.notice.start-failed": "Das Plugin „{name}“ konnte nicht starten: {error}",

  "settings.consent.title": "Plugin aktivieren?",
  "settings.consent.by": "von {author}",
  "settings.consent.warning":
    "Ein Plugin kann alles, was RedNotes Plus kann: deine Notizbücher lesen, ändern und löschen sowie deine Dateien und das Netzwerk nutzen. Aktiviere nur Plugins von Leuten, denen du vertraust.",
  "settings.consent.only-if": "Fahre nur fort, wenn du dieses Plugin selbst unter Einstellungen → Plugins eingeschaltet hast.",
  "settings.consent.cancel": "Abbrechen",
  "settings.consent.enable": "Aktivieren",

  "settings.updater.available.title": "Update verfügbar",
  "settings.updater.available.message": "RedNotes Plus {version} kann unter Einstellungen > Info installiert werden.",
  "settings.updater.not-installed.title": "Update nicht installiert",
  "settings.updater.not-installed.message":
    "Einige Notizen konnten nicht gespeichert werden. Speichere oder schließe sie und versuche es dann erneut.",

  "settings.color.area": "Sättigung und Helligkeit",
  "settings.color.hue": "Farbton",
  "settings.color.saturation": "Sättigung",
  "settings.color.value": "Helligkeit",
  "settings.color.hex": "Hex-Farbwert",
};
