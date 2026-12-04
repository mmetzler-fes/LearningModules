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

**Stand 2026-12-04:** Notizbuch (Anlegen, Ziehen, Verschieben, Entfernen, Verbindung lösen, 🔗 n am Original,
Hinweis beim Löschen), Klassennotizbuch/Planung/Quick-Link eines Bereichs, GoodNotes-Heft je Abschnitt,
Kurs-Export. Offen: Nextcloud-Sicherung, KI-Schnittstelle, OneNote/.zlm, Nummer am Link, Seitenleiste.

## Stufe B – Abschnitte hoch/quer

- Baustein `pageSection` (Abschnittswechsel) mit `orientation: 'portrait' | 'landscape'`; ab dort gilt sie
  bis zum nächsten Wechsel. Ohne Wechsel bleibt alles wie heute (Ausrichtung der Vorlage).
- Vorlage: Hoch- und Querseite messen (`bodyTopCm` usw. je Ausrichtung, siehe plan-seitenansicht.md).
- Seitenrechnung (`page-layout`) je Abschnitt mit dessen Maßen; Modul- und Stift-Editor zeigen es gleich.
- Renderer: Seitenumbruch mit anderer Seitenvorlage (LibreOffice-Master-Page „quer“).

## Stufe C – Dokument einbinden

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
