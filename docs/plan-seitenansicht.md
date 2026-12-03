# Plan: Seitenansicht – gleiche Seiten in Modul-Editor, Stift-Editor und Druck

Stand 2026-12-03. Ausgangslage: Seitenansicht zurückgesetzt auf e9f0e00 (Linien „Seite n“, eine Kopfzeile).
Markieren von Bausteinen, Bildhöhe, `get_templates` bleiben.

## 1. Grundsatz

**Der Druck (LibreOffice-PDF) ist die einzige Quelle für Seiten.** Kein Teil der App rechnet Seitenumbrüche
selbst aus. Alle Ansichten zeigen nur an, was das PDF sagt.

Warum: Der Browser setzt Text anders als LibreOffice (Schrift-Metrik, Zeilenhöhe, Silbentrennung, Formeln,
„Absatz zusammenhalten“, Tabellenzeilen nicht trennen, wachsende Kopfzeile). Jede eigene Rechnung weicht
irgendwo ab – das waren die Fehler der letzten Tage.

## 2. Welche Maße sind wo bekannt

| Maß | Quelle | Wer kennt es heute | Zuverlässig? |
|---|---|---|---|
| Papiergröße, Ränder | Vorlage .ott (`styles.xml`) | Server `template-page.ts`, `get_templates` | ja |
| Kopf-/Fußzeile Mindesthöhe | Vorlage (`fo:min-height`) | Server | nur Mindestwert |
| Kopfzeile tatsächlich | erst beim Setzen durch LibreOffice | niemand | **nur im PDF** |
| Satzhöhe einer Seite | folgt aus Kopfzeile tatsächlich | geschätzt | **nur im PDF** |
| Höhe jedes Bausteins | LibreOffice beim Setzen | Browser schätzt | **nur im PDF** |
| Wo eine Seite endet | LibreOffice | Browser schätzt | **nur im PDF** |
| Seitenzahl n/N in der Kopfzeile | Feld in der Vorlage | PDF | ja (im PDF) |

Folgerung: Alles unterhalb der Zeile „Ränder“ kann nur das PDF verlässlich liefern.

## 3. Ablauf (Zielbild)

1. **Renderer setzt Marken:** `make_worksheet.py` legt am Anfang jedes Bausteins der obersten Ebene ein
   ODF-Lesezeichen mit seiner Baustein-ID an (`lm-<id>`). Unsichtbar, ändert den Satz nicht.
2. **PDF mit Zielen:** LibreOffice exportiert Lesezeichen als benannte Ziele
   (`ExportBookmarksToPDFDestination`). Jedes Ziel enthält Seite und y-Lage.
3. **Seitenkarte:** Der Server liest die Ziele aus (pypdf bzw. pdf.js im Browser) und liefert
   `{ pages: N, page: {Ränder, bodyTopCm}, starts: [{id, page, yCm}], heads: [Streifen je Seite] }`.
   Einmal je Inhaltsstand (Hash aus Spec + Vorlage) – im Cache.
4. **Anzeigen ohne Rechnen:**
   - Modul-Editor-Bearbeitungsfeld: Linie „Seite n“ vor jedem Baustein mit `page` > Vorgänger.
   - Vorschau / Stift-Editor: Abstandhalter + Kopfstreifen n/N genau vor diesen Bausteinen.
   - Kopfzeile oben: Streifen von Seite 1 aus derselben Karte.
5. **Während des Tippens:** alte Karte bleibt stehen, Hinweis „Seiten werden aktualisiert …“;
   neue Karte nach ~2 s Pause (wie heute die Vorschau-PDF).

Ein Baustein, der über eine Seite läuft (lange Tabelle, langer Text): erste Stufe Linie davor;
zweite Stufe: auch Zeilen-/Zeilenpositionen innerhalb (Lesezeichen je Tabellenzeile/Absatz in Kästen).

## 4. Hürden und Lösung

| Hürde | Lösung |
|---|---|
| Kopfzeile wächst über Mindesthöhe | kommt nicht mehr vor: Lage der ersten Marke im PDF = Textbeginn |
| Seitenumbruch am Dokumentanfang erzeugt keine Seite | entfällt: wir rendern das echte Dokument, kein Leerblatt |
| Baustein-ID fehlt (alte Dokumente) | Server vergibt beim Rendern IDs wie `pm-ids.js`; Karte nur für Bausteine mit ID |
| Lesezeichen in Tabellen/Spalten/Kästen | erste Stufe nur oberste Ebene; Behälter als Ganzes |
| LibreOffice-Lauf dauert 1–3 s | Cache je Hash, Entprellen, alte Karte sichtbar lassen |
| Renderer offline (.zlm, Standalone) | kein PDF → wie heute nur manuelle Umbrüche, Hinweis „Seiten nur mit Server“ |
| Stift-Editor: Schüler-Striche hängen an Koordinaten | Seitenkarte ändert nur Abstandhalter **zwischen** Bausteinen; Striche hängen schon heute am Baustein (prüfen in Stufe 3) |
| Lösungen ein/aus ändern die Seiten | Karte je Variante (Arbeitsblatt / Lösung), Teil des Hashes |
| Quizze sehen im Druck anders aus als am Bildschirm | Abstandhalter gleicht aus: Bildschirm-Höhe egal, nur der Seitenbeginn zählt |

## 5. Stufen (jede einzeln eingespielt, vorher lokal geprüft)

1. **Renderer:** Lesezeichen je Baustein + PDF-Ziele; Test im Renderer: Seite je ID stimmt mit
   `pdftotext -bbox` überein (Klassenarbeit-Nachbau, Grundvorlage, Vorlage mit hoher Kopfzeile).
2. **Server:** Endpunkt `POST /api/worksheets/pagemap` (Spec, moduleId, Variante) → Karte, mit Cache;
   Jest-Test mit festem PDF.
3. **Modul-Editor:** Linien „Seite n“ im Bearbeitungsfeld + Kopfzeile oben (1/N) aus der Karte.
4. **Vorschau:** Seiten mit Kopfstreifen aus der Karte.
5. **Stift-Editor:** dieselbe Karte; Striche/Zeichnungen prüfen.
6. Aufräumen: Schätzung in `page-breaks.js` bleibt nur für offline.

## 6. Prüfen vor jedem Einspielen

- Lokal App + Renderer starten, Kopie der Klassenarbeit (Datenbanken) mit eigener Vorlage
  mit hoher Kopfzeile und der Grundvorlage öffnen.
- Bilder (Puppeteer) von Bearbeitungsfeld, Vorschau, Stift-Editor; Seitenzahl und erster Baustein
  jeder Seite gegen das PDF vergleichen. Erst wenn alle drei gleich sind: pushen.
- Ein Testdokument dazu bleibt im Repo (`worksheet-renderer/tests/pagemap/`) als Prüfbestand.

## 7. Offene Fragen an den Nutzer

1. Reicht in Stufe 3 eine Linie vor dem Baustein, auch wenn eine lange Tabelle mitten auf der Seite
   umbricht (genaue Stelle erst Stufe „zweite Stufe“)?
2. Offline (.zlm ohne Server): nur manuelle Umbrüche anzeigen – einverstanden?
