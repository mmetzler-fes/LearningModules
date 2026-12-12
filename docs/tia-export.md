# SPS-Labor → TIA Portal (⬇ TIA)

Im SPS-Labor (Ablaufkette) erzeugt **⬇ TIA** zwei Dateien für TIA Portal (V20, S7-1500/S7-1200):

- **LM_Ablauf.scl** – externe SCL-Quelle: FB `LM_Ablauf` (Schrittmerker wie GRAPH, auch Parallel- und
  Alternativzweige, Sprünge, mehrere Ketten, INIT, alle Bestimmungszeichen N S R L D P DS DR SD SL), Instanz-DB
  `LM_Ablauf_DB` und Programmzyklus-OB `LM_Main`. In TIA: *Externe Quellen → Neue externe Datei hinzufügen →
  Rechtsklick → Bausteine aus Quelle generieren*. Vorhandene Bausteine bleiben unberührt.
- **LM_Variablen.xlsx** – PLC-Variablentabelle `LM_Variablen` im Format des TIA-Exports (*PLC-Variablen →
  Importieren*). Gibt es die Variablen im Projekt schon (gleiche Namen/Adressen), weglassen. Optional Präfix.

Zuordnungstabelle → TIA: mit Adresse = PLC-Variable (E/A werden %I/%Q); Name mit Punkt (dbVar.xAppEn) =
DB-Variable; Eingang ohne Adresse und HMI-Merker = VAR_INPUT (im Aufruf in `LM_Main` verschalten); Ausgang
ohne Adresse = VAR_OUTPUT; Merker/Zeitglied ohne Adresse = Static. Der FB schreibt nur Variablen, die die Kette
setzt. Mehrere Ketten laufen wie in der Simulation nacheinander (eine spätere Kette sieht den neuen Schritt
einer früheren).

Prüfung: `test/tia-export.test.js` lässt die erzeugte SCL im Interpreter von SPS-Labor Pro laufen und vergleicht
Zyklus für Zyklus mit der Simulation. Formatvorlagen: TIA-V20-Exporte des Nutzers (CPU 1512SP F-1 PN).
In echtem TIA noch ungetestet.
