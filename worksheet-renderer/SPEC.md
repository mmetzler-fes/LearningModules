# Spec-Format der Arbeitsblätter

Gilt für `tools/make_worksheet.py`, `tools/make_script.py` und den Renderer-Dienst.
Fachliche und redaktionelle Vorgaben gehören nicht hierher, sondern in das Projekt
mit den Kursen (z. B. dessen `CLAUDE.md`).

## Spec-Format

`kurs.yaml` liefert die Vorgaben (Vorlage, Titelmuster, Kursname), die Spec
ergänzt nur noch das Blatt:

```yaml
nummer: 6                       # Nummer im Kurs
titel: Verzweigungen            # ergibt mit dem Titelmuster den Kopfzeilentitel
slug: 06_verzweigungen          # optional, sonst der Ordnername

content:
  - type: section               # Überschrift Ebene 1 -> "1."
    text: …
  - type: task                  # Überschrift Ebene 2 -> "1.1"
    title: …
    text: …                     # optionaler Einleitungstext
    blocks: [ … ]               # verschachtelte Blöcke
    points: 6                   # optional: Punkte, gedruckt „(6 P)“; die Quizze darin teilen sie sich
  - type: subtask               # Ebene 3 -> "1.1.1" (points wie bei task)
  - type: text                  # Fließtext; Leerzeile trennt Absätze
  - type: list
    items: [ … ]
  - type: code                  # Monospace, grau hinterlegt
    caption: "datei.html"       # optional, kursiv darüber
    code: |-                    # entweder Code inline …
      …
    file: quellcodes/x.html     # … oder aus einer Datei
    from_line: 5                # optionaler Zeilenausschnitt
    to_line: 20
    size: 8                     # optional: Schriftgröße in pt (7–12), sonst die der Vorlage „Quelltext“ (9)
  - type: image                 # Bild (PNG/JPEG/SVG), Höhe aus dem Seitenverhältnis
    file: quellen/schaltung.svg
    width: 9cm
    caption: "Brückenschaltung"    # Zeichenvorlage „Abbildung" (Arial fett 8 pt)
  - type: table                 # Spaltenbreiten und Schriftgröße berechnet der
    caption: "Operatoren"       # Renderer aus dem Inhalt; die Tabelle wird nie
    header: [Operator, Bedeutung]   # über einen Seitenumbruch getrennt
    rows:
      - ["==", "prüft auf Gleichheit"]
  - type: formula               # freistehende Formel als Formeleditor-Objekt
    latex: '\frac{U_a}{U_e} = \frac{X_C}{\sqrt{R^2 + X_C^2}}'   # LaTeX (Mathe-Modus, ohne $)
    mathml: '<math …>…</math>'  # setzt die App beim Druck (Temml); ohne steht die Quelle als Text da
    math: '{U_a} over {U_e} = …'   # ältere Schreibweise: StarMath statt latex
    align: center               # optional; center (Vorgabe) oder left
    text: "…"                   # optionaler Ersatztext, siehe Fallstricke
  - type: note                  # kursiver Hinweis
    text: …
  - type: solution              # Arbeitsblatt: ausgeblendet; Lösungsblatt: rot über dem Karo
    title: "Lösung:"
    blocks: [ … ]
  - type: karo                  # Schreibfeld zum handschriftlichen Eintragen
    lines: 6                    # Höhe in Karozeilen à 0,5 cm
    width: 8cm                  # optional: Breite (0,5-cm-Schritte), sonst die Satzbreite
    pattern: linien             # optional: karo (Vorgabe) | linien (alle 1 cm) | leer (nur Rahmen) | frei (unsichtbar, nur Platz)
  - type: spacer                # nur Leerraum, ohne Raster
    lines: 4
  - type: pagebreak
  - type: toc                   # Inhaltsverzeichnis (Writer): Nummer, Titel, Seitenzahl
    levels: 2                   # optional: 1–3 Ebenen (Vorgabe 2)
    title: Inhaltsverzeichnis   # optional, leer = ohne Überschrift; gefüllt per update_indexes.py (UNO)
  - type: heading               # Überschrift OHNE Nummer, zählt nicht mit
    level: 1                    # 1–3 (wie section/task/subtask)
    text: Vorwort
  - type: box                   # Kasten mit Rahmen, darin beliebige Blöcke
    title: Merke                # optional, fett
    shaded: true                # optional, grau hinterlegt
    blocks: [ … ]
  - type: quiz                  # nur LearningModules: Modul aus demselben Lernthema
    module: <Modul-ID>          # im Durchlauf direkt im Blatt; im Druck setzt die App
    title: Kurzquiz Ohm         #   QR-Code und Adresse ein; hier nur ein Hinweis
    scale: 0.8                  # optional: Größe im Blatt (0.5–1.5), nur online
```

### Erweiterungen

```yaml
  - type: text
    align: center               # left | center | right | justify
    text: |-
      **fett**, *kursiv*, ***beides***, ++unterstrichen++, ~~durchgestrichen~~,
      `code`, x^{2}, CO_{2}, [Link](https://example.org), Formel $I = \frac{U}{R}$
      Zeile mit Backslash am Ende\
      erzwingt den Umbruch.
  - type: list
    ordered: true               # 1. 2. 3. (zweite Ebene a) b) c))
    items:
      - Punkt
      - text: Punkt mit Unterpunkten
        items: [a, b]           # bis zu 3 Ebenen
  - type: table
    header: [{text: Gruppe, colspan: 2}, Wert]
    rows:                       # nur sichtbare Zellen nennen, wie in HTML
      - [{text: A, rowspan: 2}, a1, "1"]
      - [a2, "2"]
  - type: table                 # Bilder in Zellen (Baustein links, Diagramm rechts):
    rows:                       # unter dem Text der Zelle; die Spalte wird so breit
      - [{text: "Netzwerk 1:", images: [{file: ton.png, width: 6cm}]},   # wie das Bild
         {images: [{file: diagramm.png, width: 9cm}]}]
  - type: table                 # feste Spaltenbreiten (leer = automatisch, teilt
    header: [Begriff, Erklärung, Seite]   # sich den Rest) und Mindesthöhen je Zeile
    rows:                       # (Kopfzeile zuerst); in cm oder mm
      - [OPV, Operationsverstärker, "3"]
    widths: [3cm, "", 1.5cm]
    heights: ["", 2cm]
  - type: columns               # Inhalte nebeneinander (2–4 Spalten, randlos),
    blocks:                     # z. B. Schaltung links, Wertetabelle rechts;
      - type: column            # je Spalte beliebige Bausteine, width optional
        width: 9cm              # (leer = teilt sich den Rest)
        blocks: [{type: image, file: schaltung.png, width: 8cm}]
      - type: column
        blocks: [{type: table, header: [C, B, A, X], rows: [["", "", "", ""]]}]
  - type: table                 # Tabelle in der Tabelle: Bausteine einer Zelle
    rows:                       # unter `blocks` (nach Text und Bildern)
      - - Schaltung links
        - text: "Wertetabelle:"
          blocks: [{type: table, header: [C, B, A, X], rows: [["", "", "", ""]]}]
  - type: text                  # Abstand vor/nach (cm 0–3), erste Zeile (cm −3…3)
    spaceBefore: 0.6
    spaceAfter: 1
    firstLine: -0.5
    text: Hängender Einzug …
  - type: table                 # Tabelle als Ganzes: Breite (cm 2–17), Lage
    width: 9                    # (left, center, right), Abstand oben/unten
    position: center            # (cm 0–3), Innenabstand der Zellen (cm 0–1)
    spaceBefore: 0.5
    padding: 0.3
    rows: [[a, b]]
  - type: text                  # Einzug in cm (bis 6), Zeilenabstand 1/1.15/1.5/2;
    indent: 2                   # im Text Farben: [Text]{blau}, [Text]{hl-gelb},
    lineHeight: 1.5             # [Text]{blau,hl-gelb} – blau, gruen, orange,
    text: "[Wichtig]{blau}"     # lila, grau; Hervorhebung gelb, gruen, blau, rosa
  - type: list                  # marker: dash, arrow, square, check (☐);
    marker: check               # nummeriert: numbering a (a) b)) oder i (i. ii.)
    items: [Aufgabe 1, Aufgabe 2]
  - type: table                 # Rahmenfarbe (lineColor: schwarz, grau, blau,
    lineColor: blau             # gruen, orange, lila), Zellenhintergrund
    rows: [[{text: a, background: gelb}]]   # (grau, gelb, gruen, blau, rosa)
  - type: table                 # Linien: Stärke in pt (0.25–6), Art solid,
    lineWidth: 1.5              # dashed oder dotted
    lineStyle: dashed
    rows: [[a, b]]
  - type: table                 # Ausrichtung aller Zellen (left, center, right);
    align: left                 # eine Zelle kann eigene haben. Ohne Linien
    valign: middle              # senkrecht: top, middle, bottom (auch je Zelle)
    border: false               # (border: false) ist sonst zentriert.
    rows:
      - [Name, {text: "3,50 €", align: right}]
  - type: table                 # Bild neben dem Text der Zelle statt darunter
    rows:
      - [{text: Schließer, beside: true, images: [{file: schliesser.svg, width: 0.6cm}]}, betätigt, "1"]
  - type: table                 # Kopfspalte: erste Spalte wie die Kopfzeile
    headerColumn: true
    rows:
      - [Spannung, U, V]
  - type: table                 # Abbildungen nebeneinander: ohne Linien, zentriert
    border: false
    rows:
      - [{images: [{file: a.png, width: 5cm}]}, {images: [{file: b.png, width: 5cm}]}]
      - ["**Abbildung 1**", "**Abbildung 2**"]
  - type: image
    file: schaltung.png         # in der App: src (data: oder Nextcloud-Link)
    width: 6cm
    float: left                 # left | right: folgende text/list/note stehen daneben
    border: true                # center: eigene Zeile, mittig
```

```yaml
  - type: group                 # Zeichenrahmen: Bilder und Textfenster an fester Stelle
    width: 16.5cm               # wie ein Bild: 16,5 cm füllt im Querformat die Zeile
    ratio: 0.45                 # Höhe ÷ Breite des Rahmens
    align: center               # left | center | right – ohne: wie der Text der Vorlage
    border: true                # Rand um den Rahmen
    caption: "Balkonkraftwerke" # optional, darunter
    items:                      # Lage und Größe in Prozent des Rahmens
      - {file: a.jpg, x: 0, y: 0, w: 48, h: 100}     # in der App: src statt file
      - {file: b.jpg, x: 52, y: 10, w: 48, h: 80}
      - text: "**Wechsel**richter"                   # Textfenster (Zeilen mit \n)
        size: 12                # pt bei der angegebenen Breite (wächst mit)
        align: center           # left | center | right
        color: weiss            # weiss, blau, gruen, orange, lila, grau (ohne: schwarz)
        fill: gelb              # Hintergrund: weiss, grau, gelb, gruen, blau, rosa
        border: true
        x: 52
        y: 0
        w: 48
        h: 10
```

Im Druck ist der Zeichenrahmen eine echte Gruppe (`draw:g`, als Zeichen
verankert): Bilder als Bildrahmen, Textfenster als Rechteck-Formen mit Text in
der Schrift der Vorlage. In LibreOffice als Ganzes zu verschieben,
„Gruppierung aufheben“ gibt die Teile frei. Breiter als die Seite und höher
als eine Seite (mit Überschrift) wird er nicht; die Schrift der Textfenster
wächst bzw. schrumpft dabei mit.

Im Text: `[Text]{14pt}` setzt die Schriftgröße (8, 9, 10, 11, 12, 14, 16, 18, 20,
24, 28, 32, 36 pt), auch zusammen mit Farbe und Hervorhebung: `[Text]{blau,hl-gelb,14pt}`.

Bilder (`image`) ohne `float` haben `align: left | center | right` (eigene
Zeile); ohne Angabe stehen sie wie der Text der Vorlage.

Ein Bild mit `float: left/right` bildet mit den direkt folgenden Text-,
Listen- und Hinweisblöcken eine randlose zweispaltige Gruppe – im Druck eine
Tabelle, online nebeneinander. So kann nichts Nachfolgendes das Bild verdecken.

### Verweise (nur in LearningModules)

`{{blatt:06_verzweigungen}}` → aktuelle Nummer, `{{blatt:a..b}}` → Bereich,
`{{titel:…}}` → Titel. Beim Export als Kurs werden sie durch die Nummern
ersetzt.

`file:`-Pfade werden in dieser Reihenfolge gesucht: Ordner der Spec →
Kursordner → Projektwurzel. Also `code/vorlage.html` neben der Spec oder
`quellcodes/addition1.html` im Kurs.

Die Nummerierung erzeugt LibreOffice aus der Gliederungsebene – nie „Aufgabe 3"
in den Titel schreiben.

## Lösungsblatt

Im Lösungsblatt wird jeder `solution`-Block dem davorstehenden `karo`-Block als
Overlay zugeordnet: rote Schrift in einem transparenten Rahmen über dem Raster.
Das Raster wächst dafür bis `KARO_MAX_ROWS` mit; längere Lösungen stehen
darunter. Deshalb sollte auf jede Aufgabe mit Lösung auch ein `karo`-Block folgen.

## Wie ein Skript entsteht

Ein Skript (Kompendium) fasst die Arbeitsblätter eines Themas zum Nachlesen
zusammen – gleicher Stoff, nur ohne Karopapier zum Eintragen.

1. `kurse/<kurs>/skripte/<name>.yaml` listet Titel und Blätter auf.
2. `make skript` rendert nach `build/<kuerzel>/Skript_<Thema>.odt` und
   `…_Lösung.odt`; darin sind die Musterlösungen rot sichtbar.

```yaml
titel: Mikrocontroller programmieren – Grundlagen
slug: Skript_Grundlagen        # optional, sonst Skript_<Dateiname>
kopfzeile: Arduino (ESP32) – Grundlagen    # optional, sonst "<Kurs> – <titel>"
blaetter:                      # Reihenfolge im Skript; oder: alle
  - 01_mikrocontroller_erste_led
  - 02_digitale_ausgaenge
```

Vorlage (`skript_template`) und `autor` stehen in der `kurs.yaml`. Die
Gliederung rutscht gegenüber dem Arbeitsblatt eine Ebene tiefer: Ebene 1 ist
der `titel` des Blatts, Ebene 2 sein „Schritt n – …", Ebene 3 die Aufgabe.
Titelseite, Kopfzeile und Inhaltsverzeichnis kommen aus der Vorlage; die
Verzeichniseinträge und ihre Seitenzahlen erzeugt der Renderer (Ebene 1 und 2).

## Fallstricke

* YAML: Listeneinträge mit Komma oder Doppelpunkt in Anführungszeichen setzen.
  Das Komma gehört **in** die Anführungszeichen.
* Formatvorlagennamen mit Leerzeichen findet odfpy nicht (deshalb
  `LösungQuelltext` statt `Lösung Quelltext`).
* Innerhalb von Textrahmen wendet LibreOffice **keine** benannten Formatvorlagen
  aus `styles.xml` an. Vorlagen für Rahmeninhalte müssen automatische Vorlagen
  sein (`doc.automaticstyles`).
* Bilder in einer Musterlösung erscheinen **nicht** im Overlay über dem
  Karoraster (im Rahmen wird der Bildrahmen nicht dargestellt). Ein `solution`
  mit `image` gehört deshalb in einen eigenen Block **ohne** unmittelbar
  davorstehendes `karo` – dann steht er im Arbeitsblatt ausgeblendet an seiner
  Stelle und wird im Lösungsblatt sichtbar.
* Zusammenhalten beim Seitenumbruch: Ein Codeblock bis 40 Zeilen bricht nicht
  über die Seite; der Absatz direkt davor („Beispiel: …“) bleibt bei ihm, ebenso
  jeder Absatz, der mit „:“ endet oder ganz fett ist (`**Aufgaben**`), beim
  folgenden Baustein. Eine Aufgabe in
  `columns` (Text links, Bild rechts) rückt mit ihrem Karoraster gemeinsam um;
  die Zeile der Spalten (auch bei `float`) bricht nie über die Seite.
* In Codeblöcken bleiben Leerzeichenkolonnen erhalten (`<text:s>`), damit
  ausgerichtete Kommentare nicht verrutschen. Kästchen- und Pfeilzeichen
  (`│ └ ← →`) stammen aus einer Ersatzschrift anderer Breite und zerstören die
  Ausrichtung – in Codeblöcken nur ASCII (`| + - <--`) verwenden.
* Tabellen bekommen ihre Spaltenbreiten aus dem Inhalt (längster Text als
  Wunsch-, längstes Wort als Mindestbreite) und rutschen bei viel Umbruch auf
  10 oder 9 pt. Wer eine Tabelle schmaler haben will, kürzt also den Text in
  der breitesten Spalte – Breiten von Hand gibt es nicht.
* Formeln (`type: formula`) sind echte Formeleditor-Objekte: eine Formel je
  Absatz. Neue Formeln stehen in LaTeX (`latex`: `\frac{…}{…}`, `\sqrt{…}`,
  `x^2`, `U_{ges}`, `\cdot`, `\pi`, `\text{V}`). Der Renderer liest kein
  LaTeX: Die App (LearningModules bzw. lm-editor) wandelt es mit Temml in
  MathML und schickt es als `mathml` mit. Der Renderer übersetzt das MathML in
  StarMath (`tools/mathml_starmath.py`) – den MathML-Import von LibreOffice
  stören Akzente, Unterklammern, Durchstreichen, `|x|` und leere Elemente,
  StarMath setzt all das, und die Formel bleibt in LibreOffice bearbeitbar.
  Nur was sich nicht übersetzen lässt, geht als MathML hinein. Im
  Lösungsblatt rot (`color red`).
  Fehlt `mathml` (etwa bei einer Spec direkt aus dem Kurs-Projekt), steht die
  LaTeX-Quelle als Text da. Ältere Formeln in StarMath (`math`: `over`,
  `sqrt{…}`, `^2`, `_C`, `cdot`, `%pi`, `left( … right)`, Text in
  Anführungszeichen) bleiben gültig; der Editor schreibt sie beim Bearbeiten
  in LaTeX um. Formeln im Fließtext stehen in `$…$` (wie bei Pandoc: kein
  Leerzeichen innen am Rand, dahinter keine Ziffer – „5 $“ bleibt Text, `\$`
  ist ein Dollarzeichen); ihr MathML schickt die App oben in der Spec mit
  (`inlineMathml`: LaTeX → MathML), sie werden zu Formelobjekten in der Zeile.
  Der Rahmen bekommt bewusst
  keine Größe – LibreOffice rechnet sie beim Laden aus der Formel aus. Im
  Fließtext (mitten im Satz) gibt es keine Formeln; dort bleibt die
  Schreibweise mit `√( … )` und `_C`.
* Im Lösungsrahmen über dem Karoraster stellt LibreOffice weder Bilder noch
  Objekte dar. Eine Formel in einem `solution`-Block wird dort deshalb durch
  ihren Ersatztext ersetzt (aus `text:` oder automatisch aus der Formel
  abgeleitet, bei LaTeX aus dem MathML); im Arbeitsblatt, im Skript und außerhalb von Lösungen steht das
  Objekt selbst. Rechenwege in Lösungen schreibt man daher weiter als Text.
* Tiefgestellte Indizes für Formelzeichen: `n_S` wird zu n mit tiefgestelltem
  S, mehrbuchstabige Indizes in geschweifte Klammern (`P_{Schlupf}`). Ohne
  Klammern ist die Basis genau ein Buchstabe, dem kein Wortzeichen vorausgeht –
  Bezeichner wie `to_line`, `AB_Vorlage` oder `01_drehfeld` bleiben also
  unangetastet. Mit Klammern wirkt `_{…}` nach jedem Zeichen (`CO_{2}`). In
  Codeblöcken wird nichts umgesetzt; im Fließtext schreibt `\_` einen
  gewöhnlichen Unterstrich (`c\_str()`). Nicht indiziert werden Bezeichnungen,
  die nur so *aussehen* wie ein Formelzeichen: Klemmen und Betriebsmittel
  (`U1, V1, W1`, `L1`, `Q11`), Normreihen und Klassen (`E12`, `IE2`, `S1`) und
  Schaltungsnamen (`RC`-Tiefpass).
* Auszeichnung wirkt nur am Wortrand: `8*7` oder `a**b` bleiben, wie sie sind.
  Hochgestellt nur mit Klammern (`x^{2}`) – `10^9` bleibt eine Schreibweise.
  Ein Backslash schreibt das Zeichen selbst (`\*`, `` \` ``, `\[`).
* Zeilenumbrüche im Fließtext: Ein einfacher Umbruch der Spec ist meist nur
  Satzspiegel und wird zum Leerzeichen. Er bleibt aber als Zeilenumbruch
  erhalten, wenn die Zeile kürzer als 70 Zeichen ist, die Folgezeile mit einer
  Aufzählung („b) …", „2. …") beginnt, beide Zeilen mit einer Zuweisung
  beginnen (`X = …`, `x := …`), die Zeile mit „:" endet und die Folgezeile
  eingerückt ist, oder eine der Zeilen Lücken aus mehreren Leerzeichen hat
  (`text_lines` in `make_worksheet.py`). Rechenzeilen also einfach
  untereinander schreiben.
* Mehrere Leerzeichen bleiben im Dokument erhalten (`<text:s>`) – auch
  Einrückungen am Zeilenanfang. Formel und Einheit trennt man mit Komma und
  drei Leerzeichen: `J = I / A,   [J] = A/mm²`; mehrere Formeln in einer
  Zeile mit einer breiteren Lücke.
* Bilder in der Vorlage gehören als PNG hinein, nicht als eingebettetes PDF.
  Aus einem PDF-Bild übernimmt LibreOffice beim Export zwar den Zeichenbefehl
  `/a0 gs`, nicht aber dessen Definition; strenge Betrachter (OneNote) lassen
  die Grafik dann weg. Ein Logo als PDF in der Schulvorlage lässt sich in deren
  `.patch.yaml` über `dateien:` durch ein PNG ersetzen. Prüfen lässt sich das mit `pdftoppm`: Meldet es
  „ExtGState 'a0' is unknown", steckt wieder ein PDF-Bild in der Vorlage.
* PDF-Erzeugung nur gesammelt in einem `soffice`-Aufruf: Läuft schon eine
  LibreOffice-Instanz, kehrt ein zweiter Aufruf ohne Fehlercode und ohne
  Ergebnis zurück.
* Im Skript gibt es kein Karoraster: Dort bleiben die Lösungen an ihrem Platz
  (`ctx["skip"]`), statt in ein Overlay über dem Raster zu wandern.
* Nach jeder Änderung neu bauen und die Seitenzahl prüfen.
