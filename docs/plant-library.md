# Bibliothek der Anlagen (SPS-Labor)

Anlagen des SPS-Labors (lm-editor/src/labs/plant-core.js) lassen sich ablegen und in anderen
Arbeitsblättern wieder einsetzen.

- **Mitgeliefert** (`PLANT_EXAMPLES`): Zylinder schiebt Teile, Biegewerkzeug, Torsteuerung, Bördelvorrichtung.
- **Eigene**: ⚙ Anlage → „📚 In der Bibliothek ablegen“ (Name, Beschreibung, wahlweise mit Schrittkette).
  Gespeichert wird die Anlage mit den Einträgen der Zuordnungstabelle, die sie verwendet (mit Kette: alle).
- **HMI-Bild**: Gehört zur Anlage ein HMI, wird es mit seinen Variablen abgelegt und beim Einsetzen mitgenommen – auch
  zwischen SPS-Labor und SPS-Labor Pro (fehlende Variablen entstehen als HMI-Merker bzw. im HMI-Datenbaustein).
  „⇥ Aus Anlage…“ am HMI verschiebt Bedienfelder der Anlage (z. B. „Testbetrieb“) auf einen Reiter wie MAN.
- **Ordner**: unter „🗂 Meine Anlagen“ beliebig verschachtelt – „+📁 Ordner“, „+📁“ am Ordner (Unterordner),
  ✎ umbenennen, „📁 …“ verschieben (auch Ordner), ✕ löschen (Inhalt rückt eine Ebene nach oben). Mit der Maus
  lassen sich Anlagen und Ordner auf einen Ordner ziehen. Aufgeklappte Ordner merkt sich der Browser. 🔎 sucht
  in Name, Beschreibung und Ordnerpfad.
- **Eigener Menüpunkt** „🏭 SPS-Anlagen“ (Seitenleiste der Lehrkraft, js/views/plant-library-view.js): dieselbe Ansicht
  wie im Labor (lm-editor/src/labs/plant-library-ui.js), ohne „Einsetzen“, mit 👁 Vorschau (Anlage + Symbole) –
  zum Ordnen, ohne ein Arbeitsblatt zu öffnen.
- **PLC-Lab**: „📂“ am Ordner übernimmt viele .plclab-Dateien auf einmal in diesen Ordner („📂 PLC-Lab-Dateien…“ oben: ganz oben)
  (Bilder daneben und TIA-Variablentabelle .xml mit auswählen; Hinweise des Imports stehen in der Beschreibung,
  gleichnamige werden ersetzt), wahlweise gleich geteilt. Umsetzung: lm-editor/src/import/plclab.js.
- **Zahlensteller** („🔢 Zahlensteller“): Zahl einstellen wie am BCD-Steller, z. B. die Nummer des Werkstückträgers statt des
  RFID-Chips. Ziffer oben antippen = größer, unten = kleiner, Tastenfeld rechts = Nummer eintippen (große Tasten für Finger
  und Stift). Geht auch bei ⏹ Stopp, die Zahl bleibt stehen. Liefert INT an einen Eingang (z. B. %IW20). Der PLC-Lab-Import
  übernimmt so die „Digital-Anzeige“ mit Stellrädern; ohne Stellräder wird sie weiter ausgelassen.
- **Klemmung**: Zylinder können eine Arretierung haben (⚙ Zylinder → „Klemmung lösen“): Sie fahren nur, solange das Signal 1 ist.
  Der PLC-Lab-Import trägt sie ein, wenn die Datei ein sonst ungenutztes Signal „klemmung“ bildet und es genau eine
  senkrechte Achse gibt (Bohrstation CPM Drilling); der Hinweis steht in der Beschreibung.
- **Geteilt**: Schalter „👥 geteilt“ – für alle Lehrkräfte dieses Servers sichtbar (zum Einsetzen, nicht zum Ändern).
- **Einsetzen**: „📚 Anlage aus der Bibliothek“. Vorhandene Symbole werden übernommen (auch xSF1 für SF1),
  fehlende kommen an ihren Platz in der Tabelle (Adresse und Kontaktart aus dem Eintrag).

Server: Tabelle `plant_template` (ownerId, title, description, data, shared, folderId) und `plant_folder`
(ownerId, name, parentId), `GET/POST /api/plant-library`, `PATCH /api/plant-library/:id` (`{ shared?, folderId?, title? }`),
`DELETE /api/plant-library/:id`, `GET/POST /api/plant-library/folders`, `PATCH/DELETE /api/plant-library/folders/:id`
– nur Lehrkräfte. Geteilte Einträge anderer kommen mit `folderPath` (Ordner der Besitzerin, nur zum Ansehen).
Im Browser hängt die Ablage an `window.lmPlantLibrary` (lm-host.js); der eigenständige lm-editor
speichert im Browser (localStorage, plant-library.js `localLibrary`, auch mit Ordnern).

Später denkbar: Teilen über den Shop bzw. verbundene Server wie andere Lernmodule.
