# Zeichnungen in LibreOffice Draw bearbeiten

Zeichnungen aus einem Writer-Dokument (Technologieschema, Funktionsbausteine,
Zeitdiagramme …) übernimmt die App so, wie LibreOffice sie zeichnet. Damit
man sie später ändern kann, legt sie jede Zeichnung zusätzlich als
**.odg** (LibreOffice Draw) in deine Nextcloud – neben das Bild, das die
Dokumente zeigen.

## Wann das passiert

Beim Übernehmen einer **.odt/.docx** als Dokument (📥 Importieren oder
„📄 Übernehmen“ im Dokument-Editor), wenn

- der Renderer eingerichtet ist (er zeichnet mit LibreOffice),
- eine Nextcloud verbunden ist und
- das Dokument in einem eigenen Lernthema liegt.

Dann liegen im Ordner des Lernthemas (`Bilder/<Lernthema>/`) je Zeichnung
`<Dokument>-Zeichnung-<n>.odg` und `<Dokument>-Zeichnung-<n>.svg`. Ohne
Nextcloud stehen die Zeichnungen nur im Dokument, bearbeiten lassen sie sich
dann nicht.

Ebenso beim PDF-Import mit **🖍 Schaubilder als bearbeitbare Zeichnung**
(docs/dokumente.md): Jedes Schaubild wird eine gruppierte `.odg`,
`<PDF>-Zeichnung-<n>.odg` neben `<PDF>-Zeichnung-<n>.svg`.

## Bearbeiten mit dem Nextcloud-Sync-Client

1. Am PC ist der Nextcloud-Ordner der App mit dem Sync-Client
   synchronisiert.
2. Die .odg im Ordner des Lernthemas mit LibreOffice Draw öffnen, ändern,
   **speichern** (im Format .odg). Der Sync-Client lädt sie hoch.
3. Beim nächsten Öffnen des Dokuments in der Notebook-Vorschau sieht die App
   die geänderte .odg, lässt sie vom Renderer neu zeichnen und ersetzt das
   Bild – in allen eigenen Dokumenten, die es zeigen, auch bei den Schülern.

Sofort geht es mit **🖍 Zeichnungen → 🔄 Jetzt abgleichen** (in der
Notebook-Vorschau eines Dokuments) – oder im Dokument-Editor: Bild anklicken,
in der Bildleiste **🖍 In Draw bearbeiten**.

## Ohne Sync-Client

**🖍 Zeichnungen** zeigt alle Zeichnungen des Lernthemas mit Vorschau und
Ablageort. **⬇ .odg** lädt eine herunter; nach dem Ändern **⬆ Geänderte
.odg hochladen** – die App ersetzt die Datei in der Nextcloud und zeichnet
gleich neu.

## Gut zu wissen

- Alles, was auf der ersten Seite der .odg steht, wird das neue Bild –
  knapp zugeschnitten. Neue Formen dürfen dazukommen.
- Name und Ordner der Datei nicht ändern – sonst findet die App sie nicht
  mehr (das Bild bleibt dann, wie es ist).
- Gedrehter Text in eingebetteten Grafiken (SVM/WMF, z. B. ein senkrechtes
  „Druckleiste“) setzt LibreOffice im SVG an die falsche Stelle; der Renderer
  korrigiert das. Bei früher übernommenen Zeichnungen hilft: die .odg
  unverändert wieder hochladen (⬆) oder das Dokument neu übernehmen.
- Lose Linien und kleine Formen, die sich berühren oder bis auf 1,5 mm
  nahekommen, werden **eine** Zeichnung – auch wenn jede an einem anderen
  Absatz hängt (z. B. ein Schaltzeichen aus einzelnen Linien in einer
  Tabellenzelle). Gruppen und Formen über 3 cm bleiben für sich. Die
  Zeichnung steht in der Zelle, in der die meisten Teile verankert sind.
  Sicherer ist trotzdem: in Writer die Linien markieren und **gruppieren**.

## Technik

- Renderer: `POST /export-drawings` liefert je Zeichnung SVG und .odg
  (Zwischenablage von LibreOffice in ein neues Draw-Dokument, Seite auf die
  Zeichnung zugeschnitten); `POST /render-drawing` zeichnet eine .odg neu.
- App: Tabelle `drawing_sources` (Ordner, Dateinamen, Links, ETag der .odg,
  Fassung). Im Dokument steht am Bild `source` (Link der .odg).
  `POST /api/drawings/sync` vergleicht die ETags im Ordner (höchstens alle
  20 s je Ordner) und setzt in allen eigenen Modulen den Link des SVG auf
  `?v=<Fassung>`; `GET /api/drawings?topicId=…`,
  `POST /api/drawings/:id/odg`.

Code: `src/drawings/`, `worksheet-renderer/tools/export_drawings.py`,
`src/renderer/js/views/drawings-dialog.js`.

## Grafikbereich mit draw.io

Für Grafiken, die beim Import nicht ganz stimmen (z. B. eine Kurve, die über
einem Achsenbild liegen sollte, aber darunter steht), gibt es den
**Grafikbereich**: Das Bild öffnet sich im Vollbild in **draw.io** und lässt
sich dort Teil für Teil bearbeiten. Gespeichert wird ein SVG, das die
draw.io-Zeichnung mitträgt – im Blatt, im Druck, als PDF, in OneNote und
GoodNotes ist es ein gewöhnliches Bild, „📐 In draw.io bearbeiten“ öffnet
es wieder mit allen Elementen.

Im Dokument-Editor:

- **Rechtsklick auf ein Bild → 📐 In draw.io bearbeiten …** (auch im
  Bild-Dialog: **📐 draw.io**, im alten Editor in der Bildleiste). Besteht ein
  importiertes Bild aus mehreren Teilen (Bild und Kurve), wird jeder Teil
  ein eigenes Element – verschieben, vergrößern, Linien, Text und Formen
  ergänzen.
- **Mehrere Bilder untereinander → 📐 In draw.io übereinanderlegen (n
  Bilder) …**: Die Bilder kommen untereinander in eine Grafik; dort
  übereinanderschieben, **Speichern & Beenden** – sie werden ein Bild.
- **Mehrere Bilder markieren:** erstes Bild anklicken, **Umschalt+Klick**
  auf das letzte (alle dazwischen), **Strg+Klick** schaltet einzelne dazu
  oder weg – markierte Bilder haben einen orangen Rahmen, ein Klick ohne
  Taste hebt die Markierung auf. Über Text hinweg geht auch Markieren mit
  der Maus (im Text beginnen, nicht auf einem Bild – das verschiebt es).
  Dann Rechtsklick → **📐 n markierte Bilder in draw.io
  übereinanderlegen …**: Die Grafik steht danach an der Stelle des ersten
  Bilds, der Text dazwischen bleibt.
- **➕ → 📐 Grafik zeichnen (draw.io)…**: eine neue, leere Grafik.

**Import mit Zeichenebenen (Probe):** Unter **⚙️ Einstellungen → 🧪 Import
(Probe)** übernimmt der .odt/.docx-Import Bilder, Zeichnungen und Textrahmen,
die in LibreOffice übereinanderliegen (Kurve über einem Achsenbild,
Beschriftung auf einem Foto), als **einen Zeichenrahmen**: die Bilder in ihrer
Ebene übereinander, Textrahmen als echter Text darüber (Schrift wächst mit dem
Rahmen). LibreOffice zeichnet weiter jedes Teil selbst; neu ist nur die Lage.
Die misst der Renderer mit einem unsichtbaren Hilfsrahmen am selben Anker, so
wie Writer die Seite setzt (`tools/export_drawings.py --layouts`). Ohne die
Probe bleibt der Import wie bisher.

Einen solchen Zeichenrahmen öffnet **Rechtsklick → 📐 In draw.io bearbeiten …**:
Die Bilder werden draw.io-Elemente, die Textfenster liegen auf der gesperrten
Ebene **„Text (Dokument)“** darüber – sichtbar beim Verschieben, aber nicht
versehentlich änderbar. Entsperrt (Schloss in der Ebenen-Liste) lassen sie sich
mitverschieben. Beim Speichern werden die übrigen Ebenen ein Bild, die Texte
bleiben Text im Rahmen, mit ihrer neuen Lage.

**Seite und Raster:** Neue Grafiken (und Bilder, die zum ersten Mal in
draw.io geöffnet werden) beginnen auf einer A4-Seite – hoch oder quer wie
das Dokument – mit einem Raster von 1 mm. Beides lässt sich unter
**⚙️ Einstellungen → 📐 Grafiken (draw.io)** fest vorgeben (A4 hoch/quer,
Raster 1 mm, 2,5 mm, 5 mm, 1 cm). draw.io zählt in eigenen Einheiten
(100 je Zoll): „Gitternetzgröße 3,9“ in **Datei → Seite einrichten** ist
1 mm. Jede Grafik merkt sich danach ihre eigene Einstellung.

Nach dem Bearbeiten gehört die .odg (🖍 In Draw bearbeiten) nicht mehr zum
Bild. Das neue SVG wird wie andere Bilder abgelegt (Nextcloud bzw. App).

**Einrichten:** draw.io läuft als eigener Container im internen Netz
(`jgraph/drawio`, docker-compose.example.yaml), die App bekommt
`DRAWIO_URL: http://drawio:8080` und reicht `/drawio/` an ihn weiter. Ohne
`DRAWIO_URL` fehlen die Knöpfe. Der Editor lädt nichts von fremden Seiten.

**Ohne Netz:** Im eigenständigen Editor (`/lm-editor/` auf dem Server) lädt die Startseite draw.io mit
**📐 draw.io für offline laden** einmal auf das Gerät (rund 40 MB). Danach geht es dort auch ohne Netz; neue
Fassungen holt es sich selbst. Auf GitHub Pages gibt es kein draw.io.


## Grafik aus LibreOffice Draw verlustfrei einfügen

Draw legt beim Kopieren (Strg+C) neben PNG/EMF/SVXB auch ein **SVG der markierten Grafik** in die
Zwischenablage. Der Editor nimmt beim Einfügen (Strg+V) zuerst dieses SVG – als Vektorgrafik, auf den
Inhalt zugeschnitten, in Originalgröße – und nur sonst das PNG. Chrome fragt beim ersten Mal, ob die
Seite die Zwischenablage lesen darf.

- **Windows:** Draw meldet das SVG als `image/svg+xml` – Strg+C in Draw, Strg+V im Dokument.
- **Linux:** Draw meldet es als `image/svg+xml;windows_formatname="image/svg+xml"`, das erkennt kein
  Browser. Nach Strg+C in Draw `scripts/draw-svg-clipboard.sh` starten (am besten als Tastenkürzel),
  dann Strg+V. SVXB, EMF und GDI-Metafile kann eine Webseite grundsätzlich nicht lesen.
- Ohne Zwischenablage: in Draw *Exportieren → SVG* und die Datei über ➕ → 🖼 Bild… einfügen
  (wird ebenso zugeschnitten).

## Zeichenrahmen direkt in draw.io anlegen

➕ → **📐 Zeichenrahmen in draw.io (Grafik + Text)…** öffnet draw.io mit leerer Seite und zwei Ebenen:

- **Zeichnen** (die Ebene, die beim Öffnen aktiv ist): alles hier wird die Grafik des Rahmens.
- **Text (Dokument)**: Textfelder auf dieser Ebene bleiben Dokumenttext über der Grafik – scharf,
  durchsuchbar, mit Größe, Ausrichtung und Hintergrund. Dazu im Ebenen-Fenster die Ebene anklicken
  und dann ein Textfeld aufziehen. Gezeichnetes ohne Text auf dieser Ebene kommt zur Grafik.

Bei einem bestehenden Rahmen bleibt die Textebene gesperrt (Text ändert man im Dokument).

Im [eigenständigen Editor auf GitHub](https://mmetzler-fes.github.io/lm-editor/) ist draw.io seit Dezember 2026 fest
dabei, ganz ohne LearningModules-Server: im Blatt auf **+ → 📐 Grafik zeichnen (draw.io)**. Für die Arbeit ohne Netz
vorher auf der Startseite einmal **📐 draw.io für offline laden** wählen. Zeichnungen bleiben auf dem eigenen Gerät.
