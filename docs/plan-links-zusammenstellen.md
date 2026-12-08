# Plan: Links auf Lernthemen und zusammengestellte Dokumente

Fassung 1 (2026-12-04), Entscheidungen des Nutzers eingearbeitet.

## Entscheidungen

1. **Links nur auf eigene Lernthemen** – dazu zählen Kopien, die man von anderen Lehrkräften übernommen hat.
   Nicht auf Lernthemen mit bloßem Nutzungsrecht (Shop „Verwenden“) und nicht auf Lernthemen anderer.
2. **Klassenarbeiten frieren eingebundene Aufgaben ein**, sobald sie freigegeben/zugewiesen werden.
3. **Jede Verbindung lässt sich lösen** – aus dem Link bzw. eingebundenen Dokument wird eine eigene Kopie.

## Reihenfolge

| Stufe | Inhalt |
|---|---|
| A | Links auf Lernthemen im Notizbuch (Idee 2) |
| B | Abschnitte mit eigener Ausrichtung (hoch/quer) in einem Dokument |
| C | Baustein „Dokument einbinden“ (Link), Einfrieren bei Klassenarbeiten, „Verbindung lösen“ |

## Stufe A – Links auf Lernthemen

**Datenmodell (umgesetzt):** eigene Tabelle `notebook_links` (ownerId, topicId, nodeId, orderIndex) neben
`notebook_placements`, das „ein Platz je Lernthema“ behält – so muss keine der vielen Stellen, die den
Platz lesen, mit mehreren Plätzen rechnen. Plätze und Links teilen sich die Reihenfolge im Knoten
(`orderIndex`). Wird das Original dorthin verschoben, wo ein Link liegt, fällt der Link weg.

**Verhalten:**
- Notizbuch, Seitenleiste, Planung: Link erscheint wie das Lernthema, mit 🔗 und „Original: Bereich › Abschnitt“.
- Bearbeiten öffnet immer das Original; am Original „Verwendet an 2 weiteren Stellen“ (wie „Verwendet in“ bei Quizzen).
- Schülerarbeiten, Ergebnisse, Zuweisungen hängen am Modul – über einen Link dieselben wie am Original.
- Nummerierung: der Link bekommt die Nummer seines Platzes.
- Löschen des Originals mit offenen Links: Rückfrage („wird an 2 Stellen verwendet“); Links verschwinden mit.
- Link entfernen löscht nur den Platz. **„Verbindung lösen“** = Kopie des Lernthemas an diesem Platz.
- Anlegen: Kontextmenü am Lernthema „🔗 Link anlegen in …“ bzw. Ziehen mit Alt/Strg (wie Kopieren).

**Mitziehen:** Exporte (.zlm, OneNote, GoodNotes, PDF-Heft je Abschnitt), Nextcloud-Sicherung (Link als
Verweis, Wiederherstellen ohne Doppelung), Klassennotizbücher („Klasse folgt Plan“), KI-Schnittstelle
(`get_tree` zeigt Links, `create_link`/`delete_link`), Shop (Links werden nicht angeboten).

**Stand 2026-12-04 – Stufe A fertig:** Notizbuch (Anlegen, Ziehen, Verschieben, Entfernen, Verbindung lösen,
🔗 n am Original, Hinweis beim Löschen), Klassennotizbuch/Planung/Quick-Link eines Bereichs, GoodNotes-Heft je
Abschnitt, Kurs-Export. Dazu:
- **Nummer am Link:** `numberDocuments(…, links)` zählt Links an ihrer Stelle mit (`linkDocs`, „linkId:moduleId“);
  das Original behält seine Nummer, Verweisziele kommen nur vom Original. Notizbuch und GoodNotes-Heft zeigen
  bzw. drucken die Nummer der Stelle.
- **Planung:** Links im Notizbuch-Baum (🔗, → Weg zum Original), verschieben/umordnen als Link, Kopieren = Kopie
  des Originals; die Vorschau eines Ordners zählt jedes Lernthema einmal.
- **KI-Schnittstelle:** `notebook.links` in get_tree, Original per Link im Bereich lesbar (`outsideScope`),
  `create_link`/`delete_link` mit ⏪.
- **OneNote:** ein verlinktes Lernthema ist an seiner Stelle eine Seite.
- **Notizbuch-Datei (ZIP):** Link auf ein Original in der Datei → `links: [{ topic, at }]`, beim Einlesen wieder
  ein Link; Original außerhalb → das Lernthema kommt als Kopie mit.
- **Nextcloud-Sicherung:** `_links.json` je Ordner (Verweise, Dateien nur beim Original); Wiederherstellen legt
  Links auf die mit wiederhergestellte Kopie oder das noch vorhandene Original.

## Stufe B – Abschnitte hoch/quer (gebaut 2026-12-04)

Entschieden: ein Bereich (wie ein Kasten) statt einer Wechsel-Marke.

- Baustein `{ type: 'orientation', orientation: 'landscape' | 'portrait', blocks }`, nur in der obersten Ebene
  (ProseMirror-Gruppe `area`), nie verschachtelt. Anlegen: ➕ Einfügen › „Querformat-Bereich“ (im Querblatt
  „Hochformat-Bereich“) oder markierte Bausteine › „Im Querformat setzen“; Rechtsklick › auflösen.
- Renderer: gedrehte Kopie der Seitenvorlage des Blatts (gleiche Ränder, Kopf- und Fußzeile), Wechsel davor
  und danach; leere Wechsel fallen weg (`tidy_switches`), auch im Skript/Heft.
- Vorlage: das Probeblatt zusätzlich als Bereich gedruckt → `measured.rotated` (MEASURE_VERSION 4).
- Seitenrechnung: `computePageMap` mit zweitem, gedrehtem Messblatt, `layoutSegments` je Abschnitt; Karte mit
  `segments` [{ orientation, area, firstPage, pages }]. Gegen das PDF geprüft.
- Modul-Editor, Vorschau, Stift-Editor: der Bereich in der Breite der gedrehten Seite (paper.css, `--lm-area-w`),
  Seitenmarken darin, „· Seite 2–3“ an der Beschriftung; Schreibfelder im Bereich bis zur Querbreite.

## Stufe C – Dokument einbinden (erste Fassung gebaut 2026-12-08)

**Gebaut:** Baustein `{ type: 'include', id, topicId, title, blocks, sourceOrientation, changed?, at }`
(lm-editor `src/doc/include.js`). Abweichend vom ersten Entwurf trägt der Baustein eine **Abschrift** der Quelle
statt sie beim Anzeigen zu holen – so zeigen Schüleransicht, Stift-Editor, Druck, OneNote, .zlm und Heft das
eingebundene Dokument ohne eigene Anpassung. `IncludeSyncService` (src/worksheets) gleicht nach jeder Änderung
(docChanges) alle Dokumente der Lehrkraft mit `include` ab. Quelle = Dokument eines eigenen Lernthemas.
- Modul-Editor: ➕ „🔗 Dokument eines Lernthemas einbinden…“ (src/renderer/js/include-picker.js), Doppelklick:
  übernehmen / Verbindung lösen / entfernen. Nur oben im Dokument (Gruppe `area`).
- Einfrieren: Klassenarbeit, deren Lernthema in einem aktiven Link steht → nur `changed: true`
  („Quelle geändert“), übernommen wird von Hand im Dialog.
- Druck und Seitenrechnung lösen `include` auf (`expandIncludes`); andere Ausrichtung der Quelle → Bereich (Stufe B).
- Im Blatt: andere Ausrichtung der Quelle → der Baustein ist zugleich ein Bereich hoch/quer (`ds-orientation`).
- Übernehmen in eine zugewiesene Klassenarbeit: Dialog nennt begonnen/abgegeben (Anzahlen aus `exam_attempts`
  der aktiven Links), Rückfrage, wenn schon jemand begonnen hat – `GET /api/worksheets/includes/:topicId`.
- An der Quelle: Modul-Editor zeigt „🔗 Eingebunden in …“ (gleicher Endpunkt, `usedIn`).


- Baustein `include` mit `topicId`; zeigt das Dokument des Lernthemas nur lesend, bearbeitet wird an der
  Quelle. Bringt seine Ausrichtung als Abschnitt mit (Stufe B).
- Baustein-IDs der eingebundenen Teile bekommen ein Präfix des `include`, damit Stift-Ebene und Antworten
  der Schüler eindeutig bleiben.
- Klassenarbeit: Punkte der Teile zählen zur Summe; Lösungen und Quizze der Teile kommen mit.
- **Einfrieren:** beim Freigeben/Zuweisen einer Klassenarbeit wird der Inhalt jedes `include` als Fassung
  gespeichert. Ändert sich die Quelle danach: Hinweis „Quelle geändert – übernehmen?“ (nur solange keine
  Abgaben vorliegen).
- **Verbindung lösen:** `include` → Kopie der Bausteine an dieser Stelle.

## Geklärt (2026-12-04)

- Eingebundene Dokumente enthalten selbst kein `include` – nur eine Ebene.
- Klassennotizbücher sind eine Auswahl aus dem Fach-Notizbuch: Links erscheinen dort wie jedes andere
  Lernthema, eine eigene Link-Art zwischen Notizbüchern braucht es nicht.
