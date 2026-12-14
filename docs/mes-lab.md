# MES im SPS-Labor Pro

Das SPS-Labor Pro hat ein eingebautes MES: Die SPS fragt es mit der Nummer des Werkstückträgers, was zu tun ist, und
meldet Beginn und Ende der Bearbeitung. Es läuft ganz im Browser, jeder Schüler hat sein eigenes.

## Bedienung

- **🏭 SPS ↔ MES** (links unter „Schnittstellen“): Auftragstabelle mit Träger-Nr., Schritt, Station und vier Parametern, dazu
  der Stand (offen, in Arbeit, fertig) und das Protokoll. Aufträge lassen sich im Lauf ändern, die Simulation läuft weiter.
  „↺ Alle wieder offen“ setzt den Stand zurück, ebenso ⏹ Stopp und ▶ Start.
- **Je Träger gilt der kleinste Schritt, der noch nicht fertig ist** – und nur an der Station, die dort steht. Sonst lautet die
  Antwort „keine Operation“ und der Träger fährt durch.
- **🔒** (Lehrkraft): Schüler sehen die Auftragstabelle, ändern sie aber nicht.
- In einem neuen Labor: „🏭 MES einrichten“ legt die Tabelle, den Datenbaustein `dbMesUA` und seine PLC-Datentypen an. Den
  Baustein, der anfragt (im Beispiel `fbMES4lite`), schreibt man selbst.

## Beispiel „CPM-Bohrstation mit MES (Level 3)“

Übersicht → „📂 CPM-Bohrstation mit MES“ (nur Lehrkraft, ersetzt den Inhalt des Labors). Bausteine, Namen und Aufteilung wie im
TIA-Projekt, mit diesen Unterschieden: `fbOpMode` mit zwei Betriebsarten (Einrichten, Automatik), `fbSequencer` mit
`xINIT`/`xENABLE`, Zahlensteller „WST ID“ statt RFID (`fbIdent`), kein Zeitstempel (`ldtTimeStamp`), Einrichten über die
HMI-Seite MAN.

1. ▶ Start, dann den Schalter **Man/Auto** umlegen: Das schaltet die Steuerung ein.
2. **Start** an der Anlage drücken (gibt auch den Not-Halt frei), Nummer am Zahlensteller einstellen, „Pallete_auflegen“.
3. Träger 1 bohrt rechts, 2 links, 3 beide Seiten. Träger 4 fährt durch, weil erst die Montage dran ist.

**Absichtlich wie im TIA-Original** (gut zur Fehlersuche): Nach Stopp mitten im Bohren, Reset und neuem Start meldet
`fbProcessControl` (Schritt 330) dem MES „fertig“, obwohl nicht zu Ende gebohrt wurde.

## Schnittstelle

`"dbMesUA".Query` (PLC-Datentyp `stMESQuery`), in der echten Anlage über OPC UA. Ablauf: SPS setzt `xStart` → MES setzt
`xQryBusy` → SPS nimmt `xStart` zurück → MES schreibt die Antwort und nimmt `xQryBusy` zurück.

| uiMClass / uiMNo | Bedeutung | Antwort |
| ---------------- | --------- | ------- |
| 100 / 3  | GetOp: Was ist mit dem Träger zu tun? | `udiONo`, `uiOPos`, `uiOpNo`, `adiPar[1..4]` – alles 0 = nichts |
| 101 / 10 | OpStart: Bearbeitung beginnt | – |
| 101 / 20 | OpEnd: Bearbeitung fertig | – |

Kern ohne DOM: `lm-editor/src/labs/mes-core.js` (Tests `test/mes-core.test.js`), Bedienung `mes-ui.js`. Im Dokument steht nur
die Auftragstabelle (`preset.mes`); Stand und Protokoll gehören zum Lauf.

Später: libreMES als zweite Quelle (gleiche Schnittstelle).
