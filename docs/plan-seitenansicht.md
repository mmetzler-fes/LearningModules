# Plan: Seitenansicht – die App rechnet, der Druck bestätigt

Fassung 2 (2026-12-03), nach Rückmeldung des Nutzers. Ersetzt Fassung 1 („PDF ist die Quelle“).
Ausgangslage: Seitenansicht zurückgesetzt auf e9f0e00 (Linien „Seite n“, eine Kopfzeile);
Markieren von Bausteinen, Bildhöhe, `get_templates` bleiben.

## 1. Grundsätze

1. **Die Vorlage liefert die Maße.** Seite, Ränder, Kopf-/Fußzeile, Satzhöhe und die Maße der
   Absatzformate werden einmal aus der Vorlage ermittelt und an ihr gespeichert.
2. **Die App rechnet die Umbrüche selbst** – an einer einzigen Stelle (`page-layout`), mit diesen Maßen.
   Modul-Editor (Bearbeitungsfeld und Vorschau) und Stift-Editor bekommen **dieselben Daten** und
   **dasselbe Ergebnis**; sie zeigen es nur unterschiedlich an. Keine Ansicht rechnet für sich.
3. **Der Druck übernimmt die Umbrüche der App** als feste Seitenumbrüche. Das PDF stimmt dadurch mit der
   App überein. Passt eine Seite im Druck doch nicht (Baustein im Druck höher als berechnet), meldet der
   Renderer das („Seite 5 läuft im Druck über“) – nie stille Abweichung.
4. **Funktioniert ohne Server** (offline, .zlm): Rechnen braucht nur die gespeicherten Maße.

## 2. Maße: woher, wann, wohin

| Maß | Ermittelt aus | Wann | Gespeichert |
|---|---|---|---|
| Papier, Ränder | `styles.xml` der Vorlage (`template-page.ts`) | beim Hochladen | an der Vorlage |
| Kopf-/Fußzeile **tatsächlich** | ein Leerblatt mit Marke rendern, Textbeginn im PDF messen (Mindesthöhe allein reicht nicht – die Kopfzeile wächst mit Inhalt) | beim Hochladen/Ändern der Vorlage, einmal | an der Vorlage (`bodyTopCm`, `bodyBottomCm`) |
| Satzhöhe je Seite | Höhe − Textbeginn − unterer Bereich | daraus berechnet | – |
| Kopfstreifen je Seite (Bild, „n/N“) | Leerblatt mit N Seiten | bei Bedarf, im Cache je Vorlage+N | Cache |
| Absatzformate (Schriftgröße, Zeilenabstand, Abstand davor/danach, Einzüge) für Text, Überschriften 1–3, Liste, Tabelle | `styles.xml` der Vorlage | beim Hochladen | an der Vorlage (`styles`) |

Vorlagen ohne gemessene Werte (alt): einmal im Hintergrund nachmessen (Admin-Lauf), bis dahin Mindesthöhe.

Alle Maße kommen in **einem** Objekt `pageModel` (`/api/worksheets/context`, `.zlm`, `get_templates`).

## 3. Die eine Rechnung

`lm-editor/src/doc/page-layout.js` (neu, ersetzt die Rechnung in `page-breaks.js`):

- Eingabe: gerendertes Blatt (Bausteine mit ID) + `pageModel` + Variante (Arbeitsblatt / Lösung).
- Regeln, die genauso der Renderer anwendet (§4):
  - Überschrift bleibt beim folgenden Baustein,
  - Tabellenzeile wird nicht getrennt, Tabellen dürfen zwischen Zeilen umbrechen (Kopfzeile wiederholt),
  - Bild, Formel, Quiz, Schreibfeld, Labor: nie trennen,
  - Absätze: zwischen Zeilen, mindestens 2 Zeilen je Seite,
  - manueller Seitenumbruch zählt.
- Ausgabe `pageMap`: `{ pages: N, starts: [{ id, page, row? , line? }], version }`.
- Ein Ergebnis je Inhalt+Vorlage+Variante; neu nur bei Änderung (entprellt).

Damit die Höhen im Browser stimmen, setzt die Bildschirmdarstellung des Blatts die Absatzformate aus
`pageModel.styles` in cm/pt (statt fester CSS-Werte wie `line-height: 1.55`), Schrift Liberation wie im Druck.

## 4. Druck

- Der Renderer bekommt `pageMap` mit und setzt an jedem `starts`-Eintrag einen festen Umbruch
  (Absatz/Tabellenzeile). Eigene Umbrüche von LibreOffice darüber hinaus bedeuten: Überlauf.
- Nach dem Rendern: Seitenzahl des PDFs ≠ N → Antwort enthält `overflow: [Seite …]`; Anzeige als Hinweis
  in der Vorschau, Eintrag im Prüfbestand.
- Ohne `pageMap` (alte Aufrufe, KI-Export) druckt der Renderer wie bisher.

## 5. Anzeige (gleiche Daten, verschiedene Darstellung)

| Ansicht | Darstellung |
|---|---|
| Modul-Editor, Bearbeitungsfeld | Linie „Seite n“ vor dem Baustein / der Tabellenzeile; Kopfzeile oben mit „1/N“ |
| Modul-Editor, Vorschau | Seiten mit Kopfstreifen n/N |
| Stift-Editor | Seiten mit Kopfstreifen n/N, Striche hängen am Baustein |
| Druck / PDF / GoodNotes / OneNote | Umbrüche aus `pageMap` |

## 6. Rollen der Editoren (gehört dazu)

- **Modul-Editor = Struktur.** Nur hier ändert sich die Vorlage eines Dokuments: Bausteine, Reihenfolge,
  Tabellen, Seitenumbrüche. Er soll sich zunehmend wie eine **komfortable Textverarbeitung** anfühlen
  (Seiten sichtbar, Umbrüche live, Markieren/Gruppieren, Tastenkürzel wie Word/Writer) und die Vorteile des
  Web-Editors behalten (Quizze, Labore, Python, KI, Verweise, Offline, Versionen).
- **Stift-Editor = eigene Ebene.** Nur lokale Änderungen (Schreiben, Zeichnen, eigene Bausteine anhängen),
  keine Strukturänderung der Vorlage. Er übernimmt `pageMap`; seine eigenen Einschübe verschieben nur
  die eigenen Seiten.

## 7. Hürden

| Hürde | Lösung |
|---|---|
| Kopfzeile wächst | einmal je Vorlage messen und speichern (§2) |
| Browser-Höhe ≠ Druck-Höhe | Absatzformate aus der Vorlage; Prüfbestand je Bausteinart; Druck übernimmt Umbrüche, Überlauf wird gemeldet |
| Formeln, Quizze im Druck anders | Höhe im Prüfbestand vergleichen; nötigenfalls Druckdarstellung an die Bildschirmhöhe anpassen |
| Lange Tabelle | Umbruch zwischen Zeilen (Stufe 4), vorher Tabelle als Ganzes |
| Langer Absatz über Seitenende | Stufe 1: ganzer Absatz auf neue Seite; Stufe 4: zeilengenau (Range-Rects) |
| Vorschau eingeklappt | Rechnung braucht ein Blatt im DOM → unsichtbares Messblatt, unabhängig von der Vorschau |
| Lösungen an/aus | eigene `pageMap` je Variante |

## 8. Stufen – jede lokal mit echter Klassenarbeit geprüft, dann eine Fassung

1. **Vorlage messen und speichern** (Server, Renderer): `bodyTopCm`, Absatzformate; `pageModel` in
   context/.zlm/`get_templates`; Nachmess-Lauf für vorhandene Vorlagen. Test: Grundvorlage, Klassenarbeit-
   Vorlage alt/neu.
2. **`page-layout.js`** mit Regeln und Tests (Node, feste Höhen) + Messblatt.
3. **Modul-Editor:** Linien und Kopfzeile 1/N aus `pageMap`.
4. **Druck übernimmt `pageMap`** + Überlaufmeldung; Prüfbestand: App-Seiten = PDF-Seiten.
5. **Vorschau und Stift-Editor** mit Seiten und Kopfstreifen.
6. Feinheiten: Tabellen zeilenweise, Absätze zeilengenau.

Prüfen vor jedem Push: App + Renderer lokal, Kopie der Klassenarbeit Datenbanken mit beiden Vorlagen,
Puppeteer-Bilder von Bearbeitungsfeld, Vorschau, Stift-Editor; erste Bausteine jeder Seite und N gegen das
PDF. Prüfdokument bleibt in `worksheet-renderer/tests/pagemap/`.

## 9. Entscheidungen (2026-12-03) und Vorschlag

1. **Feste Umbrüche ja – aber nur vor Bausteinen, die die App ganz auf die nächste Seite schiebt**
   (Bild, Quiz, Formel, Schreibfeld, Überschrift samt Folgebaustein, manueller Umbruch).
   Beginnt eine Seite **mitten** in einem Baustein, setzt der Druck dort keinen festen Umbruch:
   LibreOffice teilt Tabelle bzw. Absatz selbst (beides kann es zuverlässig), die App hat dieselbe
   Stelle vorher vorhergesagt.
2. **Blöcke werden geteilt statt verschoben** (kein Platzverlust auf Papier):
   - Tabellen zwischen Zeilen, Kopfzeile wiederholt (Druck: `repeat-header`, App: Zeilenlage messen).
   - Lange Absätze zwischen Zeilen, mind. 2 Zeilen je Seite (Druck: Schusterjungen/Hurenkinder = 2,
     App: Zeilen über `Range.getClientRects()`).
   - Listen zwischen Punkten, Kästen/Spalten zwischen inneren Bausteinen.
   - Die Teilung ist **nur Darstellung** – das Dokument wird nicht in zwei Bausteine zerlegt (sonst wandert
     beim Weiterschreiben die Schnittstelle mit). Wer wirklich zwei Blöcke will: Befehl „Hier teilen“.
   - Unsicherheit: Zeilenfall Browser vs. LibreOffice kann um eine Zeile abweichen → Überlaufprüfung im
     Druck (§4) und Prüfbestand. Stufen 4/6 entfallen als „später“: Teilen gehört in Stufe 2.
3. **Offline:** Maße (`pageModel`, inkl. gemessener Kopfzeile) werden in der .zlm mitgespeichert. Neue
   Dokumente ohne eigene Vorlage nutzen die Grundvorlage, deren Maße fest in der App stehen. Mindesthöhe
   nur noch als Notbehelf für eine Vorlage, die nie gemessen wurde (alte .zlm vor dieser Änderung).

## 10. Leerfelder: Papier sparen oder Platz zum Schreiben (Nutzer, 2026-12-03)

Beobachtung: iPad-Schüler schätzen große Karo-/Leerfelder; Schüler mit Ausdruck schreiben oft ohnehin auf
eigenes Papier. Darum hängt die Größe der Leerfelder vom Ziel ab:

| Ziel | Leerfelder (Schreibfelder, Karo, Antwortlinien, Platz in Quizzen) |
|---|---|
| **Papierdruck** (Vorgabe) | ausgespart – nur Hinweis „Antwort auf eigenem Blatt“ bzw. eine Zeile |
| **GoodNotes-Heft / Stift-Editor** | volle Größe, eher größer (Karo bis Seitenende möglich) |
| Druck „zum Ausfüllen“ (Wahl im Druckdialog) | volle Größe wie heute |

- Leerfelder sind eigene Bausteine (Schreibfeld, Karo) → für die Seitenrechnung ist das nur eine andere Höhe je
  Ziel; die App rechnet je Ziel eigene Seiten (wie Arbeitsblatt/Lösung).
- Quizze im Papierdruck: kompakt (Fragen, Auswahl ankreuzbar, ohne große Felder) oder weglassen mit QR-Code –
  noch zu entscheiden.
- Vorgabe je Dokument überschreibbar (z. B. Klassenarbeit: immer zum Ausfüllen).
- **Im Druckdialog immer wählbar:** „Leerfelder: mit / ohne“. Die Vorgabe dafür stellt **jede Lehrkraft
  selbst** in ⚙️ ein (Lehrkräfte arbeiten sehr unterschiedlich) – wie die Kopfzeile der Vorlage
  (`inkTemplateHead`). Reihenfolge: Auswahl im Dialog > Vorgabe des Dokuments > Vorgabe der Lehrkraft.
