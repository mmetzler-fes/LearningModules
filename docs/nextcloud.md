# Nextcloud für Bilder und Backup

Bilder in Modulen liegen sonst in der Datenbank der App – jedes Bild macht
sie, jedes Backup und jede Quiz-Seite größer. Mit verbundener Nextcloud
speichert die App neue Bilder **in deiner Nextcloud**: je Lernthema in einem
eigenen Ordner. Im Modul steht nur noch der Link; Schülerinnen und Schüler
laden das Bild direkt aus deiner Nextcloud. Dazu kann die App deine Inhalte
täglich in die Nextcloud sichern.

Auch die Dateien des Moduls [📎 Anhang](anhang.md) liegen dort, neben den
Bildern im Ordner des Lernthemas – ohne verbundene Nextcloud gibt es keine
Anhänge.

## Einrichten

Unter ☰ Menü → **☁️ Nextcloud**. Die App bekommt **nie ein
Nextcloud-Konto oder App-Passwort** – nur einen freigegebenen Ordner und
sieht damit ausschließlich diesen.

Wohin Bilder gehen (die „Ablage“ der Lehrkraft):

1. in die **eigene Freigabe** der Lehrkraft, wenn sie eine verbunden hat;
2. sonst in die **[Nextcloud der Schule](#nextcloud-der-schule)**, wenn der
   Schuladmin eine eingerichtet hat – die Lehrkraft muss dann nichts tun;
3. sonst in die **[Nextcloud des Servers](#nextcloud-des-servers)**, wenn der
   Admin eine eingerichtet hat;
4. sonst bleiben sie verkleinert in der App
   ([Grenze](#grenze-fuer-bilder-in-der-app)).

Haben Admin und alle Schulen eine Nextcloud verbunden, liegen keine neuen
Bilder mehr auf dem Server; vorhandene lagert die App nach und nach aus. In
der Datenbank bleiben Module, Ergebnisse und Konten, und die Bilder laufen
weiter über den Server zu den Schülern (siehe
[Wie die Bilder zu den Schülern kommen](#wie-die-bilder-zu-den-schuelern-kommen)).

**Eine feste Ablage:** Es zählt die erste *eingerichtete* Ablage der Liste.
Ist sie gerade nicht erreichbar, meldet die App das beim Einfügen
(„Bild nicht gespeichert …“) und weicht weder auf eine andere Nextcloud noch
in die App aus – sonst lägen die Bilder verstreut. Wechseln geht nur
ausdrücklich: eigene Freigabe verbinden, [umziehen](#umziehen) oder die eigene
Freigabe an die Schule (bzw. den Server) abgeben, etwa vor der Pensionierung.

## Nextcloud der Schule

Unter **🏫 Meine Schule → ☁️ Nextcloud der Schule für Bilder** trägt der
Schuladmin einen Freigabelink ein (Ordner in der Schul-Nextcloud, *Hochladen
und Bearbeiten erlauben*, mit Passwort). Lehrkräfte der Schule ohne eigene
Freigabe legen ihre Bilder dann dort ab, jede in einem eigenen Ordner
`Bilder/<Name> (<Kennung>)/<Thema>/`. Im Nextcloud-Dialog der Lehrkraft steht
„Deine Schule stellt eine Nextcloud bereit“; alles andere (☁️ Aus Nextcloud,
KI-Prompt, Auslagern) funktioniert wie mit eigener Freigabe. Ein tägliches
Backup je Lehrkraft gibt es nur mit eigener Freigabe.

- **Bilder folgen dem Thema.** Jedes Bild gehört in die Ablage der Lehrkraft,
  der das Thema gehört. Liegt es woanders, kopiert die App es dorthin und
  hängt den Link um – beim Start, stündlich und nach jedem Verbinden. Das
  gilt beim **Schulwechsel** (sobald die neue Schule eine Nextcloud hat oder
  die Lehrkraft eine eigene Freigabe), bei einer **eigenen Freigabe**, die
  später dazukommt (sie geht vor, die Bilder ziehen mit), und bei
  **Kopien aus dem Shop** (die Bilder kommen in die Ablage der Käuferin, sofern
  sie eine hat). Hat die Lehrkraft keine Ablage, bleibt der Link – das Bild
  kommt weiter aus dem alten Ordner.
- **Bilder aus der App** in Modulen ihrer Themen – auch gekauften und
  übernommenen – lagert die App ebenfalls automatisch dorthin aus (siehe
  [Vorhandene Bilder auslagern](#vorhandene-bilder-auslagern)). So leert sich
  der Speicher des Servers nach und nach.
- **Fester Schulordner:** Jeder Link nennt die Schul-Nextcloud und den Ordner
  (`/api/nextcloud/sch/<Schule>/<Ordner>/…`). Ein Schulwechsel oder ein
  gelöschtes Konto macht ihn nicht kaputt.
- **Erst danach aufräumen:** Unter *🗂 Ordner der Lehrkräfte – aufräumen*
  sieht der Schuladmin je Ordner, wem er gehört, ob die Lehrkraft noch an der
  Schule ist, wie viele Bilder darin liegen und in wie vielen Modulen sie noch
  stecken. **🗑 Löschen** gibt es erst, wenn kein Modul mehr eines davon zeigt,
  und nur für Ordner von Lehrkräften (`<Name> (<Kennung>)`). Andere Ordner,
  etwa von Hand angelegte, zeigt die Liste als „kein Lehrkraft-Ordner“; die
  App löscht sie nicht.
- **Eigener Ordner je Ablage:** Die Nextcloud der Schule, die des Servers,
  die anderer Schulen und die eigenen Freigaben der Lehrkräfte müssen
  verschiedene Ordner sein – auch beim Schuladmin, der als Lehrkraft seine
  eigene Freigabe hat. Verbinden und Umziehen lehnen einen solchen Ordner ab. Die App erkennt ihn am
  Freigabelink und an der Datei `.lm-ablage.json`, die sie im Ordner ablegt
  (so auch hinter einem zweiten Link auf denselben Ordner). Wird ein Ordner
  dort nicht mehr gebraucht, die Datei löschen – oder die andere Ebene trennen.
- **Umziehen** in eine andere Freigabe kopiert alle Ordner mit und schaltet
  erst danach um; die Links bleiben gleich. **Trennen** geht, solange Bilder
  in Modulen stecken, nur mit ausdrücklicher Bestätigung – sie fehlen dann,
  bis wieder eine Freigabe verbunden ist. Wie bei der eigenen Freigabe merkt
  sich die App die bisherige und holt fehlende Bilder aus ihr nach (siehe
  [Frühere Freigaben](#fruehere-freigaben)); was nirgends mehr liegt, sieht
  die Lehrkraft in ihrem Nextcloud-Dialog.
- Wer Link und Passwort kennt, sieht die Bilder aller Lehrkräfte der Schule –
  also keine Fotos von Schülerinnen und Schülern.
- Trennt eine Lehrkraft ihre **eigene Freigabe**, bietet der Dialog
  **🏫 In die Nextcloud der Schule übernehmen und trennen** an (ohne
  Schul-Nextcloud: *… des Servers*). Die Bilder werden kopiert, die Links
  umgehängt, dann wird getrennt – so bleibt alles sichtbar, auch wenn die
  Lehrkraft die Schule verlässt.

## Nextcloud des Servers

Unter **Administration → Shop & Sicherheit → ☁️ Nextcloud des Servers für
Bilder** richtet der Admin eine Freigabe ein – genauso wie der Schuladmin die
der Schule (Freigabelink mit Passwort, Umziehen, Trennen, Aufräumen). Sie
nimmt die Bilder aller Lehrkräfte auf, die weder eine eigene Freigabe noch
eine Schule mit Nextcloud haben – auch von Lehrkräften ohne Schule. Ordner und
Links wie bei der Schule: `Bilder/<Name> (<Kennung>)/<Thema>/`,
`/api/nextcloud/sch/<Kennung>/…`.

- **Getrennt vom Backup:** Das [automatische Backup](shop-und-rechte.md#automatisches-backup-in-die-cloud-webdav-nextcloud)
  bleibt, wo es ist – nur der Admin kann den Server wiederherstellen. Die
  Bilder brauchen einen eigenen Ordner.
- **Schule kommt dazu:** Verbindet eine Schule später ihre Nextcloud, ziehen
  die Bilder ihrer Lehrkräfte von selbst dorthin („Bilder folgen dem Thema“).
  In der Ordner-Übersicht des Admins steht der Ordner dann als „hat jetzt
  eine andere Ablage“ und lässt sich löschen, sobald kein Modul mehr ein Bild
  daraus zeigt.
- Wer Link und Passwort kennt, sieht die Bilder aller dieser Lehrkräfte – der
  Admin also auch. Keine Fotos von Schülerinnen und Schülern.

### Freigabe einrichten

1. In der Nextcloud einen Ordner anlegen, z. B. `LearningModules`.
2. **Teilen → Link teilen**, **„Hochladen und Bearbeiten erlauben“**, ein
   **Passwort** setzen, Link kopieren.
3. Im Dialog Freigabelink und Passwort eintragen → **🔌 Verbinden**.

Verbinden prüft sofort: Die Freigabe öffnet sich mit dem Passwort, die App
legt den Unterordner `Bilder` an und schreibt (und löscht) eine Prüfdatei.
Das Passwort wird verschlüsselt gespeichert und nie wieder angezeigt.

**Nur mit Passwort:** Freigaben ohne Passwort nimmt die App nicht an – wer den
Link kennt, könnte den Ordner sonst lesen und ändern. Sie prüft das, indem sie
die Freigabe auch ohne Passwort zu öffnen versucht; gelingt das, lehnt sie ab.
Bei schon verbundenen Freigaben (Lehrkraft und Schule) prüft sie es bei jedem
Start: Lässt sich eine ohne Passwort öffnen – etwa weil es in der Nextcloud
entfernt wurde –, bleibt sie verbunden (sonst fehlten alle Bilder), der
Dialog warnt aber deutlich, bis ein Passwort gesetzt und eingetragen ist.

Eine „Dateiablage“ (nur Hochladen) reicht nicht: Die App muss den Ordner auch
lesen können (Bildauswahl, Auslieferung an Schüler).

### Wie die Bilder zu den Schülern kommen

Schülerinnen und Schüler kennen das Passwort nicht. Deshalb holt **dieser
Server** die Bilder mit dem Passwort aus der Nextcloud und reicht sie durch –
er speichert sie dabei nicht.

Der Ordner bleibt durch das Passwort geschützt; niemand außer dir und dem
Server kann ihn öffnen oder durchblättern. Im Modul steht ein Link auf diesen
Server (`…/api/nextcloud/files/<Kennung>/<Thema>/<Bild>`). Wer einen solchen
Link hat – etwa aus einem Quiz kopiert –, kann dieses **eine Bild** ansehen,
ohne Anmeldung (Schüler haben keine), aber weder den Ordner noch andere
Bilder. Öffentlich ist in der Nextcloud nichts.

**Frühere Lesefreigaben:** Eine ältere Fassung erlaubte zusätzlich eine
Lesefreigabe des Ordners `Bilder` ohne Passwort, aus der Schüler direkt luden.
Die gibt es nicht mehr: Beim Start hängt die App solche Links auf den Weg über
den Server um; der Dialog weist darauf hin, dass die Lesefreigabe in der
Nextcloud gelöscht werden kann.

### Freigabe trennen

**Freigabe trennen** zeigt zuerst, was an der Freigabe hängt: wie viele Bilder
(und wie groß) in welchen Themen stecken – auch in Kopien anderer Lehrkräfte
aus dem Shop. Ohne Bilder wird gleich getrennt, sonst gibt es drei Wege:

- **⬇ Zurück in die App holen und trennen:** Der Browser holt jedes Bild,
  verkleinert es wie beim Einfügen und speichert es wieder in den Modulen; erst
  danach wird getrennt. Das geht nur, solange die Bilder in der App damit unter
  der [Grenze](#grenze-fuer-bilder-in-der-app) bleiben – sonst bricht die App
  ab, bevor sich etwas ändert, und schlägt das Umziehen vor.
- **🚚 Zu einer anderen Nextcloud umziehen** (siehe unten).
- **Trotzdem trennen:** mit Liste der betroffenen Themen. Die Bilder fehlen
  dann in den Modulen; die Dateien bleiben in der Nextcloud. Wer später
  dieselbe oder eine andere Freigabe verbindet, hat alle Bilder zurück (siehe
  [Frühere Freigaben](#fruehere-freigaben)).

### Umziehen

Für eine andere Nextcloud (Schulwechsel, neue Cloud) unter **🚚 Zu einer
anderen Nextcloud umziehen** die neue Ordnerfreigabe und ihr Passwort
eintragen. Die App prüft sie sofort (Passwort, Schreibprobe), kopiert dann im
Hintergrund den Ordner `Bilder` hinüber und schaltet **erst danach** um. Die
Links in den Modulen bleiben gleich und zeigen ab dann auf die neue Freigabe.
Auch die neue Freigabe muss ein Passwort haben. Der Dialog
zeigt den Fortschritt. Bricht der Umzug ab, bleibt die bisherige Freigabe
verbunden – nichts fehlt. Die alte Freigabe wird nicht verändert und kann
nach dem Umzug gelöscht werden.

Einen anderen Freigabelink oben einfach einzutragen, lässt die App nicht zu,
solange die bisherige verbunden ist und Bilder aus ihr in Modulen stecken.

### Frühere Freigaben

Die Bild-Links tragen nur die Kennung der Lehrkraft, nicht die Freigabe. Ist
die bisherige Freigabe nicht mehr verbunden (getrennt, Ordner gelöscht,
Prüfung fehlgeschlagen) und wird eine andere eingetragen, zeigten die Links
sonst auf Dateien, die es in der neuen nicht gibt. Deshalb merkt sich die App
beim Trennen, Wechseln und Umziehen die bisherige Freigabe (samt Passwort,
verschlüsselt), solange noch Links daran hängen – höchstens fünf, je 180 Tage:

- Fehlt ein Bild in der jetzigen Freigabe, liefert der Server es aus einer
  früheren.
- Beim Prüfen und danach stündlich kopiert die App solche Bilder unter
  demselben Namen in die jetzige Freigabe – die Links bleiben gleich.
- Was in keiner Freigabe mehr liegt, listet der Nextcloud-Dialog
  („⚠️ … fehlen in deiner Freigabe“) mit Pfad. Wer die Dateien dort wieder
  ablegt, hat die Bilder sofort zurück.

## Bilder einfügen

- **📁 Bild auswählen** (in jedem Bildfeld, beim Drag-and-Drop-Hintergrund,
  bei Bild-Hotspots und beim Einfügen ins Arbeitsblatt) lädt das Bild in den
  Ordner `Bilder/<Thema>/` hoch. Gibt es den Dateinamen dort schon,
  bekommt das neue Bild `-2`, `-3` … angehängt – nichts wird überschrieben.
- **☁️ Aus Nextcloud** zeigt die Bilder eines Ordners, vorgewählt der des
  aktuellen Themas, und fügt eines mit einem Klick ein. Bilder lassen sich
  also auch direkt in der Nextcloud in diese Ordner legen.
- Klappt das Hochladen nicht (Nextcloud nicht erreichbar, Datei zu groß …),
  meldet die App „❌ Bild nicht gespeichert“ mit dem Grund. Das Bild landet
  dann nicht in der App – bitte später erneut einfügen.

Ohne verbundene Nextcloud bleibt das Bild in der App – siehe
[Grenze für Bilder in der App](#grenze-fuer-bilder-in-der-app).

Der Ordnername ist der Titel des Themas. Wird das Thema umbenannt, landen
neue Bilder im Ordner mit dem neuen Namen; vorhandene Links bleiben gültig.

Bilder werden vor dem Hochladen verkleinert (längste Kante 1600 px, wie in
der App). Meldet die App trotzdem, die Nextcloud nehme eine Datei nicht an,
ist die Grenze des Webservers vor der Nextcloud zu klein – bei nginx
`client_max_body_size` (Vorgabe 1 MB) erhöhen. Die genaue Ursache steht im
Log des Servers (`NextcloudApi`).

## Grenze für Bilder in der App

Ohne eigene Freigabe landen Bilder auf dem Server der App. Damit er nicht
vollläuft:

- **Verkleinern:** Fotos über 1600 px oder 600 KB rechnet der Browser vor dem
  Speichern herunter (JPEG bleibt JPEG, alles andere wird PNG – Transparenz und
  scharfe Kanten bleiben). SVG und GIF bleiben unverändert. Mit Nextcloud geht
  das Bild unverändert dorthin.
- **Hinweis** (Standard ab 20 MB je Lehrkraft): Beim Einfügen erscheint ein
  Hinweis mit dem Stand, am Knopf ☁️ Nextcloud ein Punkt, im Dialog der Stand.
- **Grenze** (Standard 50 MB): Neue Bilder lassen sich nicht mehr in der App
  speichern; die App bietet an, die Nextcloud einzurichten. Vorhandene Bilder
  bleiben, Module lassen sich weiter bearbeiten und speichern – der Server lehnt
  nur ein Speichern ab, mit dem **neue** Bilder in der App dazukämen (der
  Entwurf bleibt erhalten). Nach dem Verbinden bringt *Vorhandene Bilder
  auslagern* alles in die Nextcloud.
- **Gezählt** werden die Bilder in selbst verfassten Modulen der eigenen
  Themen, jedes Bild einmal – dasselbe, was sich auslagern lässt. Gekauftes und
  Übernommenes zählt nicht. Mit verbundener Nextcloud gibt es keine Grenze.

Die Werte stellt der Admin unter **Administration → Shop & Sicherheit → 🖼
Bilder in der App** ein (0 = aus). Bilder über einen Import oder eine Kopie
aus dem Shop prüft die Grenze nicht.

## Bilder im KI-Prompt

Im **🤖 KI-Prompt** erscheint bei verbundener Nextcloud **☁️ Bilder aus
meiner Nextcloud anbieten** mit der Wahl eines Ordners unter `Bilder`. Die KI
bekommt die Dateinamen dieses Ordners als Liste (`nc:<Ordner>/<Datei>`) und
darf nur daraus wählen – sie erfindet so keine Links. Sprechende Dateinamen
wie `flughafen-gate.jpg` helfen ihr bei der Wahl.

Beim Import macht die App daraus die Links auf deine Nextcloud. Ein Eintrag,
den es dort nicht gibt, bleibt leer; der Import-Bericht nennt ihn. Ist keine
Nextcloud verbunden, bleiben die Bildfelder leer, und der Bericht sagt, dass
erst die Nextcloud verbunden werden sollte.

### Bilder erst von einer KI erzeugen lassen

Für Wörter ohne passende Bilder (z. B. ein Memory Bild ↔ Wort): im KI-Prompt
unter **🎨 Bilder erst von einer KI erzeugen lassen**

1. die Wörter eintragen (je Zeile eines), Stil und Ordner prüfen – der Ordner
   ist ohne Angabe das Thema des Prompts;
2. **🎨 Prompt für Bilder** – kopieren und in einer Bild-KI (ChatGPT, Gemini,
   Copilot …) einfügen. Der Prompt gibt einen einheitlichen Stil vor, verbietet
   Text im Bild (sonst verrät das Bild die Lösung) und nennt je Wort einen
   festen Dateinamen;
3. die Bilder herunterladen und mit **📤 Bilder hochladen** oder per
   Hineinziehen hinzufügen. Die App ordnet sie den Wörtern zu – auch bei
   Namen wie „ChatGPT Image dog (1).png“; falsche oder fehlende Zuordnungen
   lassen sich je Wort auswählen. Umbenennen beim Speichern ist nicht nötig;
4. **⬆ In die Nextcloud laden** – jedes Bild kommt unter dem Namen seines
   Wortes in den Ordner. Eine neue Fassung ersetzt die alte.

Danach ist der Ordner im Quiz-Prompt gewählt und angehakt; der Prompt bietet
die Bilder der KI an.

## Bilder aus dem früheren Ordner der Schule

Eine frühere Version konnte Bilder im Nextcloud-Ordner des automatischen
Backups (beim Admin) ablegen, in `Bilder/<Name> (<Kennung>)/<Thema>/`. Diese
Bilder bleiben in den Modulen sichtbar – der Server liefert sie weiter aus.
Neue Bilder kommen dort aber nicht mehr hin.

Sobald die Lehrkraft ihre **eigene Freigabe verbindet**, kopiert die App diese
Bilder im Hintergrund nach `Bilder/<Thema>/` der eigenen Freigabe.

Zusätzlich hängt „Bilder folgen dem Thema“ (siehe
[Nextcloud der Schule](#nextcloud-der-schule)) jeden Link auf den früheren
Ordner in die Ablage der Lehrkraft um, **der das Thema gehört** (sonst des
Verfassers, sonst dessen, der das Bild hochgeladen hat) – eigene Freigabe
oder Nextcloud der Schule, auch wenn das Bild z. B. vom Admin stammt. Fehlt das Bild dort, kopiert
die App es hinüber; liegt es schon dort, nimmt sie es (auch wenn es beim Admin
inzwischen gelöscht ist). Hat noch niemand davon eine eigene Freigabe, bleibt
der Link, bis jemand verbindet. Das Server-Log meldet, wie viel umgehängt
wurde. Ein gleichnamiges, gleiches Bild wird wiederverwendet, ein
anderes bekommt `-2`, `-3` … angehängt. Der Dialog zeigt den Fortschritt und
das Ergebnis. Schlägt etwas fehl, versucht die App es später erneut,
„Verbinden“ sofort. Die alten Dateien bleiben beim Admin liegen, alte Links
(etwa in exportierten Dateien oder auf verbundenen Servern) funktionieren
also weiter.

## Vorhandene Bilder auslagern

Im Dialog unter **Vorhandene Bilder auslagern** → **🔍 Bilder in der App
suchen** listet die App deine Themen, in denen noch Bilder in der App liegen
(mit Anzahl und Größe). **📤 In die Nextcloud auslagern** lädt sie Thema für
Thema in den jeweiligen Ordner und ersetzt sie in den Modulen durch Links –
auch Bilder mitten im Text eines Arbeitsblatts. Gleiche Bilder gehen nur
einmal hoch (Dateiname `bild-<Prüfsumme>`); ein zweiter Lauf lädt nichts
doppelt. Gekaufte oder übernommene Module bleiben dabei unverändert.

**Automatisch:** Das muss niemand anstoßen. Sobald eine Lehrkraft eine Ablage
hat (eigene Freigabe oder Nextcloud der Schule), lagert die App beim Start und
danach stündlich alle Bilder aus der App aus, die in Modulen ihrer Themen
stecken – **auch in gekauften und übernommenen**. Je Lauf höchstens 300
Module, damit der erste Durchgang den Server nicht ausbremst; der Rest folgt
in den nächsten Läufen. Das Server-Log meldet, wie viel ausgelagert wurde.
Der Knopf oben macht dasselbe für die eigenen Module sofort.

## Export

Beim Export als **H5P** oder **Moodle-XML** holt der Server verlinkte Bilder
und bettet sie in die Datei ein – sie funktioniert dann auch ohne deine
Nextcloud. Was sich nicht holen lässt, bleibt ein Link; der Export-Bericht
sagt, wie viele. Der JSON-Export enthält die Links, so wie sie im Modul stehen.

## Backup

Unter **💾 Backup deiner Inhalte** → **Täglich sichern um …** und **⬆ Jetzt sichern** (nur mit eigener
Freigabe). Seit November 2026 sichert die App in den Ordner **`Sicherung`** – im Aufbau deines Notizbuchs:

```
Sicherung/
  LIESMICH.txt
  Elektrotechnik/                 ← Book
    Grundlagen/                   ← Bereich (und Abschnitte darunter)
      Ohmsches Gesetz/            ← Lernthema
        01 Arbeitsblatt.zlm       ← Dokument mit eingebetteten Quizzen, Bildern, deiner Beschriftung
        02 Kurzquiz Ohm.zlm       ← Quiz ohne Dokument (auch Übungen und HTML-Apps)
        03 Material – Tabelle.pdf ← Anhang als Originaldatei
        _lernthema.json           ← Titel, Reihenfolge, Kennungen
      _links.json                 ← 🔗 Links in diesem Ordner: Verweise, die Dateien liegen beim Original
  Unsortiert/…
  _Gesichert/2026-11-06/…         ← Ersetztes und Gelöschtes, 180 Tage
```

- Gesichert werden deine selbst verfassten Inhalte, keine Schülerdaten. Lernthemen nur einer Klasse
  (klasseneigene) und gekaufte Inhalte bleiben draußen.
- Geschrieben wird nur, was sich geändert hat. Verschiebst oder benennst du etwas im Notizbuch um, ziehen
  die Dateien mit um; Leeres verschwindet. Was die App ersetzt oder was in der App gelöscht wurde, liegt
  180 Tage unter `_Gesichert/<Datum>/`.
- Eine `.zlm` öffnet der [lm-editor](https://mmetzler-fes.github.io/lm-editor/) – auch offline – und
  LearningModules über **📂 Datei öffnen**.
- **Offline bearbeiten:** Bearbeitest du eine `.zlm` (z. B. im lm-editor) und speicherst sie wieder in
  `Sicherung`, bemerkt das der nächste Lauf. Das Notizbuch zeigt dann **✏️ N Dateien in der Nextcloud
  geändert → Ansehen …**:
  - **⬇ Übernehmen** macht die Datei zum Stand in der App – beim Dokument Inhalt, eigene eingebettete
    Quizze und deine Beschriftung, beim Quiz oder der HTML-App Titel, Inhalt und Untermodule (eine HTML-App
    wird dabei wieder geprüft). Den bisherigen Stand der App legt sie vorher als „… (App).zlm“ unter
    `_Gesichert` ab.
  - **✖ Verwerfen** legt die Datei aus der Nextcloud unter `_Gesichert` ab und schreibt wieder die Fassung
    der App.
  - Bis du entscheidest, überschreibt die App die Datei nicht. Andere Dateien (Anhänge,
    `_lernthema.json`), die draußen geändert wurden, sichert sie nach `_Gesichert` und schreibt sie neu.
  - Gemeldet wird nur, was wirklich bearbeitet wurde: Hat die Datei denselben Inhalt wie in der App, bleibt
    es still. Ist sie eine ältere Fassung, die die App selbst geschrieben hat, legt die App sie unter
    `_Gesichert` ab und schreibt ihren aktuellen Stand.
- **♻️ Wiederherstellen …** (im selben Abschnitt): einen Ordner aus `Sicherung` wählen – Book, Bereich
  oder Lernthema. Er kommt als **neues Book „Aus der Nextcloud (Datum)“** ins Notizbuch: Unterordner
  werden Bereiche, Lernthemen-Ordner Lernthemen, jede `.zlm` ein Modul mit neuer Kennung (Quiz-Verweise in
  Dokumenten zeigen auf die neuen Quizze), Anhänge werden neu hochgeladen, deine Beschriftung kommt mit.
  Vorhandenes bleibt unberührt; Doppeltes räumst du danach selbst auf. Auch `.zlm`, die du draußen in einen
  Lernthemen-Ordner gelegt hast, kommen mit.
  🔗 Links (`_links.json`) entstehen wieder als Links: auf das mit wiederhergestellte Lernthema, sonst auf
  das Original, wenn es noch im Notizbuch ist – ohne zweite Kopie.
- Der frühere Ordner `Backups` mit je einer JSON-Datei pro Lernthema bleibt, wie er ist, wird aber nicht
  mehr fortgeschrieben.

Schlägt ein Backup fehl, kommt eine Mail, und die App versucht es stündlich erneut.

## Dokumente als Dateien

Mit freigeschalteten [Dokumenten](dokumente.md#in-der-nextcloud) legt die
App jedes Dokument zusätzlich als .odt und PDF (Blatt und Lösung) im Ordner
**Arbeitsblätter** ab – in der Ordnerstruktur des Notebooks. Mit der
Nextcloud der Schule unter `Arbeitsblätter/<Name> (<Kennung>)/`.

## Wichtig

- Die App sieht nur den freigegebenen Ordner – kein Konto, keine anderen
  Dateien. Wer Link und Passwort der Freigabe kennt, kann den Ordner
  bearbeiten; das Passwort bleibt deshalb in der App verschlüsselt.
- Wer eine Datei in der Nextcloud löscht oder verschiebt, macht das Bild in
  allen Modulen kaputt, die es zeigen – auch bei Lehrkräften, die das Thema
  über den Shop nutzen.
- Der Ordnername ist der Titel des Themas. Wird das Thema umbenannt, landen
  neue Bilder im Ordner mit dem neuen Namen; vorhandene Links bleiben gültig.

## Technik

Alles läuft über den Server (die Nextcloud erlaubt dem Browser keine Zugriffe
von fremden Seiten) und die öffentliche WebDAV-Schnittstelle der Freigabe:
`/public.php/webdav/` (Benutzer = Kürzel) oder in neueren Versionen
`/public.php/dav/files/<Kürzel>/`. Bild-Links über den Server:
`/api/nextcloud/files/…` (eigene Freigabe), `/api/nextcloud/sch/<Schule>/<Ordner>/…`
(Nextcloud der Schule, `school_nextcloud`); `/api/nextcloud/school/…` nur noch
für Bilder im früheren Ordner des Admin-Backups. Schuladmin-Endpunkte unter
`/api/my-school/nextcloud`, Admin-Endpunkte für die des Servers unter
`/api/server-nextcloud` (Eintrag in `school_nextcloud` mit der Kennung
`__server__`; Code: `school-nextcloud.service.ts`). Ausgeliefert werden nur Bilddateien unter `Bilder/`. Nur https,
keine internen Adressen, keine Weiterleitungen. Code:
`src/nextcloud/`, Oberfläche in `src/renderer/js/views/nextcloud.js`.
