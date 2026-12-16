# Dokumente: Arbeitsblätter, Klassenarbeiten, Texte

Der Modultyp **📄 Dokument** verbindet beides: Ein Dokument ist in der App eine
gut lesbare Seite (auch auf dem Handy) und lässt sich als **druckfertiges
Arbeitsblatt mit Lösungsblatt** ausgeben – als LibreOffice-Datei (.odt) oder
PDF, in deiner Schulvorlage. Ein Dokument ist ein Modul wie jedes andere: Es
steht in einem Lernthema, lässt sich teilen, sichern und Schülern zeigen.

Dokumente sind eine Funktion in Entwicklung. Sie erscheinen erst, wenn der
Admin sie freigeschaltet hat (siehe [Benutzerverwaltung](benutzerverwaltung.md#funktionen-in-entwicklung)).

## Ein Dokument anlegen

**➕ Neues Modul** → Modultyp **📄 Dokument**, dazu die Art:

- **Arbeitsblatt** – nummeriert (1.1, 1.2 …), mit Karopapier und Lösungen,
- **Klassenarbeit** – ohne Nummer, eigene Vorlage möglich, **für Schüler gesperrt**
  ([Klassenarbeiten schützen](notebooks.md#klassenarbeiten-schuetzen)),
- **Text** – zum Lesen, ohne Nummer.

Der Editor startet im Modus **✏️ Bearbeiten** – wie ein Textprogramm:

- **Absatzart** links in der Leiste: Text; mit Nummer **§ Abschnitt** (1.),
  **Aufgabe** (1.1), **Teilaufgabe** (1.1.1); ohne Nummer **Überschrift 1, 2
  und 3**; als Liste **• Aufzählung** und **1. Nummerierung**; Hinweis. Sie
  gilt für alle markierten Absätze, auch in Tabellenzellen (dort wird jede
  Zeile ein Listenpunkt). Aus einer Liste heraus werden die markierten Punkte
  wieder Absätze der gewählten Art. Im Editor steht vor einem Abschnitt ein **§**.
- **Fett, kursiv, unterstrichen, durchgestrichen, hoch/tief**, Links,
  **🖼 Bild** (Größe, Lage, Rahmen per Klick aufs Bild). **📋 Kopieren** in der
  Bildleiste (oder Rechtsklick aufs Bild → **🖼 Bild kopieren**) legt das Bild
  als PNG in die Zwischenablage – eine SVG-Zeichnung zusätzlich als SVG –, zum
  Einfügen in LibreOffice Draw, Word oder OneNote; **⬇** speichert es als
  Datei in der Originalform.
- **▭ Zeichenrahmen:** eine Fläche, in der **Bilder und Textfenster an
  fester Stelle** stehen – im Druck eine **echte Gruppe in LibreOffice** (als
  Ganzes verschieben; „Gruppierung aufheben“ gibt die Teile frei). Anlegen über
  **➕ Einfügen → ▭ Zeichenrahmen** oder per Rechtsklick auf ein Bild → **Mit
  den folgenden Bildern gruppieren** (das Bild und die Bilder direkt darunter,
  zunächst gleich hoch nebeneinander). Doppelklick bzw. Rechtsklick → **✥
  Anordnen** öffnet den Dialog: Teile ziehen, an der Ecke größer oder kleiner
  ziehen (Bilder behalten ihr Seitenverhältnis), Pfeiltasten schieben fein;
  **T Textfenster** legt eines an – mit Text (fett, kursiv, Farben wie im
  Fließtext), Schriftgröße, Ausrichtung, Schriftfarbe, Rand und Hintergrund.
  Dazu **Breite** (skaliert alles, auch die Schrift), **Lage** des Rahmens
  (links, mittig, rechts – ohne Angabe wie der Text der Vorlage), **Rand**,
  **Bilder als Reihe**, **Nach vorn/hinten**, **Aus dem Rahmen lösen** und eine
  Unterschrift. Der Rahmen ist immer so groß wie seine Teile zusammen; im
  Browser wird er als Ganzes skaliert, auch auf dem iPad. **⊟ Gruppierung
  lösen** macht wieder einzelne Bilder und Absätze daraus.
- **Lage von Bildern:** Ohne Angabe stehen Bilder (und Zeichenrahmen) wie der
  Text der Vorlage – meist links –, im Druck wie im Browser. In der Bildleiste
  dazu: neben dem Text links bzw. rechts, eigene Zeile mittig oder **⇥ eigene
  Zeile rechts**.
- Klappmenüs wie in Google Docs:
  - **pt▾ Schriftgröße** für den markierten Text: 8, 9, 10, 11, 12, 14, 16, 18,
    20, 24, 28, 32, 36 pt oder „Standard (wie die Vorlage)“; im YAML
    `[Text]{14pt}`, mit Farbe `[Text]{blau,14pt}`. Im Druck genau diese Größe,
    in der Ansicht relativ zur Grundschrift (wächst mit A−/A+). Dieselben Größen
    gibt es für Textfenster im Zeichenrahmen und Texte im Stift-Editor.
  - **A▾ Textfarbe** (blau, grün, orange, lila, grau – kein Rot, das heißt
    „Lösung“) und **🖍▾ Hervorheben** (gelb, grün, blau, rosa); im YAML
    `[Text]{blau}`, `[Text]{hl-gelb}`, beides `[Text]{blau,hl-gelb}`.
  - **≡▾ Ausrichtung** mit Blocksatz, **↕≡▾ Zeilenabstand** (einfach, 1,15,
    1,5, doppelt), **⇤| / |⇥ Einzug** (Absätze in 1-cm-Schritten, in Listen
    Unterpunkte).
  - **•≡▾ Aufzählung** (Punkt, Strich, Pfeil, Quadrat, ☐ Checkliste) und
    **1≡▾ Nummerierung** (1. / a) / i.).
  - **T̸ Formatierung löschen** (Fett, Farbe … der Auswahl).
- **➕ Einfügen …**: **¶ Textabsatz** (ein leerer Absatz – z. B. hinter einer
  Tabelle oder einem Baustein; die Absatzart macht daraus Überschrift, Liste …),
  Schreibfeld (Platz zum Schreiben – Karo, Linien, leer mit
  Rahmen oder unsichtbar; Höhe, Breite und Muster in einem kleinen Formular,
  wieder per Doppelklick auf das Feld – oder **ziehen**: Feld anklicken, dann
  am rechten Rand die Breite, unten die Höhe, an der Ecke beides, im
  0,5-cm-Raster; bis 25,5 cm breit für **A4 quer**, im Hochformat druckt es
  höchstens die Satzbreite), Quiz aus dem Lernnotizbuch,
  **📄 PDF an dieser Stelle** (mit Freischaltung „PDF-Import“: das PDF wird
  wie bei „Übernehmen“ umgewandelt, aber eingefügt statt ersetzt), Lösung,
  Formel, Code, Tabelle, Kasten, Platz (ein unsichtbares Schreibfeld; ältere
  „Platz“-Bausteine werden beim Bearbeiten dazu), Seitenumbruch – an der
  Schreibmarke bzw. hinter dem gewählten Baustein.
- Graue **Bausteine** wählt ein Klick (blauer Rahmen). Die Leiste daran
  verschiebt (**↑ ↓**, auch Alt+↑/↓), verdoppelt (**⧉**), bearbeitet (**✏️**,
  auch Doppelklick oder Enter) und löscht (**✕**, auch Entf). **Strg+C / X**
  kopiert den gewählten Baustein als YAML; **Strg+V** setzt kopierte Bausteine
  (auch aus dem YAML-Reiter) hinter den gewählten.
- **Jedes Element als Ganzes** – Absatz, Überschrift, Liste, Kasten, Spalten,
  Baustein, Tabelle: **Rechtsklick** darauf, oben im Menü die Art (z. B.
  **¶ Absatz ▸**, **•≡ Liste ▸**, **▦ Baustein ▸**; bei Tabellen unter
  **▤ Tabelle ▸**) mit **↑ Nach oben**, **↓ Nach unten**, **⧉ Verdoppeln**,
  **✂ Ausschneiden**, **📋 Kopieren** und **✕ Löschen**. Ausgeschnitten oder
  kopiert wird als YAML – Schreibmarke setzen, **Strg+V** fügt es dahinter
  ein. In einem Kasten steht zusätzlich **▭ Kasten ▸**. **Alt+↑ / Alt+↓**
  verschiebt den Absatz (die Liste …) der Schreibmarke.
- **Tabellen** – **▤ Tabelle…** beim Einfügen: Größe im **Raster** wählen (Zeiger bzw. Finger, ein Klick fügt ein,
  bis 10 × 8) oder als Zahl eingeben (bis 20 × 100), dazu **Kopfzeile** und **Kopfspalte**. Danach drei Wege, vom Häufigen zum Genauen:
  - **Rechtsklick in eine Zelle** (oder **▤ Tabelle ▾** in der Leiste, sobald
    die Schreibmarke in einer Tabelle steht): **Zeile ▸** (darüber/darunter
    einfügen, löschen, Höhe …), **Spalte ▸** (links/rechts einfügen, löschen,
    Breite …), **Zelle ▸** (Ausrichtung, Senkrecht, Farbe, Bild neben Text),
    **Tabelle ▸** (Kopfzeile, Linien mit Stärke/Art/Farbe, Zeilen bzw. Spalten
    gleichmäßig verteilen, ganze Tabelle auswählen, ausschneiden, löschen),
    **⚙ Tabelleneigenschaften …** und **➕ Einfügen ▸**.
  - **⚙ Tabelleneigenschaften …** (Dialog, wirkt mit OK): Reiter **Tabelle**
    (Breite, Lage links/Mitte/rechts, Abstand oben/unten, Kopfzeile),
    **Umrandung** (Stärke, Art, Farbe), **Zellen** (für diese oder alle
    Zellen: Hintergrund, waagerecht, senkrecht; Innenabstand).
  - **Breite wie im Druck:** Eine Tabelle füllt die Zeile (oder die Breite aus
    den Tabelleneigenschaften). Spalten mit fester Breite behalten sie, die
    übrigen teilen sich den Rest; erst wenn jede Spalte fest ist, ist die
    Tabelle so breit wie ihre Summe. **Spalten gleichmäßig verteilen** gibt
    allen Spalten dieselbe feste Breite über die Tabellenbreite (sonst 16,5 cm);
    sind Zellen über mehrere Spalten **markiert**, heißt der Eintrag **Markierte
    Spalten gleich breit**: Nur diese teilen sich ihre gemeinsame Breite.
    **Tabelle ▸ Kopfspalte** setzt die erste Spalte wie die Kopfzeile (fett,
    hinterlegt, auch im Druck);
    **Spaltenbreiten automatisch** nimmt die festen Breiten wieder weg.
    Bearbeitung und Vorschau zeigen das gleich.
  - **Mit der Maus:** rechten Rand einer Zelle ziehen = Spaltenbreite, unteren
    Rand = Zeilenhöhe. Der Griff **⠿** links oben wählt die **ganze Tabelle**
    (blauer Rahmen) mit ↑ ↓ (Alt+↑/↓), ⧉, ✂ (Strg+X), ✕ (Entf) und bei
    inneren Tabellen **⬆ äußere**. Ist die ganze Tabelle gewählt, wirken
    Ausrichtung, Farbe usw. auf alle Zellen.
  - **Verschieben und schachteln:** ausschneiden (Griff ✂ oder Tabelle ▸
    Ausschneiden), Schreibmarke setzen, **Strg+V** – in eine Zelle (Tabelle in
    der Tabelle, im YAML unter `blocks` der Zelle) oder hinter einen Absatz.
  - **Absätze in einer Zelle:** Absatzart, Aufzählung (•≡▾) und Nummerierung
    (1≡▾) wirken auch in Zellen – z. B. Teilaufgaben markieren und als
    Absatzart **• Aufzählung** wählen. Stehen mehrere Punkte in einer Zeile,
    vorher mit Enter trennen. Steht in der Zelle eine Liste, Überschrift
    oder ein Hinweis, speichert das YAML ihren Inhalt unter `blocks` der
    Zelle, sonst als Text (jeder Absatz eine Zeile).
  - ⇤ ↔ ⇥ und ≡▾ der oberen Leiste richten in einer Zelle die Zelle aus.
    Tabellen ohne Linien sind ohne Angabe zentriert, ihre oberen Zeilen unten
    bündig (Abbildungen nebeneinander). Verbundene Zellen bleiben verbunden.
  - Im Druck gelten die Breiten genau; Spalten ohne Breite teilen sich den
    Rest. Sind alle Spalten fest, ist die Tabelle so breit wie ihre Summe.
- **¶ Absatz …** (Leiste oder Rechtsklick in einen Absatz bzw. eine Liste):
  Ausrichtung, Zeilenabstand, **Abstand vor/nach**, Einzug links und erste
  Zeile (negativ = hängend) – wirkt mit OK, auch im Druck.
- **▥ Spalten (nebeneinander)** im ➕-Menü: zwei Spalten mit gestrichelten
  Hilfslinien, in jede kommt beliebiger Inhalt – Text, Bild, Tabelle, Karo.
  Rechtsklick darin: **Spalte ▸** einfügen/löschen, Breite (oder Rand ziehen). Im Druck randlos
  nebeneinander, am Handy untereinander. Beim .odt-Import wird eine Tabelle,
  in deren Zellen weitere Tabellen stecken (Layout-Tabelle), zu Spalten.
- Eine **Lösung** gehört hinter ein Karo: Im Arbeitsblatt ist sie
  ausgeblendet, im Lösungsblatt steht sie rot über dem Karo.
- **∑ Formel** (➕ Einfügen, bearbeiten per Doppelklick): Formeln schreibt man
  in **LaTeX**, der Schreibweise, die auch KIs und Mathe-Programme verwenden –
  z. B. `I = \frac{U}{R}`, `\sqrt{R^2 + X_C^2}`, `U_{ges}`, `2 \pi f`,
  `12\,\text{V}`. Darunter zeigt eine Vorschau die gesetzte Formel (oder den
  Fehler), daneben die Lage (mittig oder links). In der .odt wird daraus ein
  echtes Formelobjekt, das sich in LibreOffice weiter bearbeiten lässt; im
  Lösungsblatt ist es rot. Ältere Formeln in der Schreibweise des
  LibreOffice-Formeleditors (StarMath, `U over R`) gelten weiter; beim
  Bearbeiten werden sie in LaTeX umgeschrieben.
- **Formel im Text:** `$` + LaTeX + `$` tippen, z. B. `$I = \frac{U}{R}$` –
  beim schließenden `$` wird die Formel gesetzt und steht dann mitten im Satz,
  im Druck als Formelobjekt in der Zeile. Doppelklick auf die Formel macht
  wieder Text daraus, zum Ändern. Beträge wie „5 $“ bleiben Text (direkt
  hinter dem ersten `$` steht dann ein Leerzeichen); `\$` schreibt ein
  Dollarzeichen.

Rechts steht die **Vorschau**, darüber die Kopfzeile, wie sie gedruckt wird.
Das Dokument steht dort auf einem Blatt in der Größe der **Druckvorlage**
(Seitenformat, Ränder und Kopfzeile aus der .ott – etwa A4 quer); gestrichelte
Linien mit **Seite 2, 3 …** zeigen, wo eine Seite voll ist – ungefähr wie im
Druck. Nach einem eingefügten Seitenumbruch wird weitergezählt. Eine andere
Vorlage im Feld „Vorlage für den Druck“ gilt in der Vorschau sofort. Die feste Leiste über
der Vorschau nennt die Zahl der Seiten und hat bei gespeicherten Dokumenten –
wie die gewöhnliche Vorschau – **✍️ Mit Stift bearbeiten** und **🙈
Beschriftung: nur für mich** (Freischaltung „Stift-Editor“). Der Stift-Editor
öffnet dabei den Stand im Editor. Er ändert das Dokument nicht – außer über
„→ In die Schülervorlage übernehmen“; dann wird das Modul gespeichert und der
Editor übernimmt den neuen Stand.
**🖨 PDF**, **⬇ .odt**, **🖨 Lösung** und **⬇ Lösung .odt** erzeugen die
Dateien vom aktuellen Stand, auch ungespeichert. **⬇ .zlm** im selben Menü
holt das gespeicherte Dokument als Datei für den lm-editor (mit eingebetteten
Quizzen, Bildern und deiner Beschriftung) – nur eigene Dokumente; zurück geht
es per Doppelklick auf die .zlm → **📓 Im Notizbuch ablegen…**.

**Neuer Editor (in Erprobung, Freischaltung „Editor neu“):** Der Reiter **✏️ Bearbeiten**
läuft dann auf Tiptap, dazu kommt ein Reiter **Ⓜ Markdown**. Vorschau, Druck und Speichern
bleiben gleich, ohne Freischaltung ändert sich nichts. Lösung, Kasten und Code bearbeitest du
direkt im Text, Strg+Z macht auch Baustein-Änderungen rückgängig. Tabellen: **▤ Tabelle** in der
Leiste oder Rechtsklick (Eigenschaften, Zeilen, Spalten, verbinden, ganze Tabelle wählen, verschieben),
Spalten und Zeilen am Zellrand ziehen. Bilder: Doppelklick öffnet einen Dialog (Breite, Lage, Rahmen,
Unterschrift, Kopieren, Speichern, Ersetzen); Rechtsklick gruppiert sie mit den folgenden. Der Griff
⠿ an der Tabelle und die Leiste direkt am Bild stecken hier in Menü und Dialog.

**Einfügen aus der Zwischenablage (Strg+V):** Text von Webseiten, aus Word oder
Google Docs behält Überschriften, Listen, Tabellen, Links, Fett und Kursiv –
Schriftart, Farben, Abstände und andere fremde Stile fallen weg. **Markdown**
wird erkannt und umgewandelt (`#`, `-`, `1.`, `**fett**`, Tabellen, Code,
`$Formel$`), auch die eigene Schreibweise für Karo-Felder, Lösungen, Kästen und
Farben (`::: {.karo lines=6}`, `[Text]{.blau}` – beschrieben in `docs/MARKDOWN.md`
des Editors). Bei reinem Text trennt eine Leerzeile die Absätze, jede andere
Zeile bleibt eine eigene Zeile. Ein kurzes Stück ohne Absatz fließt in den Text
an der Schreibmarke.

**⌨ YAML** zeigt dasselbe Dokument als Text – praktisch zum schnellen Ändern
vieler Stellen oder für Antworten einer KI. Das Format beschreibt die Datei
`worksheet-renderer/SPEC.md`. Hilfen beim Einrücken: **Enter** übernimmt die
Einrückung (nach `- ` und `:` eine Stufe tiefer), **Tab / Umschalt+Tab**
rücken markierte Zeilen ein und aus, **Strg+V** passt die Einrückung des
Eingefügten an die Schreibmarke an. Das eigene **➕ Einfügen …** setzt einen
Baustein hinter den Block, in dem die Schreibmarke steht.

**📄 Übernehmen (.odt, .docx, .pdf)** liest ein Writer-Dokument ein:
Überschriften, Absätze, Listen, Tabellen (auch verbundene Zellen), Bilder mit
ihrer Lage und Textrahmen. Formeln aus dem Formeleditor und Bilder in Tabellen
kommen nicht mit; der Editor nennt, was fehlt. Ausgeblendeter Text – so stehen die Lösungen im Arbeitsblatt – wird eine
**Lösung**, bleibt also im Blatt verborgen. **Quelltext** – Absätze in einer
Festbreitenschrift (Courier, Consolas, Liberation Mono …) oder in der Vorlage
„Quelltext“ bzw. „Vorformatierter Text“ – wird ein Code-Baustein (auch in
Tabellenzellen, Zeilen untereinander bleiben einer); einzelne Wörter darin
werden `code` im Text; eine andere Schriftgröße als 9 pt kommt mit. Die
**Schriftgröße eines Code-Bausteins** stellt der Doppelklick darauf ein
(7–12 pt) – kleiner, wenn lange Zeilen in einer schmalen Spalte umbrechen; sie
gilt in der Ansicht und im Druck. **Word-Dateien** (.docx, auch
.doc und .rtf) wandelt der Renderer vorher mit LibreOffice in eine .odt um –
das dauert einige Sekunden länger, und was LibreOffice anders darstellt als
Word, kommt so auch hier an.

**Folien** – Impress (.odp), Draw (.odg) und PowerPoint (.pptx, .ppt) – nimmt
der Knopf genauso. PowerPoint wandelt der Renderer mit LibreOffice zuerst in
eine **.odg** um (je Folie eine Seite), dann wird sie gelesen wie eine Datei
aus Draw. Je Folie: der **Titel** wird eine Überschrift (derselbe Titel auf
mehreren Folien nur einmal), eine kurze Zeile direkt darunter eine
Unterüberschrift, Textfelder werden Text und Listen (mit ihren Ebenen, fett,
kursiv), Bilder bleiben Bilder – auch gedreht. Was auf der Folie
**nebeneinander** stand (Text links, Bilder rechts), wird ein
**Spalten-Baustein** mit den Breiten der Folie. Weg bleiben die Folienvorlage
(Logo, Fußzeile, Foliennummer, Datum), ein Bild, das fast die ganze Folie
füllt (Hintergrund der Titelfolie), Notizen sowie Schriftgrößen und Farben.
Pfeile und Formen werden zusammen mit ihren Beschriftungen ein Bild.

Ein **PDF** kennt keine Struktur, nur Zeichen an Positionen – der Import
erschließt sie. PDFs nimmt der Knopf nur an, wenn der Admin zusätzlich die
Funktion **🧪 PDF-Import** freigeschaltet hat (wie die Dokumente: aus, nur
ausgewählte Konten oder alle); sonst heißt er „Übernehmen (.odt, .docx)“. Zur Wahl
stehen:

| Art | Was | Braucht |
|---|---|---|
| 📝 Text mit Struktur | Überschriften (Größe, Fettdruck, Nummern wie 2.1), Absätze, Listen, Tabellen, Code, Karos, Bilder und Zeichnungen mit Unterschrift, einfache Formeln; rote Schrift (Lösungsblatt) wird zur Lösung | Renderer |
| 🖼 Seiten als Bilder | jede Seite als Bild – sieht aus wie das PDF, nicht bearbeitbar | Renderer |
| 🤖 KI-Erkennung | trainierte Modelle (docling) auf dem eigenen Server: besser bei Tabellen, Spalten und gescannten Seiten (OCR), langsamer | Dienst `pdf-ai` |

Gibt es das Writer-Original noch, ist dessen Import immer genauer. Danach im
Editor prüfen: Formeln, Karos und Lösungsfelder lassen sich aus einem PDF nur
ungefähr erkennen; mehrzeilige Formeln kommen als Bild.

### Formatierung im Text

Im YAML-Modus gilt diese Schreibweise (als Markdown – so schreibt die KI – heißt es
`x^2^`, `CO~2~`, `U~R~`, `[Text]{.underline}`):

| Schreibweise | Ergebnis |
|---|---|
| `**fett**`, `*kursiv*`, `***beides***` | **fett**, *kursiv* |
| `++unterstrichen++`, `~~durchgestrichen~~` | unterstrichen, durchgestrichen |
| `` `code` `` | Code im Text |
| `x^{2}`, `CO_{2}`, `U_R` | hoch- und tiefgestellt |
| `[Text](https://…)` | Link |
| `\` am Zeilenende | Zeilenumbruch erzwingen |

Die Zeichen wirken nur am Wortrand: Rechnungen wie `8*7` oder `10^9` bleiben,
wie sie sind.

### Aus Writer, Word, Folien oder PDF

Schneller als anlegen und hineinladen: **📥 Importieren** (Notebook-Ansicht unter **📥 Hinzufügen ▾**,
Lernthemen, oder im Lernthema **📥 Module importieren**) nimmt auch
**.odt, .docx, .doc, .rtf**, Folien (**.odp, .odg, .pptx, .ppt**) und – mit
Freischaltung „PDF-Import“ – **.pdf** an, auch **mehrere Dateien auf einmal** (wählen oder hineinziehen). Jede Datei
wird ein Modul **📄 Dokument**: im geöffneten Lernthema, sonst in einem neuen
(benannt nach der Datei bzw. „Dokumente“). Word- und PowerPoint-Dateien
wandelt LibreOffice um, PDFs der Renderer bzw. die KI-Erkennung – gefragt wird einmal, wie.

Im Editor geht es weiter wie bisher: **📄 Übernehmen…** über dem
Inhalt ersetzt den Inhalt des geöffneten Dokuments.

**PDF als Text:** Bilder und Zeichnungen, die beieinander liegen, werden
**ein Bild** – samt der Beschriftungen darin, an ihrer Stelle. So bleibt ein
Schaubild zusammen, auch wenn das PDF es in viele Teile zerlegt hat (z. B.
eine PowerPoint-Präsentation über „Microsoft Print to PDF“). Titel,
Aufzählungen und Fließtext daneben bleiben bearbeitbarer Text. Bei Folien
(Querformat) gilt: rote Titel sind Gestaltung, keine Lösung; Logo und
Fußzeile der Vorlage fallen weg. **Text und Bilder nebeneinander** (z. B.
Aufzählung links, Foto rechts) werden eine zwei- oder dreispaltige Zeile
(Baustein „Spalten“, ohne Linien) – Text und Bilder je in ihrer Spalte, auch
Überschrift und Unterschrift eines Bildes. Auf **Folien** gibt es keine
Überschriften, Aufgaben oder Teilaufgaben: Der Folientitel wird ein fetter
Absatz, alles andere Text bzw. Aufzählung. Arbeitsblätter im Hochformat
behalten ihre Gliederung (1., 1.1 …). Zeichenrahmen legt der Import derzeit
nicht an – im Editor gibt es sie weiter. **Seitenumbrüche** des PDFs
werden übernommen – jede Seite bzw. Folie beginnt im Dokument auf einer neuen
Seite; wer das nicht möchte, löscht den Umbruch (⤓) im Editor.

**🖍 Schaubilder als bearbeitbare Zeichnung** (Häkchen im Importdialog, nur
bei „Text mit Struktur“, braucht eine verbundene Nextcloud und ein eigenes
Lernthema): Jedes Schaubild – ein Bildbereich mit Pfeilen, Kästen oder
Beschriftungen, nicht reine Fotos – geht zusätzlich durch LibreOffice Draw.
Dort werden seine Teile **gruppiert** und als `.odg` (mit `.svg` fürs
Dokument) im Ordner des Lernthemas abgelegt, wie bei Zeichnungen aus Writer.
Im Editor öffnet **🖍 In Draw bearbeiten** an dem Bild die Gruppe; Pfeile,
Kästen und Texte lassen sich einzeln ändern. Das dauert je Folie mit Schaubild
ein, zwei Sekunden. Ein Fenster zeigt währenddessen, wie weit der Import ist
(„Schaubild 7 von 22 …“, mit Laufzeit). Nennt das PDF seine Schriften nicht
(„CIDFont+F2“, typisch für „Microsoft Print to PDF“), wird die Schrift an den
Zeichenbreiten erkannt und eine gleich breite gesetzt – z. B. Carlito für
Calibri; im Browser steht dann unter Windows Calibri selbst. Was in ein Foto eingebrannt ist (z. B. ein Logo),
bleibt ein Teil des Fotos. Bilder, die im PDF zu einer Form beschnitten sind
(runde Plaketten, Pfeile mit Farbverlauf), übernimmt LibreOffice nur als
Rechteck – sie werden deshalb einzeln mit durchsichtigem Rand gezeichnet und
bleiben in Draw eigene, verschiebbare Bilder.

### Aus Xournal++ (.xopp)

**📄 Übernehmen…** im Editor und **📥 Importieren** bzw. **📥 Module
importieren** nehmen auch **.xopp**-Dateien von Xournal++ an. Eine .xopp
enthält nur die Beschriftung; das PDF darunter ist bloß verknüpft – also die
.xopp **zusammen mit ihrem PDF** auswählen (sonst fragt der Dialog danach und
nennt den Dateinamen). Beim Import wird jede .xopp mit ihrem PDF ein Modul
**📄 Dokument**; das PDF wird dabei kein eigenes Dokument. Liegt das PDF auf
einem Laufwerk, von dem das „Öffnen mit“ es nicht lesen kann (unter Windows
z. B. eine verbundene Nextcloud auf N:\), hier beide Dateien im Dialog wählen.

- Das **PDF** läuft durch den gewohnten PDF-Import (Text mit Struktur, Seiten
  als Bilder oder KI-Erkennung) und ist danach bearbeitbar wie jedes Dokument.
- Die **Beschriftung** wird deine Beschriftung im Stift-Editor: echte
  Stiftstriche (mit Druckstärke), Textmarker und Textfelder, **je Seite eine
  Gruppe**. Sie steht ungefähr an der Stelle wie im PDF – beim Text-Import am
  Baustein, der dort beginnt; das Dokument bricht anders um, also im
  Stift-Editor nachschieben. Nach **Gruppierung aufheben** lässt sich jeder
  Strich einzeln bearbeiten, radieren, umfärben.
- Bilder in der Xournal-Beschriftung kommen nicht mit; bei der KI-Erkennung
  ist die Lage unbekannt – dann steht die Beschriftung oben auf dem Blatt.
- Ohne PDF (Karo- oder Linienpapier in Xournal): je Seite ein unsichtbares
  Schreibfeld, darauf die Beschriftung. Ein PDF-**Anhang** lässt
sich nachträglich umwandeln, siehe [Anhang](anhang.md#in-ein-dokument-umwandeln).

## Nummern und Kopfzeile

Nummern gibt es nur, wo du sie einschaltest: ⋯ am Book, Bereich oder Abschnitt →
**🔢 Nummerierung…** (mit Vorschau). Ein Ordner mit eigener Einstellung trägt im
Baum ein 🔢, und die Zählung beginnt dort neu:

- **Wie darüber** – übernimmt die Einstellung eines Ordners darüber; ganz oben heißt das: keine Nummern.
- **Aus** – keine Nummern darunter, auch wenn darüber nummeriert wird.
- **Durchgezählt** – alle Arbeitsblätter darunter 1, 2, 3 …, Unterordner gliedern nur.
  Passt für eine Lehrplaneinheit: Abschnitt „BPE 8“ mit Kurs „BPE 8“ ergibt „BPE 8 3 – Komparator“.
- **Gegliedert** – Unterordner 1, 2 …, die Blätter darin 1.1, 1.2 … (erst die Unterordner,
  dann die Lernthemen des Ordners). **„Arduino 2.1 – Der AD-Wandler“** ist das erste Blatt
  im zweiten Abschnitt.

Nummeriert werden nur Arbeitsblätter; Klassenarbeiten, Texte und Quizze stehen ohne
Nummer, Ordner ohne Arbeitsblätter auch. Wer ein Lernthema verschiebt, bekommt die neue
Nummer sofort; der Baum zeigt sie grau vor dem Namen. Ein eingelesener Kurs aus dem
Arbeitsblatt-Generator ist von selbst „gegliedert“.

Bis November 2026 zählte jedes Book von selbst, ein Ordner mit eigenem Kurs begann neu
(„Zählung beginnt hier“ / „Darunter durchzählen“). Beim ersten Start danach wurde das
einmal umgerechnet: Was ausdrücklich eingestellt war, gilt weiter, Books ohne Einstellung
zählen nicht mehr.

Im Ordnermenü (⋯) unter **📄 Dokument-Einstellungen…** – bei jedem Book,
Bereich und Abschnitt; der Knopf steht auch in der Vorschau rechts, wenn der
Ordner angeklickt ist:

- **Kursname**, **Kopfzeile** (Titelmuster mit `{kurs}`, `{pfad}` = 2.1,
  `{nummer}` = nur die letzte Stelle, `{titel}`, `{abschnitt}`, `{autor}`),
  **Autor** – sie gelten für alles darunter.
- **Vorlage** je Art, **Dateien in der Nextcloud** und **KI-Vorgaben**.

### Verweise auf andere Blätter

`{{blatt:06_verzweigungen}}` wird zur aktuellen Nummer des Blatts,
`{{blatt:13_ad..18_us}}` zu einem Bereich („2.1–2.6“), `{{titel:…}}` zum
Titel. Nummern im Text veralten so nicht, wenn sich die Reihenfolge ändert.
Der Kurzname steht im Dokument (`slug`); fehlt ein Blatt, meldet der Editor es.

## Vorlagen

**🖨** (Vorlagen) in der Leiste über dem Notebook-Baum: LibreOffice-Vorlagen (.ott) für
Arbeitsblatt, Klassenarbeit und Skript hochladen. Die Vorlage braucht
`{{TITEL}}` in der Kopfzeile und einen Absatz `{{INHALT}}` – beim Hochladen
prüft die App beides. **★** macht eine Vorlage zum Standard ihrer Art,
**🖨 Probeblatt** zeigt, wie ein Blatt darin aussieht. Die Spalte
**Hochgeladen** zeigt, von wann die Datei ist. **⬆ Datei ersetzen** tauscht sie aus: Name,
Art, ★ und die Auswahl an Dokumenten und Ordnern bleiben.

Welche Vorlage gilt: die **am Dokument** gewählte → die am Ordner gewählte →
dein Standard → der Standard der Schule → die neutrale Grundvorlage.
Schulvorlagen legt der Schuladmin an.

**Querformat:** Mit einer Vorlage in A4 quer nutzt der Druck die ganze
Zeile – Tabellen, Kästen, Spalten und Schreibfelder ohne feste Breite und
Bilder mit „ganzer Breite“ (16,5 cm). Feste Breiten (Tabelle bis 25,5 cm)
bleiben; im Hochformat wird nichts breiter als die Satzbreite gedruckt. Ein
Schreibfeld, das bis zum rechten Rand gezogen ist, gilt als „ganze Breite“ und passt
sich der Vorlage an.

**Seitenumbrüche im Druck:** Wo eine Seite endet, entscheidet LibreOffice
beim Drucken. Bilder, Tabellen und Schreibfelder werden nie zerrissen – passt
eines nicht mehr, rückt es auf die nächste Seite, und Überschrift und kurze
Einleitung davor (bis drei Absätze oder eine Aufzählung mit bis zu vier
Punkten) gehen mit. Ein Bild ist höchstens so hoch, dass es mit einer
Überschrift auf eine Seite passt. **⤓ Seitenumbruch** (➕-Menü) erzwingt eine
neue Seite – aber nur im Text selbst, nicht in einem Kasten, einer Tabelle
oder einer Spalte.

**Je Dokument:** Im Dokument-Editor unter „Art“ steht **„Vorlage für den
Druck“** – Vorgabe „Wie im Ordner“, sonst eine deiner Vorlagen oder eine der
Schule. So stehen in einem Lernthema z. B. eine Präsentation in **A4 quer**
und ein Arbeitsblatt in **A4** nebeneinander. Der Druck aus dem Editor nimmt
die Wahl gleich (auch vor dem Speichern), das Nextcloud-Abbild nach dem
Speichern. **Am Ordner:** ⋯ → 📄 Dokument-Einstellungen → „Vorlage für den
Druck“ gilt für alle Dokumente darunter, die keine eigene haben.

**Hoch und quer umschalten:** Eine andere Vorlage wählen genügt: Blatt und
Umbrüche der Vorschau passen sich sofort an, der Druck ebenso. Ansicht und Stift-Editor
übernehmen die Ausrichtung beim **Speichern des Dokuments** – auch nach einer Änderung
am Ordner. Vorhandene Stift-Striche bleiben an ihren Bausteinen; weil der Text beim
Wechsel anders umbricht, können sie danach etwas verrutschen.

## Mit einer KI erstellen

**🤖 KI-Prompt** oder am Ordner **⋯ → 🤖 KI-Lernmodul hinzufügen**, dort **📄 Dokument** ankreuzen: Kurs,
KI-Vorgaben und vorhandene Blätter (für Verweise) des Zielordners fließen in den Prompt. Art, Umfang und Anzahl
der Blätter angeben, den Prompt erzeugen und im KI-Chat einfügen, die Antwort ins Feld darunter einfügen und
übernehmen. Ein Quiz dazu ist ein eigener Schritt mit dem fertigen Dokument als Material: Zusammen in einer
Antwort halten KIs das Format oft nicht ein. Die KI antwortet in Markdown; das liest sich im Chat und enthält
keine verdoppelten Backslashes in Formeln. Ältere Antworten als JSON gehen weiterhin, ebenso eine `.md`-Datei
über **📥 Importieren**. Siehe [KI-Lernmodul erstellen](ki-prompt.md).

**Vorhandene Blätter als Vorbild:** Unter dem Zielordner stehen die Blätter
seines Books zum Ankreuzen. Ihr Inhalt kommt in den Prompt – im selben
Format, das die KI liefern soll –, damit Stil, Niveau, Aufbau und Art der
Aufgaben passen. Anhängen im Chat ist dafür nicht nötig. Eingebettete Bilder
fallen dabei weg; Bilder aus der Nextcloud bleiben als Name stehen. Unter dem
Prompt steht seine ungefähre Größe: Wird er sehr lang (über etwa 30 000
Tokens) und bricht der Chat ab, weniger Vorbilder wählen. Vorhandene
Arbeitsblätter holst du vorher über **📄 Übernehmen (.odt, .docx)**, den
PDF-Import oder als Kurs (unten) in die App.

## Kurse aus dem Arbeitsblatt-Generator

**📥 Hier importieren** nimmt auch ein ZIP mit einem Kursordner (`kurs.yaml`,
`NN_thema/arbeitsblatt.yaml`, `skripte/`). Daraus wird ein Book (bzw. ein
Bereich) mit einem Abschnitt je Skript; jedes Blatt wird ein Lernthema mit
einem Dokument, Code und Bilder aus den Dateien werden eingesetzt – auch Bilder in
Tabellenzellen und Bildgruppen. Die
`CLAUDE.md` des Kurses wird zu den KI-Vorgaben.

**⬇️ Als Kurs exportieren** schreibt den Ordner zurück – er lässt sich im
Kurs-Projekt mit `make` bauen.

## Skripte und OneNote

- **📚 Als Skript (PDF)** fasst alle Arbeitsblätter eines Ordners zu einem
  Skript mit Inhaltsverzeichnis zusammen – zum Nachlesen, ohne Karopapier.
  **📚 Skript als .odt / Lösung** liefert die LibreOffice-Fassung und die mit
  sichtbaren Lösungen.
- **📓 Dokumente als OneNote-Seite** legt die Gliederung der Dokumente mit
  dem anonymen Quick-Link des Ordners und QR-Code in die Zwischenablage – ohne
  Klasse, gut zum Vorführen. Links mit Anmeldung gibt es im Klassennotizbuch.

## Quiz im Dokument

Im Editor (Reiter **✏️ Bearbeiten**) stehen unter **➕** bzw. per Rechtsklick in den Text die Module
desselben Lernthemas (z. B. Multiple Choice oder Lückentext) – ein Klick setzt das Quiz ein. Es steht als
Baustein an der Schreibmarke im Blatt (`type: quiz`, `module: <Modul-ID>`).

**Quiz aus einem anderen Lernthema:** **🧩 Quiz aus dem Lernnotizbuch…** (auch über ⊕ im Stift-Editor)
zeigt zuerst die Quizze dieses Lernthemas, dann die des Abschnitts, dann alle eigenen mit Suche. Das
Dokument verweist nur auf das Quiz: Es gibt es einmal, änderst du es, ändert es sich in jedem Dokument,
das es einbettet. So passt ein Quiz zu mehreren Arbeitsblättern, etwa zu verschiedenen Niveaustufen.
Weist du das Dokument zu oder gibst es frei, kommt das Quiz mit, auch wenn sein eigenes Lernthema nicht
freigegeben ist; ein ausgeschaltetes (○) oder gesperrtes (🔒) Quiz bleibt aus. Einbetten lassen sich
eigene Quizze, auch per Copy erworbene, nicht aber nur per Use genutzte. Im Druck führt der QR-Code über
den Quick-Link des Dokuments zum Quiz.

**Wo ein Quiz steckt:** Im Lernnotizbuch steht am Quiz „📄 in 2 Dokumenten“, der Tooltip nennt sie samt
Lernthema; das ⋯-Menü führt mit „📄 Zum Dokument: …“ hin. Verschieben in ein anderes Lernthema ändert
nichts, das Quiz bleibt in jedem Dokument. Wer ein eingebettetes Quiz löscht – einzeln, mehrere auf
einmal, in der Modulliste oder samt seinem Lernthema –, bekommt vorher die betroffenen Dokumente genannt.

**Kopieren, Shop und Export:** Eine Kopie im Lernnotizbuch stellt die Quizze desselben Lernthemas auf
die mitkopierten um; Quizze aus anderen eigenen Lernthemen bleiben Verweise aufs Original. Wer im Shop
eine Kopie holt, bekommt auch die eingebetteten Quizze aus anderen Lernthemen als Kopien in sein neues
Lernthema – die Originale gehören ihm ja nicht. Ebenso enthalten JSON-Export (nur selbst verfasste
Quizze), verschlüsselter Export, die .zlm zum Herunterladen und das GitHub-Backup die eingebetteten
Quizze; beim Einlesen zeigt das Dokument auf die neu angelegten.

- **In den Notebooks** steht das Quiz eingerückt unter seinem Dokument, in der Reihenfolge im Blatt;
  das Dokument zeigt „· 2 Quizze“ und lässt sich mit ▾ zuklappen. Was nicht eingerückt ist, ist ein
  eigenständiges Modul. Steht ein Quiz in mehreren Dokumenten, erscheint es unter jedem. Seine Stelle
  bestimmt das Dokument, deshalb lässt es sich dort nicht ziehen; das ⋯-Menü führt zum Dokument, und
  Löschen oder Verschieben warnt vorher.
- **Im Durchlauf** bearbeiten Schüler das Quiz direkt im Blatt; die Antworten
  zählen beim Weiterblättern mit ins Ergebnis. Als eigener Schritt kommt es
  dann nicht noch einmal – außer in der Lernbegleitung, die jede Aufgabe
  einzeln begleitet (dort steht im Blatt ein Hinweis).
- **Im Druck** (PDF, .odt, Nextcloud-Abbild, Schüler-PDF) steht ein Kasten mit
  QR-Code und Adresse über den [Quick-Link](quick-link.md) des Lernthemas
  (`?l=<token>&mod=<modul>`): Wer scannt, bearbeitet genau dieses Quiz. Ohne
  Quick-Link steht dort ein Hinweis. Wird der Quick-Link zurückgezogen oder neu
  erstellt, druckt das Nextcloud-Abbild die Blätter neu.
- **Größe:** Quizze sind für die App gestaltet und wirken auf dem Blatt (vor allem
  im Stift-Editor) oft zu groß. **A− / A+** oben rechts am Quiz stellt es kleiner
  oder größer (20–150 %); das Gerät merkt es sich je Quiz. Vorgaben für alle,
  auch die Schüler: im Notizbuch an Book, Bereich oder Abschnitt **⋯ → 📄
  Dokument-Einstellungen → Quizze im Blatt – Größe**, je Art (Drag and Drop,
  Drag the Words, übrige). Sie erben sich nach unten wie Kursname und Kopfzeile;
  ein einzelnes Quiz weicht ab mit Doppelklick im Dokument-Editor → **Größe im Blatt**.
- Ist das Modul nicht freigegeben, sehen Schüler im Blatt einen Hinweis.
- Im Kurs-Export und im Generator wird daraus ein Hinweis
  („[Quiz: … – online in LearningModules]“) – Module gibt es dort nicht.

## Für Schüler

Dokumente erscheinen in Themen-Links und Quick-Links wie andere Module, als
Lese-Seite. Mit **⬇ Als PDF** holen sich Schüler das Blatt – ohne Lösungen.
Der Knopf steht (wie **✍️ Mit Stift bearbeiten**) rechts in der festen
Titelleiste der Aufgabe und scrollt nicht mit dem Blatt weg.
Bei **Lernen mit Lösungen**, in der Vorschau und mit **💡** im
[Klassennotizbuch](klassennotizbuch.md) lassen sich die Lösungen aufdecken. Sonst entfernt
der Server sie, bevor das Blatt zu den Schülern geht; sie sind dann auch im Quelltext der Seite nicht zu finden.
Das gilt für Dokumente. Normale Quizze prüfen im Browser und haben ihre Antworten dort.

## Mit Stift bearbeiten (in Erprobung)

**✍️ Mit Stift bearbeiten** über einem Dokument (in der Notebook-Vorschau auch **✍️ Stift** oben in der Kopfzeile) öffnet das Blatt so, wie es gedruckt
wird – zum Beschriften mit Stift (iPad mit Apple Pencil), Finger oder Maus.
Der Knopf erscheint erst mit der Freischaltung **🧪 Stift-Editor**
([Benutzerverwaltung](benutzerverwaltung.md#funktionen-in-entwicklung)):
für die Lehrkraft in Vorschau und Notebooks, für Schüler über ihren Link,
wenn die Lehrkraft des Lernthemas freigeschaltet ist.

- **💾 Speichern:** Gespeichert wird automatisch kurz nach jeder Änderung und
  wenn das iPad in eine andere App wechselt; der Knopf neben ✕ speichert sofort.
  Ein oranger Punkt daran heißt „noch nicht gespeichert“, grün „eben
  gespeichert“. Ist die Leiste zu schmal (iPad hochkant), lässt sie sich zur
  Seite wischen.
- **Werkzeugleiste:** oben die Werkzeuge (Pfeil, Bereich, Stift, Textmarker,
  Radierer, Text, Geodreieck), Rückgängig, Hintergrund (nur bei freien Blättern) und
  Zoom, fest am rechten Rand die Lampe für die Lösungen; darunter schwebend die Einstellungen des gewählten Werkzeugs –
  Strichstärken und Farben, beim Text die Schriftgröße, bei der Auswahl
  „Löschen“.
- **Werkzeuge:** ✏️ Stift (mit Druck), 🖍️ Textmarker (unter der Schrift),
  🧽 Radierer (ganze Striche; auch das Radierer-Ende bzw. die Löschtaste eines
  Windows-Stifts – sie radiert immer, öffnet kein Menü und wechselt nicht zu
  den Pfeil),
  ➚ Pfeil (ein Element antippen, dann verschieben oder 🗑 löschen; auf einem Quiz
  wird es bedient), ⬚ Bereich (ein Rechteck aufziehen, alles darin ist gewählt),
  **T** Textfeld (auf die Seite tippen und
  schreiben; Schriftgröße 8–36 pt wie im Dokument-Editor; gewählt am runden
  Anfasser darüber drehbar, rastet bei 0°, 15°, 30° … ein). Dazu Farben, drei
  Strichstärken, ↶ ↷ und Zoom.
- **✺ Leuchtstift** (nur für Lehrkräfte): zum Zeigen am Beamer. Gedrückt ziehen
  hinterlässt eine rote Leuchtspur; sie bleibt stehen, solange der Stift die
  Fläche berührt, und verblasst nach dem Absetzen in gut einer Sekunde; ohne Drücken zeigt ein leuchtender Punkt, wohin man zeigt.
  Nichts davon wird gespeichert oder gedruckt.
- **◇ Formen:** ▭ Rechteck, ◯ Ellipse, ⬠ Vieleck, ╱ Linie, ➝ Pfeil. Aufziehen
  (mit Umschalt: Quadrat bzw. Kreis, Linien in 15°-Schritten); beim Vieleck
  Punkte setzen – Doppelklick, Enter oder ein Klick auf den ersten Punkt
  schließt, Esc bricht ab. Jede Form ist ein Objekt: Linienfarbe, Stärke,
  Strichart (durchgezogen, gestrichelt, gepunktet), Füllung aus einer hellen
  Palette und **Deckkraft** (Schieberegler oder Prozent). Gewählt: an den
  Ecken größer oder kleiner ziehen, am runden Anfasser darüber **drehen**
  (rastet bei 0°, 15°, 30° … ein), beim Vieleck und bei Linien jeden Punkt
  einzeln ziehen. Im Menü der Auswahl: **In Vieleck umwandeln** (Rechteck,
  Ellipse), Drehung zurücksetzen, Pfeilspitzen an einem oder beiden Enden,
  ganz nach vorn/hinten. **Text in der Form:** Doppelklick auf Rechteck,
  Ellipse oder Vieleck (oder im Menü „Text in die Form“) – der Text steht
  mittig, mehrzeilig, in der Schriftgröße der Liste, und dreht sich mit der
  Form; im Menü zusätzlich „Text um 90° drehen“ (z. B. senkrecht in einem
  geraden Rechteck) und „Text wieder gerade“; Strg+Enter oder daneben tippen übernimmt, Esc verwirft. Formen
  erscheinen im Druck und bei den Schülern wie gezeichnet; der Radierer löscht
  sie ganz.
- **▭ Feld:** Ein Rechteck aufziehen – an der Stelle liegt dann ein weißes Feld
  mit Karo, Linien oder leer und deckt ab, was darunter steht. So lässt sich
  z. B. auf einer PDF-Seite eine ausgefüllte Tabelle durch frisches Karo
  ersetzen. Danach ist das Feld gewählt: an den Ecken größer oder kleiner
  ziehen, oben in der Leiste das Muster wechseln. Darauf schreibt man wie sonst.
- **Auswahl bearbeiten:** Gewähltes lässt sich kopieren, ausschneiden,
  einfügen und duplizieren (Strg/⌘+C, X, V, D) sowie gruppieren (Strg+G) und
  wieder trennen (Strg+Umschalt+G). Dieselben Befehle hat das Menü der Auswahl:
  Rechtsklick, auf dem iPad lange auf die Auswahl drücken, oder der Knopf **⋯**.
  Eine Gruppe wird immer ganz gewählt und verschoben. Eingefügt wird leicht
  versetzt – oder mitten ins Sichtfeld, wenn das Original gerade nicht zu sehen
  ist; Kopiertes lässt sich auch in ein anderes Blatt einfügen.
- **Gerade Linien:** Am Ende eines Strichs den Stift (oder die Maus) kurz
  stillhalten – der Strich wird zur geraden Linie vom Anfang bis dorthin;
  solange man noch drückt, folgt das Ende dem Stift. Auch ein Strich am
  Geodreieck wird zur Linie. Eine angetippte Linie zeigt im Auswahl-Modus
  **zwei Anfasser** an den Enden zum Verschieben; am Geodreieck rastet ein
  Ende auf der Kante ein.
- **Hintergrund:** Bei einem Dokument ist es immer das Dokument selbst auf
  einem A4-Blatt, ohne Umweg über ein PDF – eine Auswahl gibt es dort nicht;
  Karo- und Linienfelder kommen über **⊕** ins Dokument. Nur wer in einer
  älteren Beschriftung schon auf 📄 PDF, ▦ Karo, ☰ Linien, ▢ Leer oder ein
  eigenes Bild umgeschaltet hatte, sieht die Auswahl weiter (zum Zurückwechseln;
  beide Beschriftungen bleiben erhalten). Freie Blätter ohne Dokument haben die
  Auswahl; bei Karo, Linien und Leer fügt **＋📄** Seiten an.
- **Im Dokument** gehört jeder Strich zu dem Baustein, in dem er beginnt
  (Absatz, Karo, Aufgabe …). Ändert sich etwas darüber – ein Karo wird länger,
  ein Bild lädt nach, ein Quiz klappt auf –, rutschen die Striche mit. Das Blatt
  ist immer 21 cm breit und nutzt mitgelieferte Schriften (Liberation, so breit
  wie Arial): Auf iPad, PC und Handy bricht der Text an denselben Stellen um.
- **Schreibfelder anpassen:** Unten am Feld sitzt ein blauer Anfasser – nach
  unten ziehen macht es länger (in 0,5-cm-Schritten), nach oben wieder kürzer,
  aber nie kürzer als im Dokument. Mit dem **➚ Pfeil** kommen ein Anfasser
  rechts (Breite) und einer an der Ecke (beides) dazu. Das **Muster** (▦ Karo,
  ☰ Linien, ▢ Leer, ◌ Unsichtbar) steht im Kontextmenü des Felds: Rechtsklick
  aufs Feld, auf dem iPad lange darauf drücken (unsichtbare Felder sind hier
  gestrichelt angedeutet, im Druck nicht); dort auch „Eingefügtes Feld entfernen“. Damit ändert jeder nur
  seine eigene Beschriftung – auch die Lehrkraft (ihre Lehrerlösung). Die Felder des Dokuments selbst
  ändert der Modul-Editor (Feld wählen, an den Anfassern ziehen).
- **⊕ Einfügen:** Links am Rand sitzen kleine ⊕ zwischen den Bausteinen
  (vor dem ersten und hinter jedem). Antippen öffnet ein Menü: **▢ Schreibfeld**
  (unsichtbar, eine Zeile hoch – am Anfasser größer ziehen), **▦ Karo** oder
  **☰ Linien**. Das Feld kommt in die eigene Beschriftung (Schüler wie Lehrkraft);
  ein selbst eingefügtes Feld entfernt das **✕** in der Feldleiste (mit dem ➚ Pfeil) wieder.
  **Grundregel (seit 2026-11-28): Modul-Editor = Schülervorlage, Stift-Editor = immer die eigene Ebene**
  (Schüler: ihre Bearbeitung; Lehrkraft im Lernnotizbuch: 🔑 Lehrerlösung; im Klassennotizbuch: ✍️ Tafelbild).
  Lösung, Formel, Code, Kasten, Spalten, Seitenumbruch, Quiz und PDF fügt die Lehrkraft im Modul-Editor ein –
  dort mit **(+)** links an jedem Baustein (obere Hälfte davor, untere danach) und **⠿** zum Verschieben;
  **✏️ Vorlage bearbeiten** im Stift-Editor führt dorthin.
- **Textfläche und kurze Beschriftung:** Mit **T** ein Rechteck aufziehen und direkt auf dem Blatt schreiben, mit
  denselben Knöpfen wie im Dokument: Oben steht die Formatleiste mit ➕ Tabelle/Kasten/Code, Ⓜ Markdown und ✓ Fertig.
  Solange du schreibst, ruhen die Werkzeuge. **Der Apple Pencil tippt im ganzen Stift-Editor nur an**, auch Knöpfe, Menüs und
  Dialoge, und setzt in Textfeldern die Schreibmarke; die iPad-Handschrifterkennung ist hier aus, getippt wird mit der
  Tastatur. Ausnahme: Eingabefelder im Quiz mit dem ➚ Pfeil. Auf dem Blatt zeichnet er nur mit einem Zeichenwerkzeug. Die Fläche ist ein freies
  Objekt: tippen wählt sie, **✏️** oder Doppeltippen bearbeitet sie an Ort und Stelle, an den Ecken stellst du
  die Breite ein. Formeln (`$…$`) stehen am Bildschirm und im Browser-Druck gesetzt, im
  „PDF mit Vorlage“ als LaTeX-Quelle (mit Hinweis). Gesetzte Formeln im PDF: Textblock über ⊕.
  **T** nur antippen legt wie bisher eine kurze Beschriftung an.
- **Bausteine des Dokuments (Lehrkraft):** Mit dem ➚ Pfeil einen Absatz, eine Tabelle, ein Bild oder ein Karo-Feld
  antippen; ein Quiz wählt nur der ⬚ Bereich, damit es bedienbar bleibt. Mit dem Bereich zählen Bausteine, die das Rechteck
  von oben bis unten umfasst, zusammen mit den freien Objekten darin. Gewählte Bausteine lassen sich mit Stift oder Finger
  ziehen (eine Linie zeigt die neue Stelle) oder über das Menü nach oben/unten schieben, kopieren, ausschneiden, löschen.
  Schneller geht es mit dem ➚ Pfeil am **Griff ⠿** links neben jedem Baustein: anfassen und ziehen, ohne vorher anzutippen; am oberen
  oder unteren Rand läuft das Blatt mit (auch beim Ziehen freier Objekte);
  ✏️ bearbeitet Text und Tabellen an Ort und Stelle, darunter rückt alles mit; mehrere Absätze aus dem Editor bleiben dabei ein Baustein, Überschriften und Listen stehen für sich. Was am Baustein hängt, wandert mit, und beim Löschen geht es mit. Gruppieren gibt
  es nur für freie Objekte. **↶ macht auch das rückgängig**, solange der Stift-Editor offen ist. Schüler ändern
  keine Bausteine. Dasselbe gilt in der eigenständigen App (lm-editor), außer in einer Schülerfassung.
- **Einfügen:** Der Ort entscheidet. **Auf der Schreibfläche** (Karo, Linien, Feld, freies Blatt) entsteht ein
  freies Objekt, verschiebbar: Text als Textfläche, Bild frei, an der Ecke größer oder kleiner. **Außerhalb oder
  über ⊕** entsteht ein **eigener Baustein** in der eigenen Ebene (⊕ bietet dazu ¶ Textblock, ▤ Tabelle,
  🖼 Bild): Er steht im Fluss hinter dem Baustein und schiebt den Rest nach unten, gepunktet markiert;
  Rechtsklick bzw. lange drücken (oder Doppelklick mit dem Pfeil) → ✏️ bearbeiten oder ✕ entfernen, ↶ nimmt
  es zurück. Gespeichert in `layer.inserts` (mit `content`), im Druck an seiner Stelle; erlaubt sind nur
  Text, Tabellen, Formeln, Kästen und eingebettete Bilder (`safeInsertContent` in ink-print.js). Gilt für
  Schüler und Lehrkraft (ihre Lehrerlösung) – nicht in Klassenarbeiten, dort bleibt es ein freies Objekt.
  Die Vorlage ändert der Modul-Editor. **⧉ Verdoppeln** (Strg/⌘+D) setzt eine Kopie gewählter
  Bausteine direkt dahinter. **Seiten:** Gestrichelte Linien zeigen, wo im Druck eine Seite endet („Seite 2“ …),
  ein eingefügter Seitenumbruch steht als Linie „Seitenumbruch“ im Blatt und lässt sich am ⠿ verschieben oder löschen. Ist eine Textfläche gewählt,
  kommt Text dort hinein. Schüler ändern das Dokument nicht: Bei ihnen bleibt alles frei in ihrer eigenen Ebene.
  Lange drücken oder Strg/⌘+V fügt ein; zuletzt Kopiertes gewinnt. Safari fragt beim Einfügen aus dem Menü
  selbst noch einmal nach. Große Fotos werden verkleinert.
- **Quizze im Blatt:** Sie werden mit jedem Werkzeug ausgefüllt, auch mit Stift und Maus: Auf einem Quiz
  (auch einer HTML-App) entstehen keine Striche, gezeichnet wird daneben. Ältere Striche darüber wählt der
  ➚ Pfeil aus, der Radierer löscht sie. Nur der Leuchtstift zeigt auch über einem Quiz. Im Dokument ist beim Öffnen der **Pfeil** gewählt – geschrieben
  wird erst, wenn du den Stift wählst (nichts gerät aus Versehen aufs Blatt).
- **Gespeichert** wird kurz nach jeder Änderung; rechts in der Leiste steht
  dann nur 💾 (bzw. ⚠️ bei einem Fehler, … solange es läuft) – der genaue
  Text im Tooltip. Das gewählte Werkzeug bleibt beim Speichern erhalten.
- **Im Durchlauf der Schüler** stehen oben in der Leiste **◀ Zurück** und
  **Weiter ▶** (bzw. Abschließen, Prüfen – wie unter der Aufgabe): Sie speichern,
  schließen den Stift-Editor und gehen zur vorigen bzw. nächsten Aufgabe.
- **Rechtsklick** (am Mac auch Ctrl+Klick) zeichnet nie, sondern öffnet ein
  Menü – in jedem Werkzeug: auf einem Strich oder Textfeld das Menü der
  Auswahl, sonst Werkzeug wechseln, Rückgängig/Wiederholen, Einfügen und im
  Dokument **➕ Hier einfügen** (Schreibfeld, Quiz …) hinter dem Baustein an
  dieser Stelle.
- **➚ Pfeil** an einem Textfeld: **✏️ Text bearbeiten** im Menü (⋯,
  Rechtsklick, lange drücken) oder Doppelklick – es geht gleich weiter mit dem
  Schreiben. Eine Farbe gilt sofort, auch für das Textfeld, in dem du gerade
  schreibst.
- **💡 Lösungen** einblenden – nur für Lehrkräfte (Vorschau, Notebooks).
- **🖨 Drucken – 📄 PDF mit Vorlage** (Lehrkräfte): Arbeitsblatt oder
  Lösungsblatt, mit oder ohne Beschriftung, vom Renderer – mit Logo,
  Kopfzeile und Rändern der Vorlage wie „Drucken“ im Modul-Editor. Die
  Beschriftung hängt je Baustein an ihm (in Karos und Schreibfeldern
  deckungsgleich; im Fließtext kann sie bei anderem Zeilenumbruch etwas
  wandern). Im Stift-Editor geänderte oder eingefügte Schreibfelder kommen mit;
  Striche ganz außerhalb eines Bausteins fehlen (Hinweis unten in der Leiste).
- **Kopfzeile der Vorlage** (Knopf neben 🖨, Lehrkräfte): zeigt oben auf dem
  Blatt die Kopfzeile wie im Druck – nur zur Orientierung. Ein oder aus ist
  eine Einstellung des Kontos (auch unter ☰ Menü → **⚙️ Einstellungen**) und gilt
  auf allen Geräten.
- **🖨 Ansicht drucken** (Hintergrund „Dokument“): Arbeitsblatt
  oder Lösungsblatt, jeweils mit oder ohne Beschriftung – über den Druckdialog
  des Browsers („Als PDF speichern“; iPad: Teilen → Drucken). Ränder wie die
  Schulvorlage, Seitenumbrüche aus dem Dokument; Schreibfelder, Bilder und
  Formeln werden nicht über zwei Seiten zerrissen. Schüler sehen nur das
  Arbeitsblatt. Quizze erscheinen so, wie sie gerade aussehen.
- **Finger und Scrollen:** Stift und Maus arbeiten überall. **Der Finger**
  verschiebt das Blatt und schreibt nicht:
  - **Ist etwas gewählt,** verschiebt ein Finger auf der Auswahl diese; daneben
    scrollt er. Antippen wählt ein Element (mit Pfeil und Bereich), daneben hebt
    es die Auswahl auf. Ein Quiz bedient der Finger beim Tippen.
  - **Lange drücken** öffnet das Menü der Stelle, mit dem Stift bei Pfeil und Bereich.
    Ein schreibender Stift öffnet nie ein Menü.
  - **☝️ Finger schreibt:** Lange auf den Knopf ✏️ drücken (oder Rechtsklick) und
    einschalten; das gilt je Gerät und ist am Knopf zu sehen. Der Finger arbeitet
    dann mit allen Werkzeugen wie ein Stift, das Blatt steht still. Ab Werk ist es
    aus; beim ersten Fingerkontakt mit einem Schreibwerkzeug erscheint ein Hinweis
    mit Schalter.

  **Zwei Finger** verschieben das Blatt immer. Mit der Maus gehen Scrollleiste
  und Mausrad. Auf Touch-Geräten liegt rechts eine **Scrollleiste für den
  Finger**. Der Apple Pencil verschiebt die Seite nie. Solange der Stift schreibt
  und eine halbe Sekunde danach zählt die aufliegende Hand nicht; lag sie schon
  vor dem Stift auf, verschwindet ihr begonnener Strich.
- **In der Ansicht:** Was mit dem Stift beschriftet ist, steht auch in der
  gewöhnlichen Ansicht des Dokuments – das Blatt erscheint dann wie im
  Stift-Editor (A4, auf die Breite verkleinert), nur zum Ansehen.
- **📐 Geodreieck** blendet ein Geodreieck ein und aus. Verschieben: auf das
  Dreieck tippen und ziehen. Drehen: am **⟳** ziehen (in 1°-Schritten, mit
  gedrückter Umschalttaste in 5°-Schritten), mit zwei Fingern oder mit dem
  Mausrad; der Winkel steht darunter. Vergrößern und verkleinern: am **⤢** in
  der Ecke – die Skala bleibt in echten Zentimetern, ein größeres Dreieck hat
  nur mehr Striche. **Setzt der Stift an einer Kante an**, läuft der Strich
  genau an ihr entlang – an der langen Kante wie an den Schenkeln, mit Stift,
  Maus oder (mit „Finger schreibt“) Finger. Neben dem Dreieck scrollt der Finger.

Die Leiste bleibt immer oben: Solange der Editor offen ist, zoomt der
Browser die Seite nicht (iPad: Zwei-Finger-Geste); Strg+Mausrad bzw. das
Trackpad zoomt stattdessen das Blatt.

Gespeichert wird vorerst **nur auf diesem Gerät** (im Browser) – getrennt für
Schüler und Lehrkräfte. Abgeben und Auswerten kommen später. Für das PDF als
Hintergrund braucht es den Renderer; das Dokument, Karo, Linien und eigene
Bilder gehen ohne.

Technik: Der Editor gehört zu [lm-editor](https://github.com/mmetzler-fes/lm-editor)
(Submodul `src/renderer/lm-editor`): `src/ink/ink-editor.js`, Geometrie in
`ink-geometry.js` (getestet), Geodreieck in `ink-ruler.js`, das A4-Blatt in
`src/css/paper.css`, PDFs mit pdf.js (`src/vendor/pdfjs/`, legacy build für
ältere iPads). Hier in der App: `js/ink/ink-open.js`. Koordinaten in Punkten –
die Striche bleiben bei jedem Zoom an derselben Stelle des Blatts.

### Deine Beschriftung: auf dem Server, nur für dich oder für alle

Was du als Lehrkraft auf einem **eigenen** Dokument mit dem Stift schreibst,
liegt auf dem Server – auf allen deinen Geräten gleich (was bisher nur im
Browser lag, kommt beim ersten Öffnen mit). Über dem Dokument schaltet
**🙈 Nur für mich** ↔ **👁 Für alle** (in Notebook-Vorschau und Vollansicht in der Titelleiste):

- **nur für mich** (Vorgabe) – wie eine Lösung; Schüler sehen sie nicht.
- **für alle** – Schüler sehen sie in der Ansicht und im Stift-Editor unter
  ihrer eigenen Beschriftung (nur ansehen, nicht ändern).

**In die Schülervorlage übernehmen** (die einzige Brücke aus dem Stift-Editor ins Dokument): Striche
wählen (➚ Pfeil oder ⬚ Bereich), dann im Menü (⋯, Rechtsklick, lange drücken) **→ In die Schülervorlage
übernehmen (als Bild)** oder **(als Lösung)**, mit Rückfrage. Sie werden ein Bild hinter dem Baustein an ihrer Stelle –
als Lösung erscheinen sie im Lösungsblatt (auch im Druck). Aus der
Beschriftung verschwinden sie; Strg+Z holt sie zurück.

## In der Nextcloud

Mit verbundener [Nextcloud](nextcloud.md) liegen alle Dokumente zusätzlich
als Dateien im Ordner **Arbeitsblätter** – in derselben Ordnerstruktur wie
im Notebook, mit den Nummern im Namen: Blatt und Lösung als .odt und PDF,
dazu die Quelle unter `_Quellen/`.

- Die App ist führend: Ändert sich ein Dokument, druckt sie neu; verschiebt
  man es, ziehen die Dateien mit.
- Sie **überschreibt nie** eine Datei, die sie nicht selbst so geschrieben
  hat. Von Hand geänderte oder fremde Dateien wandern vorher nach
  `_Gesichert/<Datum>/`, ebenso die Dateien gelöschter Dokumente. Nach 180
  Tagen räumt die App dort auf.
- **„In der Nextcloud von Hand gepflegt“** (erweiterte Felder des Dokuments):
  Die App schreibt die Dateien dieses Dokuments nicht mehr neu, verschiebt sie
  aber weiter mit.
- **☁️** in der Leiste über dem Notebook-Baum zeigt den Stand (✓, ⟳ läuft,
  ⚠ Fehler); ein Klick darauf nennt Ordner, Größe und Fehler, **⟳ Jetzt abgleichen** startet den
  Abgleich sofort, sonst läuft er stündlich und eine Minute nach Änderungen.

## Technik

Plan und Aufbau: `Arbeitsblaetter-Plan.md`, `architecture.txt`. Format und
Renderer: `worksheet-renderer/SPEC.md`, `worksheet-renderer/README.md`.
Code: `src/worksheets/`, `src/features/`, `src/renderer/js/docspec*.js`.
Endpunkte unter `/api/worksheets/…`, `/api/admin/features`,
`/api/admin/doc-migration`, `/api/my-school/features`,
`POST /api/public/document/:id/pdf`.
