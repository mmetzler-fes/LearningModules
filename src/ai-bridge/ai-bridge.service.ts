import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import * as crypto from 'crypto';
import { NotebookNode } from '../core/entities/notebook-node.entity';
import { NotebookPlacement } from '../core/entities/notebook-placement.entity';
import { LearningTopic } from '../core/entities/learning-topic.entity';
import { LearningModule } from '../core/entities/learning-module.entity';
import { PlanNode } from '../core/entities/plan-node.entity';
import { PlanEntry } from '../core/entities/plan-entry.entity';
import { DocumentVersion } from '../core/entities/document-version.entity';
import { NotebooksService } from '../notebooks/notebooks.service';
import { PlansService } from '../plans/plans.service';
import { TopicsService } from '../topics/topics.service';
import { docSpec, withBlockIds } from '../worksheets/docspec';
import { subtreeIds } from '../notebooks/notebook-rules';
import { planSubtree } from '../plans/plan-rules';
import { docChanged } from '../core/events/doc-changes';
import { AiBridgeSessionRow } from '../core/entities/ai-bridge-session.entity';
import { collectImages, maskImages, unmaskImages } from './ai-images';
import { AI_QUIZ_TYPES, isAiQuizType, quizFormat, quizProblems, quizTypeName } from './quiz-format';
import { soleDocument } from '../topics/sole-document';
import { ModuleDraft } from '../core/entities/module-draft.entity';
import { TopicLink } from '../core/entities/topic-link.entity';

export interface AiBridgePermissions {
  organize: boolean;
  writeDocs: boolean;
}

export interface AiBridgeScope {
  /** Freigegebene Knoten im Lernnotizbuch (inkl. Unterbaum); '*' = gesamtes eigenes Lernnotizbuch. */
  notebookNodeIds: string[];
  /** Freigegebene Knoten in der Planung (inkl. Unterbaum); '*' = gesamte eigene Planung. */
  planNodeIds: string[];
  /** Darf die KI auch auf Themen unter „Unsortiert“ zugreifen? */
  includeUnsorted: boolean;
  /** Einzelne Lernthemen zusätzlich (z. B. das Lernthema eines Blatts, das neu aufbereitet wird). */
  topicIds?: string[];
  /** Neu aufbereiten: die Dokumente, um die es geht (für Anleitung und Baum). */
  moduleIds?: string[];
  permissions: AiBridgePermissions;
}

export type UndoAction =
  | { kind: 'delete_nb_node'; id: string; label: string }
  | { kind: 'rename_nb_node'; id: string; oldTitle: string; label: string }
  | { kind: 'restore_doc_settings'; id: string; old: any; label: string }
  | { kind: 'move_topic'; topicId: string; oldNodeId: string | null; oldOrderIndex: number; existed: boolean; label: string }
  | { kind: 'delete_nb_link'; id: string; label: string }
  | { kind: 'restore_nb_link'; topicId: string; nodeId: string | null; orderIndex: number; label: string }
  | { kind: 'move_modules'; fromTopicId: string; toTopicId: string; moduleIds: string[]; oldOrder: Array<{ id: string; orderIndex: number; parentId: string | null }>; label: string }
  | { kind: 'delete_plan_node'; id: string; label: string }
  | { kind: 'rename_plan_node'; id: string; oldTitle: string; label: string }
  | { kind: 'delete_plan_entries'; ids: string[]; label: string }
  | { kind: 'restore_plan_entry'; entry: { id: string; ownerId: string; nodeId: string; topicId: string; orderIndex: number }; label: string }
  | { kind: 'delete_topic'; id: string; label: string }
  | { kind: 'rename_topic'; topicId: string; oldTitle: string; oldDescription: string; doc: { id: string; title: string } | null; label: string }
  | { kind: 'delete_module'; topicId: string; moduleId: string; label: string }
  | { kind: 'restore_module'; topicId: string; moduleId: string; oldTitle: string; oldContent: any; label: string };

export interface AiBridgeLogItem {
  at: string;
  op: string;
  summary: string;
}

/**
 * Ein Lauf der KI (ein Aufruf von /batch): vorläufig übernommen, die Lehrkraft nimmt ihn an oder
 * lehnt ihn ab. Ablehnen macht seine Änderungen rückgängig (`actions` rückwärts) und verwirft seine
 * Entwürfe. `drafts`: Änderungen an Inhalten, die Schüler gerade sehen – sie liegen als 📝 Entwurf
 * bereit und werden erst beim Annehmen wirksam. `touched`: Stand der berührten Module danach, um
 * beim Ablehnen zu merken, was die Lehrkraft inzwischen selbst geändert hat.
 */
export interface AiBridgeRun {
  id: string;
  at: string;
  summaries: string[];
  actions: UndoAction[];
  drafts: Array<{ moduleId: string; topicId: string; title: string }>;
  touched: Array<{ id: string; title: string; updatedAt: number }>;
  status: 'open' | 'accepted' | 'rejected';
  decidedAt?: string;
}

export interface AiBridgeSession {
  id: string;
  tokenHash: string;
  tokenPreview: string;
  userId: string;
  createdAt: number;
  expiresAt: number;
  scope: AiBridgeScope;
  undoStack: UndoAction[];
  log: AiBridgeLogItem[];
  /** `regenerate`: Blatt neu aufbereiten – nur Dokumente überarbeiten. */
  purpose: 'regenerate' | 'paste' | null;
  /** Dauerhafter Zugang: Token bleibt, die Lehrkraft schaltet ihn zeitweise ein (`expiresAt`). */
  persistent: boolean;
  runs: AiBridgeRun[];
}

export type AiBridgeOp =
  | { op: 'create_notebook_node'; kind: 'book' | 'area' | 'section'; title: string; parentId?: string | null; ref?: string }
  | { op: 'rename_notebook_node'; id: string; title: string }
  | { op: 'set_doc_settings'; id: string; kurs?: string; titelmuster?: string; numbering?: 'tree' | 'flat' | 'off' | 'inherit' }
  | { op: 'move_topic'; topicId: string; targetNodeId: string | null; index?: number | null }
  | { op: 'create_link'; topicId: string; targetNodeId: string | null; index?: number | null; ref?: string }
  | { op: 'delete_link'; linkId: string }
  | { op: 'rename_topic'; topicId: string; title: string; description?: string }
  | { op: 'move_modules'; moduleIds: string[]; topicId: string }
  | { op: 'create_plan_node'; kind: 'folder' | 'plan' | 'area' | 'section'; title: string; parentId?: string | null; ref?: string }
  | { op: 'rename_plan_node'; id: string; title: string }
  | { op: 'link_to_plan'; parentId: string; items: Array<{ type: 'topic' | 'nbnode' | 'plan'; id: string }> }
  | { op: 'remove_plan_entry'; entryId: string }
  | { op: 'create_topic'; title: string; description?: string; targetNodeId?: string | null; ref?: string }
  | { op: 'create_document'; topicId: string; title: string; kind?: 'arbeitsblatt' | 'klassenarbeit' | 'text'; spec: any; ref?: string }
  | { op: 'update_document'; moduleId: string; title?: string; spec?: any; kind?: 'arbeitsblatt' | 'klassenarbeit' | 'text' }
  | { op: 'create_attachment'; topicId: string; title: string; files: Array<{ url: string; name: string; size?: number; type?: string }>; teacherOnly?: boolean; ref?: string }
  | { op: 'create_quiz'; topicId: string; type: string; title: string; content: any; ref?: string }
  | { op: 'update_quiz'; moduleId: string; title?: string; content: any };

/** Dateien eines Anhangs: nur Links der eigenen Nextcloud (…/api/nextcloud/…), sonst null. */
export function attachmentFiles(raw: any): Array<{ url: string; name: string; size: number; type: string }> | null {
  if (!Array.isArray(raw) || !raw.length || raw.length > 20) return null;
  const out = [];
  for (const f of raw) {
    const url = String(f?.url || '').trim();
    const name = String(f?.name || '').trim().slice(0, 200);
    if (!name || !/^(https?:\/\/[^\s"'<>]+)?\/api\/nextcloud\/[^\s"'<>]+$/.test(url)) return null;
    const size = Number.isFinite(Number(f.size)) && Number(f.size) >= 0 ? Math.round(Number(f.size)) : 0;
    out.push({ url, name, size, type: String(f.type || 'application/octet-stream').slice(0, 100) });
  }
  return out;
}

/** Labore im Blatt (lm-editor/src/labs/lab-core.js) – Schüler bauen darin selbst etwas auf; im Druck ein Bild. */
const LAB_REFERENCE = {
  block: '{ type: "lab", lab: "zeiger" | "bode" | "ortskurve" | "logik" | "regelkreis" | "sps" | "struktogramm" | "sql" | "code" | "esp32" | "antwort" | "zeichnung", preset: {…} } – ohne preset gilt die Grundeinstellung. locked: true an einem Eintrag = für Schüler fest.',
  formeln: 'Komplexe Formeln: 3 + j4, 5∠30° (Grad), 10k, 100n, 4,7µ, R || X (parallel), abs(), arg() (Grad), conj(), sqrt(), polar(r; φ). Bode/Ortskurve: f, w (= ω), s (= jω).',
  zeiger: '{ xmin: -1, xmax: 13, ymin: -4.5, ymax: 4.5 (cm), grid: 0.5, scales: { "V": 2, "A": 0.5 } (Wert je cm), items: [{ id, name: "U", unit: "V"|"A"|"Ω"|"VA"|"W"|"var"|"S"|"", value: [re, im] ODER expr: "U / Z", x0, y0 (Anfang in cm) ODER anchor: "<id>" (Anfang an dessen Spitze), color: "#d62728", width: "f"|"m"|"d", show: false (nur Wert), locked }] }',
  bode: '{ params: [{ name: "R", value: "1k" }], curves: [{ id, name: "H", expr: "1/(1 + s*R*C)", color }], fmin: 10, fmax: 100000, dbmin: -60, dbmax: 10, phase: true, mark3db: true }',
  ortskurve: '{ params: [...], curves: [{ id, name: "Z", expr: "R + j*w*L" }], var: "f", from: 10, to: 10000, log: true, unit: "Ω", marks: true, cursor: null }',
  sps: '{ io: [{ id, kind: "in"|"out"|"mem", name: "S1", addr: "%I0.0", desc: "Start", contact: "NO"|"NC"|"latch" }], steps: [{ id, name: "S_1", initial: true, trans: "S1 AND NOT B2", actions: [{ id, q: "N"|"S"|"R"|"L"|"D"|"P"|"DS"|"DR"|"SD"|"SL", time: "T#2s", text: "Zylinder ausfahren", var: "Y1", cond: "" }] }], back: true } – Ablaufkette nach IEC 61131-3, Transition steht am Schritt davor; Schrittzeit S_2.T >= T#3s; Zeitglied: io kind "tim" (tonT1), Aktion D T#3s auf tonT1, Transition tonT1.Q. Verzweigungen als Element in steps (auch verschachtelt): alternativ { id, type: "alt", branches: [{ id, trans: "B1", steps: [...], jump: "S_2" (optional, Sprung statt Zusammenführung) }] } – die Transition des Schritts davor entfällt; parallel { id, type: "par", branches: [{ id, steps: [...] }], trans: "B3 AND B4" } – davor gilt die Transition des Schritts davor, trans nach der Synchronisation, letzte Schritte der Zweige ohne trans. Anlage (optional, wie PLC-Lab): plant: { v: 2, w: 24, h: 12, locked?: true, items: [ { id, type: "button", x, y, in: "S1", lamp?: "H1", label } | { type: "lamp", out, color } | { type: "conveyor", x, y, w, out, rev?, speed } | { type: "cylinder", x, y, dir: "right"|"left"|"up"|"down", stroke, speed, out, ret? (ohne: Feder), ext?, home? (Endlagen-Eingänge); Gehäuse = Hub + 0,8, Platte davor } | { type: "object", x, y, w, h, fixed?, material: "metal"|"plastic"|"wood", color?, shape?: "round", bendable? } | { type: "sensor", x, y, w, h, in, kind: "light"|"prox", material?, nc? } | { type: "creator", x, y, out?, every?, object: { w, h, material } } | { type: "destroyer", x, y, w, h } | { type: "gate", x, y, w, h, travel, speed, open, close, isOpen, isClosed, bar? (Druckleiste), start?: "open" } ]; Zylinder auch startExt (Grundstellung ausgefahren), plate/plateThick (Platte quer/längs), mount: "<Zylinder-id>" (fährt mit); Objekt pick (antippen = entnehmen), look: "wall"; Erzeuger manual (antippen = einlegen), place: { x, y }; Draufsicht: plant.view "top" (keine Schwerkraft), Band mit dir "up"|"down"|"left"|"right" und h (Breite), Objekt deco (Fläche ohne Widerstand) und label, look "rim" (Felge); Zylinder ghost (wirkt nicht auf Teile), press: "BG10" + pressDelay (s): Druck erreicht nach dieser Zeit in der Endlage; Bilder: Objekt (auch mount am Zylinder, auch object des Erzeugers) img bzw. Zylinder plateImg = "data:image/png;base64,…" (svg, jpeg, gif, webp), gestreckt auf den Kasten, Physik bleibt der Kasten; Behälter (Flüssigkeit): { type: "tank", x, y, w, h, in1: "Q1", in2?, drain: "Q3", heat?, stir?, empty?: "B1", mid?: "B2", full?: "B3", temp?: "xTemp", level?: "iFuellstand" (Analogwert 0…levelMax, Standard 27648, für Vergleiche wie iFuellstand >= 6912 – io-Zeile kind "in", addr "%IW200"), rate (Anteil/s je Zulauf, 0.05), drainRate (0.1), midAt (0.5), fullAt (0.95), tempTarget (°C, 60), heatRate (K/s, 5) }; LC-Display: { type: "lcd", x, y, cols: 16, rows: 2, lines: ["Besucher: {iAnzahl:4}", "{xStoer?Störung:Betrieb}"], color?: "green"|"blue", noHw? } – Platzhalter {Name}, {Name:4} (Breite), {Name:5.1} (Nachkommastellen), {Name?Text bei 1:Text bei 0}; das erste LCD erscheint mit 🔌 Hardware auch am ESP32-Board; Temperatur vom LM75 am Board: io-Zeile kind "in", addr "%IW64" (°C); Poti: { type: "poti", x, y, w: 5, in: "iwPoti", value: 0 } liefert 0…27648 (io-Zeile kind "in", addr "%IW4", am Board GPIO 34); Lampe dim: true = Helligkeit aus Wert 0…27648 (z. B. PWM "%QW4", am Board GPIO 2); LCD-Platzhalter {Name:3%} = Analogwert in Prozent; Temperatursensor (Anzeige, im Lauf gedrückt halten = Finger drauf): { type: "temp", x, y, h: 5, in: "rTemp", ambient: 22 } (io %IW64, REAL °C); LEDs wie am Board: { type: "leds", x, y, byte: "QB0", mode: "bar"|"seg7" } zeigt Q0.0…Q0.7 (7-Segment: a = Q0.0 … g = Q0.6, Punkt = Q0.7) } – Einheiten ≈ cm, y nach unten; Symbole aus io; Öffner (contact "NC") gilt auch für Sensoren/Endlagen der Anlage. init: "INIT" (Eingang setzt die Kette in den Initialschritt)',
  antwort: '{ format: "text" | "relation" | "code", lines: 4 (Höhe 1–40), text: "Anfangstext", solution: "Musterlösung (Schüler nur mit 💡)" } – freie Antwort, die die Lehrkraft bewertet (Klassenarbeit: Punkte an der Aufgabe, Eingabe in der Ergebnisansicht). relation: Relationenmodell, Primärschlüssel ++x++ (unterstrichen), Fremdschlüssel +~x~+ (gestrichelt). Braucht eine id am Block.',
  zeichnung: '{ template: { src: "data:image/svg+xml;base64,… (draw.io-SVG mit eingebetteter Zeichnung)", w, h } | null, solution: { src, w, h } } – Zeichnung in draw.io (z. B. ERM) aus der Vorlage; bewertet die Lehrkraft. Braucht eine id am Block.',
  struktogramm: '{ title: "Programmname", view: "nsd" (Struktogramm) | "pap" (Programmablaufplan), views: "beide"|"nsd"|"pap" (Ansichten der Schüler), fest: true (Schüler füllen nur Lücken; ohne: sie dürfen alles ändern), tree: [Bausteine], solution: { tree: [Bausteine] } (Musterlösung, gleiche ids wie in tree; Schüler nur mit 💡) } – Baustein: { id: "b1", type, text, gap: true (Textlücke: text leer lassen) }; type: "cmd" Anweisung, "io" Ein-/Ausgabe, "sub" Unterprogramm (children: [Bausteine] = sein Ablauf, als eigener Abschnitt; nur beim ersten Aufruf angeben), "exit" Aussprung aus der Schleife, "while" kopfgesteuert (text "solange …"), "for" Zählschleife (text "für i = 1 bis 10"), "repeat" fußgesteuert (text "solange …" oder "bis …") – Schleifen mit children: [Bausteine]; "if" mit branches: [{ label: "ja", children: [...] }, { label: "nein", children: [...] }]; "case" mit branches: [{ label: "1", children }, …, { label: "sonst", children }]; "slot" Baulücke (Schüler bauen hier selbst). Beide Ansichten entstehen aus demselben Baum. Für eine leere Aufgabe tree: [] und nur solution.',
  sql: '{ db: "fahrschule_1"|"fahrschule_3"|"fahrschule_5"|"fahrradvermietung_1"|"fahrradvermietung_4"|"fahrradvermietung_7"|"kino_1"|"musikschule_4" ODER script: "<MySQL-Skript CREATE TABLE …; INSERT …;>", dbLabel: "Name", allowWrite: false (true = Schüler dürfen INSERT/UPDATE/DELETE), query: "Anfangstext im SQL-Feld", solution: "Musterlösung (SQL) – für ✓ Prüfen, Punkte in Klassenarbeiten und Lösungsdruck; Schüler sehen sie erst mit 💡" } – den Fingerabdruck zum Prüfen (check) trägt das Labor ein, sobald die Lehrkraft die Vorgabe einmal öffnet und übernimmt. SQL-Abfragen üben (MySQL-nah, && und || gibt es nicht); Tabellen anlegen/löschen geht nie.',
  code: '{ lang: "python"|"javascript", code: "Startcode (darf leer sein)", tests: [{ id: "t1", kind: "expr", expr: "fahrenheit(100)", want: "212" (leer: Ausdruck muss wahr sein; Kommazahlen mit Toleranz) } | { id, kind: "io", input: "3\\n4" (Eingaben für input()/prompt(), je Zeile eine), want: "7" (erwartete Ausgabezeilen), match: "contains"|"exact" } | { id, kind: "code", code: "assert summe([]) == 0" (JavaScript: assert(summe([]) === 0)) }; je Test points (Vorgabe 1), hidden (Schüler sehen nur ✓/✗), label], rules: [{ id: "r1", kind: "must"|"mustNot", word: "for" | "max(" | "def summe", points }], solution: "Musterlösung (Schüler nur mit 💡, Lösungsdruck)", examTests: false (true = Testergebnisse in der Klassenarbeit sichtbar) } – Code-Labor: Programmieren mit Testfällen, die das Labor im Browser prüft (Python über Pyodide); Punkte = Anteil bestandener Tests/Regeln, ohne Tests bewertet die Lehrkraft. Parsons (Zeilen ordnen): mode: "parsons", parsons: "das richtige Programm" (Schüler bekommen seine Zeilen gemischt und ordnen sie per Ziehen/Antippen), distractors: ["for x in range(liste):"] (Ablenkerzeilen, gehören nicht hinein), joins: [2] (Zeilennummern, die mit der Zeile davor ein Teil bilden, z. B. def-Kopf + erste Zeile), indent: true|false (Einrückung gehört zur Aufgabe; Vorgabe Python true, JavaScript false); ohne tests zählt die Reihenfolge (Teilpunkte), mit tests wird das geordnete Programm getestet. Gute Aufgaben: kurzer Text zur Aufgabe im Dokument davor, 3–6 Tests inkl. Randfällen (leere Liste, 0, negative Zahl), bei Anfängern Parsons vor freiem Schreiben. Braucht eine id am Block.',
  esp32: '{ code: "Arduino-Programm (C++) als Startcode – setup() und loop()", board: { display: "led"|"7seg" (Jumper LED-Leiste oder 7-Segment), analog: "poti"|"ldr" (Jumper GPIO 34), backlight: "prg"|"pwm"|"on" (Jumper LCD-Licht; pwm = Helligkeit über GPIO 2), speaker: "on"|"off" (Jumper Lautsprecher), bounce: false (true = Taster prellen) }, examples: true (false = Schüler sehen keine 📂 Beispiele), solution: "Musterlösung (Arduino-C++; Schüler nur mit 💡, Lösungsdruck)", tests: [{ id: "t1", label: "S3 zählt hoch", points: 1, hidden: false, board: {…Jumper}, inputs: { poti: 0.5, ldr: 0.6, temp: 22.5 }, steps: [{ t: 200, set: { S3: true } } (Taster S1–S4 true/false, poti/ldr 0…1, temp °C, serial: "Text\n"), { t: 300, set: { S3: false } }, { t: 600, within: 300 (ms, bis die Ausgabe stimmen muss), expect: { bar: "10000000" (LED-Leiste GPIO 9,10,14,4,33,15,13,32; 1 = leuchtet, - = egal), led12: 1, led2: 0, lcd: ["Zeile 1", null], serial: "Teiltext seit der letzten Erwartung", tone: 440 (0 = still) } }] }] (Prüfungen = Abläufe; Punkte = Anteil bestandener Prüfungen, auf dem Server bei der Abgabe wiederholt; ohne tests bewertet die Lehrkraft; besser im Labor aufzeichnen lassen), examTests: false (true = Schüler sehen in der Klassenarbeit, welche Prüfungen bestanden sind) } – ESP32-Labor: Arduino-C++ für das ESP32-Carrier-Board (AS-Elektronik, Bibliothek esp32CarrierBoard.h), läuft simuliert im Browser; links Programm, rechts Platine. Belegung: Taster S1–S4 an GPIO 5, 23, 19, 18 (nullaktiv, INPUT_PULLUP, PRESS = LOW); LED-Leiste bzw. 7-Segment a…g, dp an 9, 10, 14, 4, 33, 15, 13, 32 (nullaktiv: LOW = an); LCD 16×2 LiquidCrystal_I2C lcd(0x27, 16, 2) an SDA 21/SCL 22; LM75 (lm75_read() oder Wire an 0x48); Poti bzw. LDR an GPIO 34 (analogRead, 0…4095; LDR: heller = größer); Lautsprecher an 27 (ledcWriteTone, tone); LCD-Licht per PWM an GPIO 2 (Jumper pwm); LED an GPIO 12 (LED_BUILDIN) und an GPIO 2, beide leuchten bei HIGH; DAC 25/26. Geht: digitalRead/Write, analogRead, delay/millis/micros, attachInterrupt, Hardware-Timer (Core 2: timerBegin(0, 80, true), timerAlarmWrite …; Core 3: timerBegin(1000000), timerAlarm), ledc-PWM (Core 2 und 3), Serial (print/println/printf, parseInt, readString …), sprintf, String, Felder, Zeiger, enum, #define. Nicht: struct/class, DHT, WLAN. Keine Punkte – zum Ausprobieren und Üben; die Aufgabe steht als Text im Dokument davor.',
  regelkreis: '{ anlage: "tank"|"ofen"|"motor"|"licht"|"kuehlschrank"|"klima"|"keine", tEnd: 300, xu: "V", yu: "V", tu: "s", glieder: [{ id: "w", type: "soll", sig: "w", wert: 5, von: 0, bis: 10, x: 1.5, y: 4 }, { id: "sum", type: "summe", sig: "e", vz: ["+", "-", ""] (links, unten, oben), x: 4, y: 4 }, { id: "r", type: "RPI", sig: "y", KPR: 2, Ti: 12, ymin: 0, ymax: 24, x: 6.5, y: 4 }, { id: "s1", type: "PT1", sig: "x", K: 2, T: 10, name: "Ofen", x: 9.5, y: 4 }], leitungen: [{ from: "w", to: "sum", pin: 0 }, { from: "sum", to: "r", pin: 0 }, { from: "r", to: "s1", pin: 0 }, { from: "s1", to: "sum", pin: 1 (0 links, 1 unten, 2 oben) }] } – Regelungstechnik-Labor mit Schaltsymbolen. Quellen soll, sprung { hoehe, t0 }, rampe { steig, t0 }; Strecke P, PT1, PT2 { D }, PTn { n }, I { lo, hi }, Tt { T }, je K, T, x0 (Anfangswert); Regler RP, RI { TI }, RPI, RPD, RPID { KPR, Ti, Td }, R2P { xsd }, R3P { xein, xaus }, je ymin, ymax. x/y = Mitte in cm, Abstand 3. sig: w, e, y, z, x (danach richten sich Anlage und Auswertung). Je Glied locked, verdeckt (Schüler bestimmen die Kennwerte). Dazu fest: true (nur Werte änderbar), erstStart: true (Kurve erst nach Start, im Druck leer zum Skizzieren), ohneChr: true, ziele: { einf, os (%), taus, zeinf } (Höchstwerte). Nur { anlage } = fertiger Regelkreis.',
  logik: '{ w: 30, h: 14 (Raster 0,5 cm), parts: [{ id, type: "in"|"out"|"and"|"or"|"not"|"nand"|"nor"|"xor"|"xnor"|"sr"|"rs"|"ton"|"tof"|"tp"|"ctu"|"ctd"|"ctud", x, y, n: 2..4 (Eingänge, nur Gatter), label: "a", pt: 2 (s, nur ton/tof/tp), pv: 3 (ganze Zahl, nur Zähler), contact: "NC" (nur in: Öffner, unbetätigt = 1 – Stopp/Not-Halt aus Drahtbruchsicherheit; sonst Schließer), desc: "Taster Stopp" (nur in/out: Beschreibung für die Zuordnungstabelle) }], wires: [{ from: "<id>", to: "<id>", pin: 0, out: 0 (nur ctud: 1 = QD), neg: true (Negation als Kreis am Eingang statt NICHT-Glied) }], lockAll: false, goal: { parts, wires } } – lockAll: true = Schüler bedienen nur (keine Bauteil-Leiste); ohne lockAll bauen Schüler selbst, feste Teile mit locked: true; goal = Soll-Schaltung (vollständige Lösung) für „✓ Schaltung prüfen“, verglichen werden die Ausgänge mit gleicher ID; Öffner verlangt in der Schaltung die Umkehrung (z. B. Stopp über NICHT an R1); signals sind die Signalpegel am Eingang (Öffner in Ruhe 1); sr: pin 0 = S, 1 = R1 (rücksetzdominant); rs: pin 0 = R, 1 = S1 (setzdominant); ton/tof/tp: pin 0 = IN; Zähler zählen bei steigender Flanke: ctu pin 0 = CU, 1 = R, Q = CV ≥ PV; ctd pin 0 = CD, 1 = LD (lädt PV), Q = CV ≤ 0; ctud pin 0 = CU, 1 = CD, 2 = R, 3 = LD, Ausgänge QU (out 0) und QD (out 1). Zeitdiagramm: timing: true, steps: 16, dt: 1 (s je Raster), signals: { "<Eingang-ID>": "0011…" } (je Schritt 0/1), showSim, check, freeInputs, score: "cells"|"rows" (Punkte je Feld oder je ganz richtiger Zeile; Aufgabenpunkte an der Aufgabe); Zeilen darunter: Ausgänge und benannte Gatter/Flipflops/Zähler (ctud: „Z1.QU“, „Z1.QD“; Zählerstand CV nur in Simulation und Lösung). Anlage statt Zeitdiagramm: plant wie beim Labor sps (locked: true = Schüler bedienen nur), verbunden über label der Eingänge/Ausgänge (Taster in: "S1", Lampe/Band/Zylinder out: "Q1"); Sensoren der Anlage schalten ihren Eingang, die Schüler starten sie mit ▶',
};

const DEFAULT_TTL_MINUTES = 60;
const MIN_TTL_MINUTES = 5;
const MAX_TTL_MINUTES = 240;
/** Dauerhafter Zugang „dauerhaft eingeschaltet“: 10 Jahre – aus schaltet die Lehrkraft selbst. */
const FOREVER_MINUTES = 10 * 365 * 24 * 60;
const isForever = (m: unknown) => m === 'forever' || m === 0 || m === '0';
/** Entschiedene Läufe, die eine Sitzung höchstens aufbewahrt. */
const KEEP_DECIDED_RUNS = 30;
/** So lange nach dem Ablauf lässt sich eine Sitzung noch rückgängig machen. */
const SESSION_RETENTION_MS = 14 * 24 * 60 * 60 * 1000;
const DOC_KINDS = ['arbeitsblatt', 'klassenarbeit', 'text'];
const MAX_REQ_PER_MIN = 60;
const MAX_OPS_PER_SESSION = 200;

/** Wie die KI mit Bildern umgeht (Verweise statt Base64 – siehe ai-images.ts). */
const IMAGE_RULE = '`{"type": "image", "src": "lm-img:…", "width": "8cm", "float": "right"}` – vorhandene Bilder erscheinen beim Lesen als kurze Verweise `lm-img:…`; diese unverändert übernehmen, dann bleibt das Bild erhalten. Neue Bilder als `data:image/png;base64,…`.';

function sha256(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

@Injectable()
export class AiBridgeService {
  /** Anfragen je Sitzung in der laufenden Minute – nur im Speicher. */
  private readonly rate = new Map<string, { start: number; count: number }>();

  constructor(
    @InjectRepository(NotebookNode) private readonly nbNodeRepo: Repository<NotebookNode>,
    @InjectRepository(NotebookPlacement) private readonly nbPlaceRepo: Repository<NotebookPlacement>,
    @InjectRepository(LearningTopic) private readonly topicRepo: Repository<LearningTopic>,
    @InjectRepository(LearningModule) private readonly moduleRepo: Repository<LearningModule>,
    @InjectRepository(PlanNode) private readonly planNodeRepo: Repository<PlanNode>,
    @InjectRepository(PlanEntry) private readonly planEntryRepo: Repository<PlanEntry>,
    @InjectRepository(DocumentVersion) private readonly versionRepo: Repository<DocumentVersion>,
    private readonly notebooks: NotebooksService,
    private readonly plans: PlansService,
    private readonly topics: TopicsService,
    @InjectRepository(AiBridgeSessionRow) private readonly sessionRepo: Repository<AiBridgeSessionRow>,
    @Optional() @InjectRepository(ModuleDraft) private readonly draftRepo?: Repository<ModuleDraft>,
    @Optional() @InjectRepository(TopicLink) private readonly linkRepo?: Repository<TopicLink>,
  ) {}

  // ---- Speichern ----

  fromRow(r: AiBridgeSessionRow): AiBridgeSession {
    return {
      id: r.id, tokenHash: r.tokenHash, tokenPreview: r.tokenPreview, userId: r.userId,
      createdAt: new Date(r.createdAt).getTime(), expiresAt: new Date(r.expiresAt).getTime(),
      scope: r.scope, undoStack: r.undoStack || [], log: r.log || [], purpose: r.purpose === 'regenerate' || r.purpose === 'paste' ? r.purpose : null,
      persistent: !!r.persistent, runs: Array.isArray(r.runs) ? r.runs : [],
    };
  }

  private async store(s: AiBridgeSession) {
    await this.sessionRepo.save(this.sessionRepo.create({
      id: s.id, tokenHash: s.tokenHash, tokenPreview: s.tokenPreview, userId: s.userId, createdAt: new Date(s.createdAt),
      expiresAt: new Date(s.expiresAt), scope: s.scope, undoStack: s.undoStack, log: s.log, purpose: s.purpose,
      persistent: s.persistent, runs: s.runs,
    }));
  }

  /** Alte Sitzungen dieser Lehrkraft entfernen (abgelaufen und älter als die Aufbewahrung). */
  private async cleanup(userId: string) {
    const now = Date.now();
    const rows = await this.sessionRepo.find({ where: { userId } });
    for (const r of rows) {
      // Der dauerhafte Zugang bleibt – und mit ihm offene Läufe.
      if (r.persistent || (r.runs || []).some((x: any) => x?.status === 'open')) continue;
      if (now - new Date(r.expiresAt).getTime() > SESSION_RETENTION_MS) await this.sessionRepo.delete({ id: r.id });
    }
  }

  // ---- Sitzungen verwalten (Lehrkraft) ----

  async createSession(
    user: { userId: string },
    body: {
      ttlMinutes?: number;
      notebookNodeIds?: string[];
      planNodeIds?: string[];
      includeUnsorted?: boolean;
      permissions?: Partial<AiBridgePermissions>;
      baseUrl?: string;
      /** Blatt neu aufbereiten bzw. Quiz überarbeiten: nur diese Module, nur `writeDocs`. */
      regenerateModuleIds?: string[];
      /** Quiz-Formate gleich in die Anleitung (für KIs ohne HTTP-Zugriff). */
      withQuizFormats?: boolean;
      /** Dauerhafter Zugang: gibt es schon einen, bekommt er ein neues Token (Läufe bleiben). */
      persistent?: boolean;
      /**
       * Copy & Paste (KI-Assistent): Anleitung ohne Token und ohne HTTP-Teil – die KI antwortet mit JSON, die Lehrkraft
       * fügt es ein (executeBatchByTeacher). Die Sitzung dient nur der Reichweite und den offenen Änderungen.
       */
      paste?: boolean;
    },
  ) {
    await this.cleanup(user.userId);
    const paste = !!body?.paste && !body?.persistent;
    const ttl = paste ? MAX_TTL_MINUTES : body?.persistent && isForever(body?.ttlMinutes)
      ? FOREVER_MINUTES
      : Math.max(MIN_TTL_MINUTES, Math.min(MAX_TTL_MINUTES, Number(body?.ttlMinutes) || DEFAULT_TTL_MINUTES));
    const rawToken = `lma_${crypto.randomBytes(24).toString('hex')}`;
    const tokenHash = sha256(rawToken);
    const now = Date.now();

    const nbIds = Array.isArray(body?.notebookNodeIds) ? body.notebookNodeIds.map(String).filter(Boolean) : ['*'];
    const plIds = Array.isArray(body?.planNodeIds) ? body.planNodeIds.map(String).filter(Boolean) : ['*'];

    let scope: AiBridgeScope = {
      notebookNodeIds: nbIds,
      planNodeIds: plIds,
      includeUnsorted: body?.includeUnsorted !== false,
      permissions: {
        organize: body?.permissions?.organize !== false,
        writeDocs: body?.permissions?.writeDocs !== false,
      },
    };
    const regenerate = Array.isArray(body?.regenerateModuleIds) && body.regenerateModuleIds.length > 0;
    let quizRegen = false;
    if (regenerate) {
      const ids = [...new Set(body.regenerateModuleIds!.map(String))].slice(0, 30);
      const mods = await Promise.all(ids.map((id) => this.moduleRepo.findOne({ where: { id } })));
      const topicIds: string[] = [];
      // Entweder Dokumente (neu aufbereiten) oder Quizze (überarbeiten) – je mit eigener Anleitung.
      const quizzes = mods.length > 0 && mods.every((m) => m && isAiQuizType(m.type));
      quizRegen = quizzes;
      for (const m of mods) {
        if (!m || (quizzes ? !isAiQuizType(m.type) : m.type !== 'document')) {
          throw new BadRequestException(`Mit KI überarbeiten geht entweder mit Dokumenten oder mit Quizzen (${AI_QUIZ_TYPES.map(quizTypeName).join(', ')}).`);
        }
        const topic = await this.topicRepo.findOne({ where: { id: m.topicId, ownerId: user.userId } });
        if (!topic) throw new ForbiddenException('Nur eigene Dokumente lassen sich mit der KI neu aufbereiten.');
        if (!topicIds.includes(m.topicId)) topicIds.push(m.topicId);
      }
      scope = { notebookNodeIds: [], planNodeIds: [], includeUnsorted: false, topicIds, moduleIds: ids, permissions: { organize: false, writeDocs: true } };
    }

    const persistent = !!body?.persistent && !regenerate;
    const earlier = persistent ? (await this.sessionRepo.find({ where: { userId: user.userId, persistent: true } }))[0] : null;
    const session: AiBridgeSession = earlier
      ? { ...this.fromRow(earlier), tokenHash, tokenPreview: `${rawToken.slice(0, 10)}…${rawToken.slice(-4)}`, expiresAt: now + ttl * 60 * 1000, scope }
      : {
        id: crypto.randomUUID(),
        tokenHash,
        tokenPreview: `${rawToken.slice(0, 10)}…${rawToken.slice(-4)}`,
        userId: user.userId,
        createdAt: now,
        expiresAt: now + ttl * 60 * 1000,
        scope,
        undoStack: [],
        log: [],
        purpose: regenerate ? 'regenerate' : paste ? 'paste' : null,
        persistent,
        runs: [],
      };
    if (earlier) session.log.push({ at: new Date().toISOString(), op: 'token', summary: '🔑 Neues Token für den dauerhaften Zugang – das alte gilt nicht mehr.' });

    await this.store(session);
    const base = String(body?.baseUrl || '').replace(/\/+$/, '') || 'http://localhost:3000';
    // Copy & Paste: kein Token in der Anleitung (leer = ohne Zugang, nur JSON-Antwort).
    const shown = paste ? '' : rawToken;
    const prompt = quizRegen
      ? await this.buildQuizRevisePrompt(session, shown, base)
      : regenerate
        ? await this.buildRegeneratePrompt(session, shown, base)
        : this.buildTeacherPrompt(session, shown, base, await this.scopedTree(session), { quizFormats: !!body?.withQuizFormats });

    return {
      session: this.publicSession(session),
      ...(paste ? {} : { token: rawToken }),
      prompt,
    };
  }

  async listSessions(user: { userId: string }) {
    await this.cleanup(user.userId);
    return (await this.sessionRepo.find({ where: { userId: user.userId } }))
      .map((r) => this.fromRow(r))
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((s) => this.publicSession(s));
  }

  async revokeSession(user: { userId: string }, sessionId: string) {
    const s = await this.ownSession(user.userId, sessionId);
    s.expiresAt = Math.min(s.expiresAt, Date.now() - 1);
    await this.store(s);
    return { success: true, session: this.publicSession(s) };
  }

  /**
   * Was der dauerhafte Zugang darf (alle verbundenen KIs): freigegebene Books und Pläne, „Unsortiert“,
   * Rechte. Ohne neues Token – die Verbindungen bleiben.
   */
  async updatePersistentScope(user: { userId: string }, body: {
    notebookNodeIds?: string[]; planNodeIds?: string[]; includeUnsorted?: boolean; permissions?: Partial<AiBridgePermissions>;
  }) {
    const s = await this.getOrCreatePersistentSession(user.userId);
    const ids = (v: unknown) => (Array.isArray(v) ? v.map(String).filter(Boolean) : null);
    s.scope = {
      notebookNodeIds: ids(body?.notebookNodeIds) ?? s.scope.notebookNodeIds,
      planNodeIds: ids(body?.planNodeIds) ?? s.scope.planNodeIds,
      includeUnsorted: body?.includeUnsorted !== undefined ? !!body.includeUnsorted : s.scope.includeUnsorted,
      permissions: {
        organize: body?.permissions?.organize !== undefined ? !!body.permissions.organize : s.scope.permissions.organize,
        writeDocs: body?.permissions?.writeDocs !== undefined ? !!body.permissions.writeDocs : s.scope.permissions.writeDocs,
      },
    };
    s.log.push({ at: new Date().toISOString(), op: 'scope', summary: '⚙️ Freigabe des KI-Zugangs geändert.' });
    await this.store(s);
    return { success: true, session: this.publicSession(s) };
  }

  /** Dauerhaften Zugang einschalten: ab jetzt `minutes` lang (höchstens MAX_TTL_MINUTES). */
  async activateSession(user: { userId: string }, sessionId: string, minutes?: number) {
    const s = await this.ownSession(user.userId, sessionId);
    if (!s.persistent) throw new BadRequestException('Nur der dauerhafte KI-Zugang lässt sich wieder einschalten.');
    const forever = isForever(minutes);
    const span = forever ? FOREVER_MINUTES : Math.max(MIN_TTL_MINUTES, Math.min(MAX_TTL_MINUTES, Number(minutes) || DEFAULT_TTL_MINUTES));
    s.expiresAt = Date.now() + span * 60_000;
    s.log.push({ at: new Date().toISOString(), op: 'activate', summary: forever ? '▶ Dauerhaft eingeschaltet.' : `▶ Eingeschaltet für ${span} Minuten.` });
    await this.store(s);
    return { success: true, session: this.publicSession(s) };
  }

  /** Laufende Sitzung verlängern: ab jetzt `minutes` weiter (höchstens MAX_TTL_MINUTES). */
  async extendSession(user: { userId: string }, sessionId: string, minutes?: number) {
    const s = await this.ownSession(user.userId, sessionId);
    if (s.expiresAt <= Date.now()) throw new BadRequestException('Diese KI-Sitzung ist schon beendet – bitte eine neue erzeugen.');
    const add = Math.max(MIN_TTL_MINUTES, Math.min(MAX_TTL_MINUTES, Number(minutes) || 30));
    s.expiresAt = Math.min(Date.now() + MAX_TTL_MINUTES * 60_000, Math.max(s.expiresAt, Date.now()) + add * 60_000);
    await this.store(s);
    return { success: true, session: this.publicSession(s) };
  }

  async rollbackSession(user: { userId: string }, sessionId: string) {
    const s = await this.ownSession(user.userId, sessionId);
    if (!s.undoStack.length && !s.runs.some((r) => r.status === 'open')) return { success: true, reverted: 0, session: this.publicSession(s) };

    let reverted = 0;
    const errors: string[] = [];
    for (const run of s.runs.filter((r) => r.status === 'open')) {
      await this.dropDrafts(s.userId, run);
      run.status = 'rejected';
      run.decidedAt = new Date().toISOString();
    }
    while (s.undoStack.length > 0) {
      const action = s.undoStack.pop()!;
      try {
        await this.applyUndo(s.userId, action);
        reverted++;
      } catch (err: any) {
        errors.push(`${action.label}: ${err?.message || 'Fehler beim Zurücksetzen'}`);
      }
    }
    s.log.push({
      at: new Date().toISOString(),
      op: 'rollback',
      summary: `⏪ ${reverted} Änderung${reverted === 1 ? '' : 'en'} rückgängig gemacht.`,
    });
    await this.store(s);
    docChanged(s.userId);
    return { success: errors.length === 0, reverted, errors, session: this.publicSession(s) };
  }

  private async ownSession(userId: string, sessionId: string): Promise<AiBridgeSession> {
    const r = await this.sessionRepo.findOne({ where: { id: sessionId } });
    if (!r || r.userId !== userId) throw new NotFoundException('KI-Sitzung nicht gefunden.');
    return this.fromRow(r);
  }

  private publicSession(s: AiBridgeSession) {
    const now = Date.now();
    return {
      id: s.id,
      tokenPreview: s.tokenPreview,
      createdAt: new Date(s.createdAt).toISOString(),
      expiresAt: new Date(s.expiresAt).toISOString(),
      active: s.expiresAt > now,
      remainingSeconds: Math.max(0, Math.round((s.expiresAt - now) / 1000)),
      // Dauerhaft eingeschaltet (KI-Assistent: „dauerhaft“ statt 1–4 Std.)
      forever: s.persistent && s.expiresAt - now > MAX_TTL_MINUTES * 60_000 * 2,
      scope: s.scope,
      purpose: s.purpose,
      opsCount: s.undoStack.length,
      canRollback: s.undoStack.length > 0 || s.runs.some((r) => r.status === 'open'),
      log: s.log,
      persistent: s.persistent,
      openRuns: s.runs.filter((r) => r.status === 'open').map((r) => ({
        id: r.id, at: r.at, summaries: r.summaries, drafts: r.drafts, changes: r.actions.length + r.drafts.length,
      })),
    };
  }

  // ---- Token-Prüfung (KI-Zugriff) ----

  /** Sitzung zum Token, ohne Ablauf zu prüfen (MCP: verbinden geht auch, solange der Zugang aus ist). */
  async sessionOfToken(rawToken: string | undefined): Promise<AiBridgeSession | null> {
    const cleaned = String(rawToken || '').replace(/^Bearer\s+/i, '').trim();
    if (!cleaned.startsWith('lma_')) return null;
    const row = await this.sessionRepo.findOne({ where: { tokenHash: sha256(cleaned) } });
    return row ? this.fromRow(row) : null;
  }

  /** Dauerhaften Zugang für einen Benutzer holen oder neu anlegen */
  async getOrCreatePersistentSession(userId: string): Promise<AiBridgeSession> {
    const existing = await this.sessionRepo.findOne({ where: { userId, persistent: true } });
    if (existing) {
      return this.fromRow(existing);
    }
    const rawToken = "lma_" + crypto.randomBytes(24).toString("hex");
    const tokenHash = sha256(rawToken);
    const scope: AiBridgeScope = {
      notebookNodeIds: ["*"],
      planNodeIds: ["*"],
      includeUnsorted: true,
      permissions: { organize: true, writeDocs: true },
    };
    const session: AiBridgeSession = {
      id: crypto.randomUUID(),
      tokenHash,
      tokenPreview: rawToken.slice(0, 10) + "…" + rawToken.slice(-4),
      userId,
      createdAt: Date.now(),
      expiresAt: Date.now() + DEFAULT_TTL_MINUTES * 60 * 1000,
      scope,
      undoStack: [],
      log: [{ at: new Date().toISOString(), op: "create", summary: "Dauerhafter Zugang über OAuth erstellt." }],
      purpose: null,
      persistent: true,
      runs: [],
    };
    await this.store(session);
    return session;
  }

  async authenticateToken(rawToken: string | undefined, preResolvedSession?: AiBridgeSession | null): Promise<AiBridgeSession> {
    let session: AiBridgeSession;
    if (preResolvedSession) {
      session = preResolvedSession;
    } else {
      const cleaned = String(rawToken || "").replace(/^Bearer\s+/i, "").trim();
      if (!cleaned || !cleaned.startsWith("lma_")) {
        throw new UnauthorizedException("Ungültiges oder fehlendes KI-Token (erwartet: lma_…).");
      }
      const row = await this.sessionRepo.findOne({ where: { tokenHash: sha256(cleaned) } });
      if (!row) throw new UnauthorizedException("KI-Token nicht gefunden oder bereits gelöscht.");
      session = this.fromRow(row);
    }
    const now = Date.now();
    if (session.expiresAt <= now) {
      throw new UnauthorizedException(session.persistent
        ? "Der KI-Zugang ist gerade ausgeschaltet. Bitte in LearningModules unter 🤖 KI-Assistent einschalten und dann erneut versuchen."
        : "Das KI-Token ist abgelaufen oder wurde beendet. Bitte in LearningModules verlängern oder ein neues erzeugen.");
    }
    const r = this.rate.get(session.id);
    const window = r && now - r.start <= 60_000 ? r : { start: now, count: 0 };
    window.count++;
    this.rate.set(session.id, window);
    if (window.count > MAX_REQ_PER_MIN) {
      throw new ForbiddenException("Zu viele Anfragen pro Minute für dieses KI-Token.");
    }
    return session;
  }

  // ---- Geltungsbereich (Scope) auswerten ----

  private async resolveScopeSets(session: AiBridgeSession) {
    const user = { userId: session.userId };
    const [nbTree, planTree] = await Promise.all([
      this.notebooks.tree(user),
      this.plans.tree(user),
    ]);

    const nbAll = session.scope.notebookNodeIds.includes('*');
    const allowedNbNodes = new Set<string>();
    if (nbAll) {
      for (const n of nbTree.nodes) allowedNbNodes.add(n.id);
    } else {
      for (const rootId of session.scope.notebookNodeIds) {
        if (nbTree.nodes.some((n: any) => n.id === rootId)) {
          for (const id of subtreeIds(nbTree.nodes as any, rootId)) allowedNbNodes.add(id);
        }
      }
    }

    const allowedTopics = new Set<string>();
    for (const p of nbTree.placements) {
      if (p.topicId.startsWith('offer:')) continue;
      if (p.nodeId === null) {
        if (nbAll || session.scope.includeUnsorted) allowedTopics.add(p.topicId);
      } else if (allowedNbNodes.has(p.nodeId)) {
        allowedTopics.add(p.topicId);
      }
    }
    // Einzeln freigegebene Lernthemen (nur eigene; geprüft beim Erzeugen und beim Lesen über ownerId).
    for (const id of session.scope.topicIds || []) allowedTopics.add(id);
    // 🔗 Links im freigegebenen Bereich: Sie verhalten sich wie das Original – die KI darf es lesen und
    // (mit den Rechten der Sitzung) bearbeiten, auch wenn sein Stammplatz außerhalb liegt.
    const allowedLinks = new Set<string>();
    for (const l of (nbTree as any).links || []) {
      const here = l.nodeId === null ? nbAll || !!session.scope.includeUnsorted : allowedNbNodes.has(l.nodeId);
      if (!here) continue;
      allowedLinks.add(l.id);
      allowedTopics.add(l.topicId);
    }

    const planAll = session.scope.planNodeIds.includes('*');
    const allowedPlanNodes = new Set<string>();
    if (planAll) {
      for (const n of planTree.nodes) allowedPlanNodes.add(n.id);
    } else {
      for (const rootId of session.scope.planNodeIds) {
        if (planTree.nodes.some((n: any) => n.id === rootId)) {
          for (const id of planSubtree(planTree.nodes as any, rootId)) allowedPlanNodes.add(id);
        }
      }
    }

    return { nbTree, planTree, nbAll, planAll, allowedNbNodes, allowedTopics, allowedPlanNodes, allowedLinks };
  }

  /** Dokument-Art je Modul – nur das Feld aus dem JSON, nicht der ganze Inhalt. */
  private async docKinds(ids: string[]): Promise<Map<string, string>> {
    if (!ids.length) return new Map();
    const rows = await this.moduleRepo.createQueryBuilder('m')
      .select('m.id', 'id')
      .addSelect("json_extract(m.content, '$.kind')", 'kind')
      .where('m.id IN (:...ids)', { ids })
      .getRawMany();
    return new Map(rows.map((r: any) => [r.id, r.kind || 'arbeitsblatt']));
  }

  async scopedTree(session: AiBridgeSession) {
    const { nbTree, planTree, allowedNbNodes, allowedTopics, allowedPlanNodes, allowedLinks } = await this.resolveScopeSets(session);

    const nbNodes = nbTree.nodes
      .filter((n: any) => allowedNbNodes.has(n.id))
      .map((n: any) => ({ id: n.id, kind: n.kind, title: n.title, parentId: n.parentId && allowedNbNodes.has(n.parentId) ? n.parentId : null, orderIndex: n.orderIndex }));

    const topicsById = new Map<string, any>();
    for (const t of nbTree.topics || []) topicsById.set(t.id, t);

    // Einzeln freigegebene Lernthemen ohne Platz im Notizbuch stehen wie „Unsortiert“ da.
    const placed = new Set(nbTree.placements.map((p: any) => p.topicId));
    const loose = (session.scope.topicIds || []).filter((id) => !placed.has(id)).map((topicId) => ({ topicId, nodeId: null, orderIndex: 0 }));
    // Stammplatz außerhalb, aber per 🔗 Link im Bereich: das Lernthema steht unter `topics` mit original: false
    // (ohne Ort), seine Links unter `links`.
    const links = ((nbTree as any).links || []).filter((l: any) => allowedLinks.has(l.id));
    const inScope = new Set(nbTree.placements.filter((p: any) => p.nodeId === null ? true : allowedNbNodes.has(p.nodeId)).map((p: any) => p.topicId));
    const viaLink = [...new Set(links.map((l: any) => l.topicId as string))].filter((id) => !inScope.has(id) && !loose.some((x) => x.topicId === id));
    const kinds = await this.docKinds([...topicsById.values()].flatMap((t: any) => (t.modules || []).filter((m: any) => m.type === 'document').map((m: any) => m.id)));
    const placements = [...nbTree.placements, ...loose]
      .filter((p: any) => allowedTopics.has(p.topicId))
      .map((p: any) => {
        const t = topicsById.get(p.topicId);
        const elsewhere = viaLink.includes(p.topicId);
        return {
          topicId: p.topicId,
          nodeId: !elsewhere && p.nodeId && allowedNbNodes.has(p.nodeId) ? p.nodeId : null,
          orderIndex: p.orderIndex,
          ...(elsewhere ? { outsideScope: true } : {}),
          title: t?.title || 'Lernthema',
          description: t?.description || '',
          modules: (t?.modules || []).map((m: any) => ({
            id: m.id, type: m.type, title: m.title, orderIndex: m.orderIndex,
            // Dokument-Art ohne den Inhalt zu laden (nummeriert werden nur Arbeitsblätter).
            ...(m.type === 'document' ? { docKind: kinds.get(m.id) || 'arbeitsblatt' } : {}),
          })),
        };
      });

    const planNodes = planTree.nodes
      .filter((n: any) => allowedPlanNodes.has(n.id))
      .map((n: any) => ({
        id: n.id,
        kind: n.kind,
        title: n.title,
        parentId: n.parentId && allowedPlanNodes.has(n.parentId) ? n.parentId : null,
        orderIndex: n.orderIndex,
        refId: n.refId || null,
      }));

    const planEntries = planTree.entries
      .filter((e: any) => allowedPlanNodes.has(e.nodeId))
      .map((e: any) => ({
        id: e.id,
        nodeId: e.nodeId,
        topicId: e.topicId,
        topicTitle: topicsById.get(e.topicId)?.title || planTree.topics?.find((t: any) => t.id === e.topicId)?.title || e.topicId,
        orderIndex: e.orderIndex,
      }));

    return {
      permissions: session.scope.permissions,
      expiresAt: new Date(session.expiresAt).toISOString(),
      notebook: {
        allowRootCreation: session.scope.notebookNodeIds.includes('*'),
        nodes: nbNodes,
        topics: placements,
        // 🔗 Links: dasselbe Lernthema an einer weiteren Stelle (bearbeitet wird immer das Original).
        links: links.map((l: any) => ({ id: l.id, topicId: l.topicId, nodeId: l.nodeId, orderIndex: l.orderIndex, title: topicsById.get(l.topicId)?.title || 'Lernthema' })),
      },
      plans: {
        allowRootCreation: session.scope.planNodeIds.includes('*'),
        nodes: planNodes,
        entries: planEntries,
      },
    };
  }

  async getScopedTopic(session: AiBridgeSession, topicId: string) {
    const { allowedTopics } = await this.resolveScopeSets(session);
    if (!allowedTopics.has(topicId)) {
      throw new ForbiddenException('Dieses Lernthema liegt außerhalb des für das KI-Token freigegebenen Bereichs.');
    }
    const topic = await this.topicRepo.findOne({ where: { id: topicId, ownerId: session.userId } });
    if (!topic) throw new NotFoundException('Lernthema nicht gefunden.');
    const modules = await this.moduleRepo.find({ where: { topicId: topic.id }, order: { orderIndex: 'ASC' } });
    const drafts = await this.aiDrafts(session.userId, modules.map((m) => m.id));
    return {
      id: topic.id,
      title: topic.title,
      description: topic.description || '',
      // Eingebettete Bilder als `lm-img:`-Verweise (ai-images.ts) – unverändert zurückschreiben, dann bleiben sie.
      // `pending`: eigener, noch nicht angenommener Stand (Entwurf) – Schüler sehen noch den alten.
      modules: modules.map((m) => {
        const d = drafts.get(m.id);
        const { value, images } = maskImages(this.parsed(d ? d.content : m.content));
        return { id: m.id, type: m.type, title: d?.title ?? m.title, description: m.description || '', orderIndex: m.orderIndex, content: value, images, ...(d ? { pending: true } : {}) };
      }),
    };
  }

  private parsed(content: any) {
    if (typeof content !== 'string') return content;
    try { return JSON.parse(content); } catch { return content; }
  }

  /** Ein Dokument zum Neuaufbereiten: DocSpec mit Bild-Verweisen, Art, Titel. */
  async getScopedDocument(session: AiBridgeSession, moduleId: string) {
    const mod = await this.moduleRepo.findOne({ where: { id: moduleId } });
    if (!mod || mod.type !== 'document') throw new NotFoundException('Dokument nicht gefunden.');
    const { allowedTopics } = await this.resolveScopeSets(session);
    if (!allowedTopics.has(mod.topicId)) throw new ForbiddenException('Dieses Dokument liegt außerhalb des für das KI-Token freigegebenen Bereichs.');
    const draft = (await this.aiDrafts(session.userId, [mod.id])).get(mod.id);
    const content = this.parsed(draft ? draft.content : mod.content) || {};
    const { value, images } = maskImages(content.spec ?? content);
    return { id: mod.id, topicId: mod.topicId, title: draft?.title ?? mod.title, kind: content.kind || 'arbeitsblatt', spec: value, images, ...(draft ? { pending: true } : {}) };
  }

  /**
   * `lm-img:`-Verweise einer DocSpec wieder durch die Bilder ersetzen – aus den
   * Dokumenten des Lernthemas (dort lagen sie, als die KI sie gelesen hat).
   */
  private async restoreImages(spec: any, topicId: string, index: number, label: string) {
    if (!JSON.stringify(spec ?? null).includes('lm-img:')) return spec;
    const mods = await this.moduleRepo.find({ where: { topicId } });
    // Auch aus offenen KI-Entwürfen: Die KI hat zuletzt deren Stand gelesen.
    const drafts = this.draftRepo ? await this.draftRepo.find({ where: { topicId } }) : [];
    const known = collectImages([...mods.map((m) => this.parsed(m.content)), ...drafts.filter((d) => d.data?.aiRun).map((d) => this.parsed(d.data.content))]);
    const { value, unknown } = unmaskImages(spec, known);
    if (unknown.length) {
      throw new BadRequestException(`operations[${index}] (${label}): Unbekannte Bild-Verweise ${unknown.join(', ')} – nur Verweise aus diesem Lernthema übernehmen oder neue Bilder als data:image/png;base64,… einfügen.`);
    }
    return value;
  }

  // ---- Batch-Operationen (Sortieren, Projektieren in Pläne, Dokumente anlegen/ändern) ----

  async executeBatchByTeacher(user: { userId: string }, sessionId: string, body: { dryRun?: boolean; operations?: AiBridgeOp[] }) {
    const session = await this.ownSession(user.userId, sessionId);
    // Von der Lehrkraft selbst eingefügt: ihre Handlung – die Rechte der KI gelten nicht, die Reichweite schon.
    return this.executeBatch(session, body, { byTeacher: true });
  }

  /**
   * Auch wenn mittendrin etwas scheitert: Was schon geändert ist, bleibt rückgängig machbar. Jeder
   * Lauf mit Änderungen kommt in „offene KI-Änderungen“ – annehmen oder ablehnen (acceptRun/rejectRun).
   */
  async executeBatch(session: AiBridgeSession, body: { dryRun?: boolean; operations?: AiBridgeOp[] }, opts: { byTeacher?: boolean } = {}) {
    const before = session.undoStack.length;
    const logBefore = session.log.length;
    const run: AiBridgeRun = { id: crypto.randomUUID(), at: new Date().toISOString(), summaries: [], actions: [], drafts: [], touched: [], status: 'open' };
    try {
      return await this.runBatch(session, body, !!opts.byTeacher, run);
    } finally {
      const actions = session.undoStack.slice(before);
      if (!body?.dryRun && (actions.length || run.drafts.length)) {
        run.actions = actions;
        run.summaries = session.log.slice(logBefore).map((l) => l.summary);
        run.touched = await this.touchedOf(session.userId, actions, run.drafts);
        session.runs.push(run);
        this.trimRuns(session);
      }
      if (session.undoStack.length !== before || run.drafts.length) {
        await this.store(session);
        docChanged(session.userId);
      }
    }
  }

  // ---- Offene KI-Änderungen: annehmen oder ablehnen ----

  /** Entschiedene Läufe nicht endlos aufheben. */
  private trimRuns(s: AiBridgeSession) {
    const decided = s.runs.filter((r) => r.status !== 'open');
    if (decided.length <= KEEP_DECIDED_RUNS) return;
    const drop = new Set(decided.slice(0, decided.length - KEEP_DECIDED_RUNS));
    s.runs = s.runs.filter((r) => !drop.has(r));
  }

  /** Rückgängig-Liste neu: was vor den Läufen kam (ältere Sitzungen), dann die offenen Läufe. */
  private rebuildStack(s: AiBridgeSession, legacy: number) {
    s.undoStack = [...s.undoStack.slice(0, Math.max(0, legacy)), ...s.runs.filter((r) => r.status === 'open').flatMap((r) => r.actions)];
  }

  private legacyCount(s: AiBridgeSession) {
    return s.undoStack.length - s.runs.filter((r) => r.status === 'open').reduce((n, r) => n + r.actions.length, 0);
  }

  /** Stand der Module, die ein Lauf angelegt oder geändert hat (und seiner Entwürfe). */
  private async touchedOf(userId: string, actions: UndoAction[], drafts: AiBridgeRun['drafts']): Promise<AiBridgeRun['touched']> {
    const moduleIds = new Set<string>();
    const topicIds: string[] = [];
    for (const a of actions) {
      if (a.kind === 'delete_module' || a.kind === 'restore_module') moduleIds.add(a.moduleId);
      if (a.kind === 'delete_topic') topicIds.push(a.id);
    }
    const mods = [
      ...(moduleIds.size ? await this.moduleRepo.find({ where: { id: In([...moduleIds]) } }) : []),
      ...(topicIds.length ? await this.moduleRepo.find({ where: { topicId: In(topicIds) } }) : []),
    ];
    const out = new Map<string, AiBridgeRun['touched'][number]>();
    for (const m of mods) out.set(m.id, { id: m.id, title: m.title, updatedAt: new Date(m.updatedAt as any).getTime() || 0 });
    for (const d of drafts) {
      const row = await this.draftRepo?.findOne({ where: { userId, draftKey: d.moduleId } });
      if (row) out.set(`draft:${d.moduleId}`, { id: `draft:${d.moduleId}`, title: d.title, updatedAt: new Date(row.updatedAt as any).getTime() || 0 });
    }
    return [...out.values()];
  }

  /** Was die Lehrkraft seit dem Lauf selbst geändert hat (Titel). */
  private async changedSince(userId: string, run: AiBridgeRun): Promise<string[]> {
    const changed: string[] = [];
    for (const t of run.touched) {
      if (t.id.startsWith('draft:')) {
        const row = await this.draftRepo?.findOne({ where: { userId, draftKey: t.id.slice(6) } });
        if (row && (new Date(row.updatedAt as any).getTime() || 0) > t.updatedAt) changed.push(t.title);
        continue;
      }
      const m = await this.moduleRepo.findOne({ where: { id: t.id }, select: ['id', 'title', 'updatedAt'] });
      if (m && (new Date(m.updatedAt as any).getTime() || 0) > t.updatedAt) changed.push(m.title || t.title);
    }
    return [...new Set(changed)];
  }

  private async openRun(userId: string, sessionId: string, runId: string) {
    const s = await this.ownSession(userId, sessionId);
    const run = s.runs.find((r) => r.id === runId);
    if (!run) throw new NotFoundException('Diese KI-Änderung gibt es nicht (mehr).');
    if (run.status !== 'open') throw new BadRequestException(run.status === 'accepted' ? 'Schon angenommen.' : 'Schon abgelehnt.');
    return { s, run };
  }

  /** Annehmen: Entwürfe werden wirksam, die Änderungen lassen sich hier nicht mehr zurücknehmen. */
  async acceptRun(user: { userId: string }, sessionId: string, runId: string) {
    const { s, run } = await this.openRun(user.userId, sessionId, runId);
    const legacy = this.legacyCount(s);
    const notes: string[] = [];
    for (const d of run.drafts) {
      const row = await this.draftRepo?.findOne({ where: { userId: user.userId, draftKey: d.moduleId } });
      if (!row || row.data?.aiRun !== run.id) { notes.push(`„${d.title}“: Entwurf schon übernommen oder verworfen`); continue; }
      const mod = await this.moduleRepo.findOne({ where: { id: d.moduleId } });
      if (!mod) { notes.push(`„${d.title}“: gelöscht`); await this.draftRepo!.delete({ id: row.id }); continue; }
      if (mod.type === 'document') await this.saveDocumentVersionSnapshot(mod.id, mod.title, this.parsed(mod.content));
      await this.topics.addModule(mod.topicId, user, { id: mod.id, type: mod.type, title: row.data.title ?? mod.title, content: row.data.content } as any);
      await this.draftRepo!.delete({ id: row.id });
    }
    run.status = 'accepted';
    run.decidedAt = new Date().toISOString();
    this.rebuildStack(s, legacy);
    s.log.push({ at: run.decidedAt, op: 'accept', summary: `✅ Angenommen: ${run.summaries.length} Änderung${run.summaries.length === 1 ? '' : 'en'}.` });
    this.trimRuns(s);
    await this.store(s);
    docChanged(s.userId);
    return { success: true, notes, session: this.publicSession(s) };
  }

  /**
   * Ablehnen: die Änderungen des Laufs rückwärts zurücknehmen, seine Entwürfe verwerfen. Neuere offene
   * Läufe zuerst (sie können darauf aufbauen). Hat die Lehrkraft seitdem etwas davon selbst geändert,
   * nur mit `force` – sonst ginge ihre Arbeit verloren.
   */
  async rejectRun(user: { userId: string }, sessionId: string, runId: string, force = false) {
    const { s, run } = await this.openRun(user.userId, sessionId, runId);
    const later = s.runs.slice(s.runs.indexOf(run) + 1).filter((r) => r.status === 'open');
    if (later.length) throw new BadRequestException('Erst die neueren offenen KI-Änderungen annehmen oder ablehnen – sie können auf dieser aufbauen.');
    const changed = await this.changedSince(user.userId, run);
    if (changed.length && !force) {
      throw new ConflictException(`Seitdem selbst geändert: ${changed.map((t) => `„${t}“`).join(', ')}. Beim Ablehnen gehen diese Änderungen verloren.`);
    }
    const legacy = this.legacyCount(s);
    const errors: string[] = [];
    for (const action of [...run.actions].reverse()) {
      try {
        await this.applyUndo(s.userId, action);
      } catch (err: any) {
        errors.push(`${action.label}: ${err?.message || 'Fehler beim Zurücksetzen'}`);
      }
    }
    await this.dropDrafts(s.userId, run);
    run.status = 'rejected';
    run.decidedAt = new Date().toISOString();
    this.rebuildStack(s, legacy);
    s.log.push({ at: run.decidedAt, op: 'reject', summary: `⏪ Abgelehnt: ${run.summaries.length} Änderung${run.summaries.length === 1 ? '' : 'en'} zurückgenommen.` });
    this.trimRuns(s);
    await this.store(s);
    docChanged(s.userId);
    return { success: errors.length === 0, errors, session: this.publicSession(s) };
  }

  /** Entwürfe eines Laufs verwerfen – nur, solange sie noch von ihm stammen. */
  private async dropDrafts(userId: string, run: AiBridgeRun) {
    if (!this.draftRepo) return;
    for (const d of run.drafts) {
      const row = await this.draftRepo.findOne({ where: { userId, draftKey: d.moduleId } });
      if (row && row.data?.aiRun === run.id) await this.draftRepo.delete({ id: row.id });
    }
  }

  /**
   * Sehen Schüler dieses Modul gerade? Lernthema freigegeben (●) oder einer Klasse zugewiesen und das
   * Modul aktiv. Dann schreibt der dauerhafte Zugang nur einen Entwurf.
   */
  private async isLive(mod: LearningModule): Promise<boolean> {
    if (mod.moduleSelected === false) return false;
    const topic = await this.topicRepo.findOne({ where: { id: mod.topicId } });
    if (!topic) return false;
    if (topic.selected) return true;
    if (!this.linkRepo) return false;
    const links = await this.linkRepo.find({ where: { ownerId: topic.ownerId } });
    return links.some((l) => !!l.classId && (l.selection || []).some((e) => e?.topicId === topic.id));
  }

  /** KI-Änderung an einem Modul, das Schüler sehen: als 📝 Entwurf der Lehrkraft. */
  private async writeDraft(userId: string, mod: LearningModule, title: string, content: any, run: AiBridgeRun) {
    if (!this.draftRepo) throw new BadRequestException('Entwürfe sind hier nicht verfügbar.');
    const own = await this.draftRepo.findOne({ where: { userId, draftKey: mod.id } });
    // Ein Entwurf ohne Unterschied zum gespeicherten Stand (z. B. ein alter Rest aus dem Editor) ist keine
    // Arbeit der Lehrkraft – er wird ersetzt statt zu blockieren.
    if (own && !own.data?.aiRun && !this.sameAsSaved(own.data, mod)) {
      const when = own.updatedAt ? new Date(own.updatedAt as any).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'medium', timeStyle: 'short' }) : '';
      throw new ConflictException(
        `„${mod.title}“ hat einen offenen Entwurf der Lehrkraft${when ? ` vom ${when}` : ''}${this.draftDiff(own.data, mod)} – `
        + 'erst speichern oder verwerfen (im Modul-Editor öffnen; beim Hinweis auf den Entwurf verwirft „Abbrechen“ ihn), dann erneut versuchen.',
      );
    }
    const data = { title, type: mod.type, description: mod.description || '', content, tagIds: mod.tagIds || [], aiRun: run.id };
    if (own) {
      own.title = title;
      own.data = data;
      own.topicId = mod.topicId;
      await this.draftRepo.save(own);
    } else {
      await this.draftRepo.save(this.draftRepo.create({ id: crypto.randomUUID(), userId, draftKey: mod.id, topicId: mod.topicId, moduleId: mod.id, title, data }));
    }
    if (!run.drafts.some((d) => d.moduleId === mod.id)) run.drafts.push({ moduleId: mod.id, topicId: mod.topicId, title });
  }

  /**
   * Hat ein Entwurf denselben Titel und Inhalt wie das gespeicherte Modul? Reihenfolge der Schlüssel und
   * Baustein-IDs zählen nicht – die vergibt der Editor beim Öffnen neu.
   */
  private sameAsSaved(data: any, mod: LearningModule): boolean {
    if (!data || typeof data !== 'object') return false;
    if ((data.title ?? mod.title) !== mod.title) return false;
    const canon = (v: any): any => {
      if (Array.isArray(v)) return v.map(canon);
      if (!v || typeof v !== 'object') return v ?? null;
      const out: Record<string, any> = {};
      for (const k of Object.keys(v).sort()) if (k !== 'id' && v[k] !== undefined) out[k] = canon(v[k]);
      return out;
    };
    return JSON.stringify(canon(this.parsed(data.content))) === JSON.stringify(canon(this.parsed(mod.content)));
  }

  /** Kurz, was ein Entwurf gegenüber dem gespeicherten Stand ändert – für die Fehlermeldung. */
  private draftDiff(data: any, mod: LearningModule): string {
    const blocks = (c: any) => {
      const v = this.parsed(c);
      return Array.isArray(v?.spec?.content) ? v.spec.content : null;
    };
    const a = blocks(data?.content);
    const b = blocks(mod.content);
    const parts: string[] = [];
    if (data?.title && data.title !== mod.title) parts.push(`Titel „${String(data.title).slice(0, 60)}“`);
    if (a && b) {
      const key = (x: any) => JSON.stringify(x, (k, v) => (k === 'id' ? undefined : v));
      const changed = a.filter((x: any, i: number) => key(x) !== key(b[i]));
      const label = (x: any) => String(x?.title || x?.text || x?.type || '').split('\n')[0].trim().slice(0, 40);
      if (changed.length) parts.push(`${changed.length} Baustein${changed.length === 1 ? '' : 'e'} anders, z. B. „${label(changed[0])}“`);
      if (a.length !== b.length) parts.push(`${a.length} statt ${b.length} Bausteine`);
    }
    return parts.length ? ` (${parts.join(', ')})` : '';
  }

  /** Offene KI-Entwürfe (der dauerhafte Zugang liest seinen eigenen Stand): Modul-ID → Entwurf. */
  private async aiDrafts(userId: string, moduleIds: string[]): Promise<Map<string, any>> {
    if (!this.draftRepo || !moduleIds.length) return new Map();
    const rows = await this.draftRepo.find({ where: { userId, draftKey: In(moduleIds) } });
    return new Map(rows.filter((r) => r.data?.aiRun).map((r) => [r.draftKey, r.data]));
  }

  private async runBatch(session: AiBridgeSession, body: { dryRun?: boolean; operations?: AiBridgeOp[] }, byTeacher: boolean, run: AiBridgeRun) {
    const ops = Array.isArray(body?.operations) ? body.operations : [];
    if (!ops.length) throw new BadRequestException('operations: Mindestens eine Operation erforderlich.');
    if (session.undoStack.length + ops.length > MAX_OPS_PER_SESSION) {
      throw new BadRequestException(`Maximal ${MAX_OPS_PER_SESSION} Operationen pro KI-Sitzung erlaubt.`);
    }

    const dryRun = !!body?.dryRun;
    const scopeSets = await this.resolveScopeSets(session);
    const user = { userId: session.userId };
    const refs = new Map<string, string>(); // Symbolische Referenzen wie "$neu_1" -> echte UUID
    const resolveRef = (id: string | null | undefined): string | null => {
      if (!id) return null;
      const s = String(id).trim();
      if (s.startsWith('$')) {
        const mapped = refs.get(s);
        if (!mapped) throw new BadRequestException(`Unbekannte symbolische Referenz „${s}“ – sie muss in einer vorherigen Operation als "ref": "${s}" definiert werden.`);
        return mapped;
      }
      return s;
    };

    // Quiz-Blöcke im Dokument dürfen auf ein Quiz desselben Aufrufs zeigen: { "type": "quiz", "module": "$q1" }.
    const resolveQuizRefs = (spec: any): any => {
      const walk = (v: any): any => {
        if (Array.isArray(v)) return v.map(walk);
        if (!v || typeof v !== 'object') return v;
        const out: any = {};
        for (const [k, x] of Object.entries(v)) out[k] = walk(x);
        if (out.type === 'quiz' && typeof out.module === 'string' && out.module.startsWith('$')) out.module = resolveRef(out.module);
        return out;
      };
      return walk(spec);
    };

    const results: Array<{ index: number; op: string; ok: boolean; id?: string; topicId?: string; summary: string }> = [];

    for (let i = 0; i < ops.length; i++) {
      const item = ops[i];
      if (!item || typeof item !== 'object' || !item.op) {
        throw new BadRequestException(`operations[${i}]: Feld "op" fehlt.`);
      }
      // Neu aufbereiten: nur die freigegebenen Dokumente bzw. Quizze überschreiben – nichts anlegen, nichts umräumen.
      if (session.purpose === 'regenerate' && (!['update_document', 'update_quiz'].includes(item.op) || !(session.scope.moduleIds || []).includes(String((item as any).moduleId)))) {
        throw new ForbiddenException(`operations[${i}] (${item.op}): In dieser Sitzung geht nur update_document bzw. update_quiz für die freigegebenen Module.`);
      }

      switch (item.op) {
        case 'create_notebook_node': {
          this.requirePerm(session, byTeacher, 'organize', i, item.op);
          const parentId = resolveRef(item.parentId);
          if (parentId) {
            if (!scopeSets.allowedNbNodes.has(parentId)) throw new ForbiddenException(`operations[${i}]: Zielknoten „${parentId}“ ist nicht im freigegebenen Lernnotizbuch-Bereich.`);
          } else if (!scopeSets.nbAll) {
            throw new ForbiddenException(`operations[${i}]: Neue Books auf oberster Ebene sind in dieser Sitzung nicht freigegeben.`);
          }
          if (dryRun) {
            const fakeId = `dry_nb_${i}`;
            if (item.ref) refs.set(item.ref, fakeId);
            // Wie beim echten Lauf: Folgeschritte dürfen in den neuen Ordner (sonst scheitert der Probelauf daran).
            scopeSets.allowedNbNodes.add(fakeId);
            results.push({ index: i, op: item.op, ok: true, id: fakeId, summary: `[Vorschau] Notizbuch-${item.kind} „${item.title}“ anlegen` });
            break;
          }
          const created = await this.notebooks.createNode(user, { kind: item.kind, title: item.title, parentId });
          scopeSets.allowedNbNodes.add(created.id);
          if (item.ref) refs.set(item.ref, created.id);
          const summary = `Notizbuch-Ordner „${item.title}“ (${item.kind}) angelegt`;
          session.undoStack.push({ kind: 'delete_nb_node', id: created.id, label: summary });
          session.log.push({ at: new Date().toISOString(), op: item.op, summary });
          results.push({ index: i, op: item.op, ok: true, id: created.id, summary });
          break;
        }

        case 'rename_notebook_node': {
          this.requirePerm(session, byTeacher, 'organize', i, item.op);
          const id = resolveRef(item.id)!;
          if (!scopeSets.allowedNbNodes.has(id)) throw new ForbiddenException(`operations[${i}]: Knoten „${id}“ ist nicht freigegeben.`);
          const node = await this.nbNodeRepo.findOne({ where: { id, ownerId: session.userId } });
          if (!node) throw new NotFoundException(`operations[${i}]: Knoten „${id}“ nicht gefunden.`);
          const summary = `Notizbuch-Ordner „${node.title}“ → „${item.title}“ umbenannt`;
          if (!dryRun) {
            const oldTitle = node.title;
            await this.notebooks.updateNode(id, user, { title: item.title });
            session.undoStack.push({ kind: 'rename_nb_node', id, oldTitle, label: summary });
            session.log.push({ at: new Date().toISOString(), op: item.op, summary });
          }
          results.push({ index: i, op: item.op, ok: true, id, summary: dryRun ? `[Vorschau] ${summary}` : summary });
          break;
        }

        case 'set_doc_settings': {
          // Kurs, Kopfzeile und 🔢 Nummerierung eines Ordners (numbering.ts) – die übrigen Einstellungen bleiben.
          this.requirePerm(session, byTeacher, 'organize', i, item.op);
          const id = resolveRef(item.id)!;
          if (!scopeSets.allowedNbNodes.has(id)) throw new ForbiddenException(`operations[${i}]: Knoten „${id}“ ist nicht freigegeben.`);
          const node = await this.nbNodeRepo.findOne({ where: { id, ownerId: session.userId } });
          if (!node) throw new NotFoundException(`operations[${i}]: Knoten „${id}“ nicht gefunden.`);
          if (item.numbering !== undefined && !['tree', 'flat', 'off', 'inherit'].includes(String(item.numbering))) {
            throw new BadRequestException(`operations[${i}]: numbering: tree (gegliedert), flat (durchgezählt), off oder inherit (wie darüber).`);
          }
          const body: Record<string, unknown> = {};
          for (const k of ['kurs', 'titelmuster', 'numbering'] as const) if (item[k] !== undefined) body[k] = item[k];
          if (!Object.keys(body).length) throw new BadRequestException(`operations[${i}]: kurs, titelmuster oder numbering angeben.`);
          const what = [body.kurs !== undefined && `Kurs „${body.kurs}“`, body.numbering && `Nummerierung ${body.numbering}`, body.titelmuster !== undefined && 'Kopfzeile'].filter(Boolean).join(', ');
          const summary = `Notizbuch-Ordner „${node.title}“: ${what}`;
          if (!dryRun) {
            const old = node.docSettings ? structuredClone(node.docSettings) : null;
            await this.notebooks.updateDocSettings(id, user, body);
            session.undoStack.push({ kind: 'restore_doc_settings', id, old, label: summary });
            session.log.push({ at: new Date().toISOString(), op: item.op, summary });
          }
          results.push({ index: i, op: item.op, ok: true, id, summary: dryRun ? `[Vorschau] ${summary}` : summary });
          break;
        }

        case 'move_topic': {
          this.requirePerm(session, byTeacher, 'organize', i, item.op);
          const topicId = resolveRef(item.topicId)!;
          const targetNodeId = resolveRef(item.targetNodeId);
          if (!scopeSets.allowedTopics.has(topicId)) {
            throw new ForbiddenException(`operations[${i}]: Lernthema „${topicId}“ ist nicht im freigegebenen Bereich.`);
          }
          if (targetNodeId && !scopeSets.allowedNbNodes.has(targetNodeId)) {
            throw new ForbiddenException(`operations[${i}]: Zielordner „${targetNodeId}“ ist nicht im freigegebenen Bereich.`);
          }
          const existingPlace = await this.nbPlaceRepo.findOne({ where: { ownerId: session.userId, topicId } });
          const oldNodeId = existingPlace?.nodeId ?? null;
          const oldOrderIndex = existingPlace?.orderIndex ?? 0;
          const existed = !!existingPlace;
          const topic = await this.topicRepo.findOne({ where: { id: topicId } });
          const summary = `Lernthema „${topic?.title || topicId}“ verschoben`;
          if (!dryRun) {
            await this.notebooks.move(user, { type: 'topic', id: topicId, parentId: targetNodeId, index: item.index ?? null });
            session.undoStack.push({
              kind: 'move_topic',
              topicId,
              oldNodeId,
              oldOrderIndex,
              existed,
              label: summary,
            });
            session.log.push({ at: new Date().toISOString(), op: item.op, summary });
          }
          results.push({ index: i, op: item.op, ok: true, id: topicId, summary: dryRun ? `[Vorschau] ${summary}` : summary });
          break;
        }

        case 'create_link': {
          // 🔗 Link: das Lernthema zusätzlich an einer weiteren Stelle zeigen (notebooks.createLink prüft „nur eigene“).
          this.requirePerm(session, byTeacher, 'organize', i, item.op);
          const topicId = resolveRef(item.topicId)!;
          const targetNodeId = resolveRef(item.targetNodeId);
          if (!scopeSets.allowedTopics.has(topicId)) {
            throw new ForbiddenException(`operations[${i}]: Lernthema „${topicId}“ ist nicht im freigegebenen Bereich.`);
          }
          if (targetNodeId ? !scopeSets.allowedNbNodes.has(targetNodeId) : !(scopeSets.nbAll || session.scope.includeUnsorted)) {
            throw new ForbiddenException(`operations[${i}]: Zielordner „${targetNodeId ?? 'Unsortiert'}“ ist nicht im freigegebenen Bereich.`);
          }
          const topic = await this.topicRepo.findOne({ where: { id: topicId } });
          const summary = `🔗 Link auf „${topic?.title || topicId}“ angelegt`;
          if (dryRun) {
            if (topic && topic.ownerId !== session.userId) throw new ForbiddenException(`operations[${i}]: Links gehen nur auf eigene Lernthemen.`);
            const fakeId = `dry_link_${i}`;
            if (item.ref) refs.set(item.ref, fakeId);
            results.push({ index: i, op: item.op, ok: true, id: fakeId, summary: `[Vorschau] ${summary}` });
            break;
          }
          const res = await this.notebooks.createLink(user, topicId, targetNodeId, item.index ?? null);
          if (item.ref) refs.set(item.ref, res.linkId);
          scopeSets.allowedLinks.add(res.linkId);
          session.undoStack.push({ kind: 'delete_nb_link', id: res.linkId, label: summary });
          session.log.push({ at: new Date().toISOString(), op: item.op, summary });
          results.push({ index: i, op: item.op, ok: true, id: res.linkId, topicId, summary });
          break;
        }

        case 'delete_link': {
          // Nur der Link verschwindet, das Original bleibt.
          this.requirePerm(session, byTeacher, 'organize', i, item.op);
          const linkId = resolveRef(item.linkId)!;
          const link = ((scopeSets.nbTree as any).links || []).find((l: any) => l.id === linkId);
          if (!link || !scopeSets.allowedLinks.has(linkId)) throw new ForbiddenException(`operations[${i}]: Link „${linkId}“ nicht gefunden oder nicht freigegeben.`);
          const topic = await this.topicRepo.findOne({ where: { id: link.topicId } });
          const summary = `🔗 Link auf „${topic?.title || link.topicId}“ entfernt`;
          if (!dryRun) {
            await this.notebooks.removeLink(user, linkId);
            session.undoStack.push({ kind: 'restore_nb_link', topicId: link.topicId, nodeId: link.nodeId ?? null, orderIndex: link.orderIndex, label: summary });
            session.log.push({ at: new Date().toISOString(), op: item.op, summary });
          }
          results.push({ index: i, op: item.op, ok: true, id: linkId, summary: dryRun ? `[Vorschau] ${summary}` : summary });
          break;
        }

        case 'rename_topic': {
          // Wie „Umbenennen“ im Notizbuch: Hat das Lernthema genau ein Dokument, das bisher gleich hieß,
          // zieht dessen Titel mit (topics.update, sole-document.ts).
          this.requirePerm(session, byTeacher, 'organize', i, item.op);
          const topicId = resolveRef(item.topicId)!;
          if (!topicId || !scopeSets.allowedTopics.has(topicId)) {
            throw new ForbiddenException(`operations[${i}]: Lernthema „${topicId}“ ist nicht im freigegebenen Bereich.`);
          }
          const topic = await this.topicRepo.findOne({ where: { id: topicId } });
          if (!topic) throw new NotFoundException(`operations[${i}]: Lernthema „${topicId}“ nicht gefunden.`);
          const title = String(item.title || '').trim().slice(0, 120);
          if (!title) throw new BadRequestException(`operations[${i}] (rename_topic): title fehlt.`);
          const description = item.description === undefined ? undefined : String(item.description).trim().slice(0, 2000);
          const sole = soleDocument(await this.moduleRepo.find({ where: { topicId } }));
          const followsDoc = !!sole && (sole.title || '') === topic.title && title !== topic.title;
          const summary = `Lernthema „${topic.title}“ → „${title}“ umbenannt${followsDoc ? ' (Dokument heißt mit)' : ''}`;
          if (!dryRun) {
            // Alte Werte vor dem Umbenennen festhalten.
            const undo = {
              kind: 'rename_topic' as const,
              topicId,
              oldTitle: topic.title,
              oldDescription: topic.description || '',
              doc: sole ? { id: sole.id, title: sole.title || '' } : null,
              label: summary,
            };
            await this.topics.update(topicId, user, { title, ...(description !== undefined ? { description } : {}) } as any);
            session.undoStack.push(undo);
            session.log.push({ at: new Date().toISOString(), op: item.op, summary });
          }
          results.push({ index: i, op: item.op, ok: true, id: topicId, summary: dryRun ? `[Vorschau] ${summary}` : summary });
          break;
        }

        case 'move_modules': {
          // Dokumente und Quizze in ein anderes Lernthema – wie „↔️ Verschieben“ in der Oberfläche.
          this.requirePerm(session, byTeacher, 'organize', i, item.op);
          const toTopicId = resolveRef(item.topicId);
          if (!toTopicId || !scopeSets.allowedTopics.has(toTopicId)) {
            throw new ForbiddenException(`operations[${i}]: Ziel-Lernthema „${toTopicId}“ ist nicht im freigegebenen Bereich.`);
          }
          const ids = Array.isArray(item.moduleIds) ? [...new Set(item.moduleIds.map((x) => String(resolveRef(x))))] : [];
          if (!ids.length) throw new BadRequestException(`operations[${i}]: moduleIds fehlt.`);
          const mods: LearningModule[] = [];
          for (const id of ids) {
            const mod = await this.moduleRepo.findOne({ where: { id } });
            if (!mod) throw new NotFoundException(`operations[${i}]: Modul „${id}“ nicht gefunden.`);
            if (!scopeSets.allowedTopics.has(mod.topicId)) throw new ForbiddenException(`operations[${i}]: Modul „${mod.title}“ liegt außerhalb des freigegebenen Bereichs.`);
            mods.push(mod);
          }
          const target = toTopicId.startsWith('dry_') ? null : await this.topicRepo.findOne({ where: { id: toTopicId } });
          const names = mods.map((m) => `„${m.title}“`).join(', ');
          const summary = `${mods.length === 1 ? 'Modul' : `${mods.length} Module`} ${names} nach „${target?.title || toTopicId}“ verschoben`;
          if (!dryRun) {
            const sources = [...new Set(mods.map((m) => m.topicId))].filter((t) => t !== toTopicId);
            for (const from of sources) {
              const moved = mods.filter((m) => m.topicId === from).map((m) => m.id);
              const oldOrder = (await this.moduleRepo.find({ where: { topicId: from } }))
                .map((m) => ({ id: m.id, orderIndex: m.orderIndex, parentId: (m.parentId as any) ?? null }));
              await this.topics.transferModules(from, toTopicId, moved, 'move', user);
              session.undoStack.push({ kind: 'move_modules', fromTopicId: from, toTopicId, moduleIds: moved, oldOrder, label: summary });
            }
            session.log.push({ at: new Date().toISOString(), op: item.op, summary });
          }
          results.push({ index: i, op: item.op, ok: true, id: toTopicId, summary: dryRun ? `[Vorschau] ${summary}` : summary });
          break;
        }

        case 'create_plan_node': {
          this.requirePerm(session, byTeacher, 'organize', i, item.op);
          const parentId = resolveRef(item.parentId);
          if (parentId) {
            if (!scopeSets.allowedPlanNodes.has(parentId)) throw new ForbiddenException(`operations[${i}]: Planknoten „${parentId}“ ist nicht im freigegebenen Planungsbereich.`);
          } else if (!scopeSets.planAll) {
            throw new ForbiddenException(`operations[${i}]: Anlegen auf oberster Planungsebene ist in dieser Sitzung nicht freigegeben.`);
          }
          if (dryRun) {
            const fakeId = `dry_pl_${i}`;
            if (item.ref) refs.set(item.ref, fakeId);
            scopeSets.allowedPlanNodes.add(fakeId);
            results.push({ index: i, op: item.op, ok: true, id: fakeId, summary: `[Vorschau] Planungsknoten „${item.title}“ (${item.kind}) anlegen` });
            break;
          }
          const created = await this.plans.createNode(user, { kind: item.kind, title: item.title, parentId });
          scopeSets.allowedPlanNodes.add(created.id);
          if (item.ref) refs.set(item.ref, created.id);
          const summary = `Planungsknoten „${item.title}“ (${item.kind}) angelegt`;
          session.undoStack.push({ kind: 'delete_plan_node', id: created.id, label: summary });
          session.log.push({ at: new Date().toISOString(), op: item.op, summary });
          results.push({ index: i, op: item.op, ok: true, id: created.id, summary });
          break;
        }

        case 'rename_plan_node': {
          this.requirePerm(session, byTeacher, 'organize', i, item.op);
          const id = resolveRef(item.id)!;
          if (!scopeSets.allowedPlanNodes.has(id)) throw new ForbiddenException(`operations[${i}]: Planknoten „${id}“ ist nicht freigegeben.`);
          const node = await this.planNodeRepo.findOne({ where: { id, ownerId: session.userId } });
          if (!node) throw new NotFoundException(`operations[${i}]: Planknoten „${id}“ nicht gefunden.`);
          const summary = `Planungsknoten „${node.title}“ → „${item.title}“ umbenannt`;
          if (!dryRun) {
            const oldTitle = node.title;
            await this.plans.renameNode(user, id, item.title);
            session.undoStack.push({ kind: 'rename_plan_node', id, oldTitle, label: summary });
            session.log.push({ at: new Date().toISOString(), op: item.op, summary });
          }
          results.push({ index: i, op: item.op, ok: true, id, summary: dryRun ? `[Vorschau] ${summary}` : summary });
          break;
        }

        case 'link_to_plan': {
          this.requirePerm(session, byTeacher, 'organize', i, item.op);
          const parentId = resolveRef(item.parentId)!;
          if (!parentId || !scopeSets.allowedPlanNodes.has(parentId)) {
            throw new ForbiddenException(`operations[${i}]: Planungsziel „${parentId}“ ist nicht freigegeben.`);
          }
          const resolvedItems = (item.items || []).map((it) => {
            const id = resolveRef(it.id)!;
            if (it.type === 'topic' && !scopeSets.allowedTopics.has(id)) {
              throw new ForbiddenException(`operations[${i}]: Lernthema „${id}“ ist nicht freigegeben.`);
            }
            if (it.type === 'nbnode' && !scopeSets.allowedNbNodes.has(id)) {
              throw new ForbiddenException(`operations[${i}]: Notizbuch-Knoten „${id}“ ist nicht freigegeben.`);
            }
            if (it.type === 'plan' && !scopeSets.allowedPlanNodes.has(id)) {
              throw new ForbiddenException(`operations[${i}]: Plan „${id}“ ist nicht freigegeben.`);
            }
            return { type: it.type, id };
          });
          if (!resolvedItems.length) throw new BadRequestException(`operations[${i}]: items ist leer.`);
          const summary = `${resolvedItems.length} Verweis${resolvedItems.length === 1 ? '' : 'e'} in Plan eingetragen`;
          if (!dryRun) {
            const beforeEntries = await this.planEntryRepo.find({ where: { ownerId: session.userId } });
            const beforeNodes = await this.planNodeRepo.find({ where: { ownerId: session.userId } });
            const beforeEntryIds = new Set(beforeEntries.map((e) => e.id));
            const beforeNodeIds = new Set(beforeNodes.map((n) => n.id));
            await this.plans.add(user, { parentId, items: resolvedItems });
            const afterEntries = await this.planEntryRepo.find({ where: { ownerId: session.userId } });
            const afterNodes = await this.planNodeRepo.find({ where: { ownerId: session.userId } });
            const newEntryIds = afterEntries.filter((e) => !beforeEntryIds.has(e.id)).map((e) => e.id);
            const newNodeIds = afterNodes.filter((n) => !beforeNodeIds.has(n.id)).map((n) => n.id);
            for (const nid of newNodeIds) scopeSets.allowedPlanNodes.add(nid);
            if (newEntryIds.length) session.undoStack.push({ kind: 'delete_plan_entries', ids: newEntryIds, label: summary });
            for (const nid of newNodeIds) session.undoStack.push({ kind: 'delete_plan_node', id: nid, label: summary });
            session.log.push({ at: new Date().toISOString(), op: item.op, summary });
          }
          results.push({ index: i, op: item.op, ok: true, summary: dryRun ? `[Vorschau] ${summary}` : summary });
          break;
        }

        case 'remove_plan_entry': {
          this.requirePerm(session, byTeacher, 'organize', i, item.op);
          const entry = await this.planEntryRepo.findOne({ where: { id: String(item.entryId || ''), ownerId: session.userId } });
          if (!entry || !scopeSets.allowedPlanNodes.has(entry.nodeId)) {
            throw new ForbiddenException(`operations[${i}]: Plan-Verweis „${item.entryId}“ nicht gefunden oder nicht freigegeben.`);
          }
          const summary = `Plan-Verweis entfernt`;
          if (!dryRun) {
            const snapshot = { id: entry.id, ownerId: entry.ownerId, nodeId: entry.nodeId, topicId: entry.topicId, orderIndex: entry.orderIndex };
            await this.plans.deleteEntry(user, entry.id);
            session.undoStack.push({ kind: 'restore_plan_entry', entry: snapshot, label: summary });
            session.log.push({ at: new Date().toISOString(), op: item.op, summary });
          }
          results.push({ index: i, op: item.op, ok: true, id: entry.id, summary: dryRun ? `[Vorschau] ${summary}` : summary });
          break;
        }

        case 'create_topic': {
          this.requirePerm(session, byTeacher, 'writeDocs', i, item.op);
          const targetNodeId = resolveRef(item.targetNodeId);
          if (targetNodeId && !scopeSets.allowedNbNodes.has(targetNodeId)) {
            throw new ForbiddenException(`operations[${i}]: Zielknoten „${targetNodeId}“ ist nicht freigegeben.`);
          }
          if (!targetNodeId && !scopeSets.nbAll && !scopeSets.allowedNbNodes.size && !session.scope.includeUnsorted) {
            throw new ForbiddenException(`operations[${i}]: Bitte einen freigegebenen targetNodeId angeben.`);
          }
          const title = String(item.title || '').trim().slice(0, 120);
          if (!title) throw new BadRequestException(`operations[${i}]: title fehlt.`);
          if (dryRun) {
            const fakeId = `dry_topic_${i}`;
            if (item.ref) refs.set(item.ref, fakeId);
            scopeSets.allowedTopics.add(fakeId);
            results.push({ index: i, op: item.op, ok: true, id: fakeId, summary: `[Vorschau] Lernthema „${title}“ anlegen` });
            break;
          }
          const created = (await this.topics.create(user, { title, description: String(item.description || '').trim() })) as unknown as LearningTopic;
          scopeSets.allowedTopics.add(created.id);
          if (targetNodeId) {
            await this.notebooks.move(user, { type: 'topic', id: created.id, parentId: targetNodeId, index: null });
          }
          if (item.ref) refs.set(item.ref, created.id);
          const summary = `Lernthema „${title}“ angelegt`;
          session.undoStack.push({ kind: 'delete_topic', id: created.id, label: summary });
          session.log.push({ at: new Date().toISOString(), op: item.op, summary });
          results.push({ index: i, op: item.op, ok: true, id: created.id, summary });
          break;
        }

        case 'create_document': {
          this.requirePerm(session, byTeacher, 'writeDocs', i, item.op);
          const topicId = resolveRef(item.topicId)!;
          if (!topicId || !scopeSets.allowedTopics.has(topicId)) {
            throw new ForbiddenException(`operations[${i}]: Lernthema „${topicId}“ ist nicht im freigegebenen Bereich.`);
          }
          const title = String(item.title || '').trim().slice(0, 200);
          if (!title) throw new BadRequestException(`operations[${i}]: title fehlt.`);
          // Neues Lernthema im Probelauf: dort gibt es noch keine Bilder.
          if (!topicId.startsWith('dry_')) item.spec = await this.restoreImages(item.spec, topicId, i, `create_document „${title}“`);
          item.spec = resolveQuizRefs(item.spec);
          const errors = docSpec().validateDocSpec(item.spec);
          if (errors.length) {
            throw new BadRequestException(`operations[${i}] (create_document „${title}“): Ungültige DocSpec – ${errors.join(' · ')}`);
          }
          const summary = `Dokument „${title}“ angelegt`;
          if (dryRun) {
            const fakeId = `dry_doc_${i}`;
            if (item.ref) refs.set(item.ref, fakeId);
            results.push({ index: i, op: item.op, ok: true, id: fakeId, summary: `[Vorschau] ${summary}` });
            break;
          }
          const kind = ['arbeitsblatt', 'klassenarbeit', 'text'].includes(String(item.kind)) ? item.kind : 'arbeitsblatt';
          const saved = await this.topics.addModule(topicId, user, {
            type: 'document',
            title,
            moduleSelected: true,
            content: withBlockIds({ kind, spec: item.spec }),
          } as any);
          if (item.ref) refs.set(item.ref, saved.id);
          // Ein Dokument je Lernthema: Hatte das Ziel schon eines, liegt das neue in einem eigenen Lernthema dahinter.
          const ownTopic = saved.topicId !== topicId ? saved.topicId : null;
          const said = ownTopic ? `${summary} – eigenes Lernthema direkt hinter dem Ziel (ein Dokument je Lernthema)` : summary;
          if (ownTopic) {
            scopeSets.allowedTopics.add(ownTopic);
            session.undoStack.push({ kind: 'delete_topic', id: ownTopic, label: said });
          }
          session.undoStack.push({ kind: 'delete_module', topicId: saved.topicId, moduleId: saved.id, label: said });
          session.log.push({ at: new Date().toISOString(), op: item.op, summary: said });
          results.push({ index: i, op: item.op, ok: true, id: saved.id, ...(ownTopic ? { topicId: ownTopic } : {}), summary: said });
          break;
        }

        case 'create_attachment': {
          // Anhang (Dateien schon in der eigenen Nextcloud, z. B. Lösungs-.zip) – wie ein Dokument ein eigenes Lernthema.
          this.requirePerm(session, byTeacher, 'writeDocs', i, item.op);
          const topicId = resolveRef(item.topicId)!;
          if (!topicId || !scopeSets.allowedTopics.has(topicId)) {
            throw new ForbiddenException(`operations[${i}]: Lernthema „${topicId}“ ist nicht im freigegebenen Bereich.`);
          }
          const title = String(item.title || '').trim().slice(0, 200);
          if (!title) throw new BadRequestException(`operations[${i}]: title fehlt.`);
          const files = attachmentFiles(item.files);
          if (!files) {
            throw new BadRequestException(`operations[${i}] (create_attachment „${title}“): files braucht 1–20 Einträge { url, name } mit Links …/api/nextcloud/… der eigenen Nextcloud.`);
          }
          const teacherOnly = !!item.teacherOnly;
          const summary = `Anhang „${title}“ angelegt${teacherOnly ? ' (🔒 nur Lehrkraft)' : ''}`;
          if (dryRun) {
            const fakeId = `dry_att_${i}`;
            if (item.ref) refs.set(item.ref, fakeId);
            results.push({ index: i, op: item.op, ok: true, id: fakeId, summary: `[Vorschau] ${summary}` });
            break;
          }
          const saved = await this.topics.addModule(topicId, user, {
            type: 'attachment',
            title,
            moduleSelected: true,
            teacherOnly,
            content: { files },
          } as any);
          if (item.ref) refs.set(item.ref, saved.id);
          const ownTopic = saved.topicId !== topicId ? saved.topicId : null;
          const said = ownTopic ? `${summary} – eigenes Lernthema direkt hinter dem Ziel` : summary;
          if (ownTopic) {
            scopeSets.allowedTopics.add(ownTopic);
            session.undoStack.push({ kind: 'delete_topic', id: ownTopic, label: said });
          }
          session.undoStack.push({ kind: 'delete_module', topicId: saved.topicId, moduleId: saved.id, label: said });
          session.log.push({ at: new Date().toISOString(), op: item.op, summary: said });
          results.push({ index: i, op: item.op, ok: true, id: saved.id, ...(ownTopic ? { topicId: ownTopic } : {}), summary: said });
          break;
        }

        case 'update_document': {
          this.requirePerm(session, byTeacher, 'writeDocs', i, item.op);
          const moduleId = resolveRef(item.moduleId)!;
          const mod = moduleId ? await this.moduleRepo.findOne({ where: { id: moduleId } }) : null;
          if (!mod || mod.type !== 'document') throw new NotFoundException(`operations[${i}]: Dokument-Modul „${moduleId}“ nicht gefunden.`);
          if (!scopeSets.allowedTopics.has(mod.topicId)) {
            throw new ForbiddenException(`operations[${i}]: Dokument „${mod.title}“ liegt außerhalb des freigegebenen Bereichs.`);
          }
          if (item.kind !== undefined && !DOC_KINDS.includes(item.kind)) {
            throw new BadRequestException(`operations[${i}] (update_document „${mod.title}“): kind: ${DOC_KINDS.join(' | ')}.`);
          }
          // Ohne spec bleibt der Inhalt, wie er ist (z. B. nur die Dokument-Art umstellen).
          if (item.spec === undefined && item.kind === undefined && !item.title) {
            throw new BadRequestException(`operations[${i}] (update_document „${mod.title}“): spec, kind oder title fehlt.`);
          }
          if (item.spec !== undefined) {
            item.spec = resolveQuizRefs(await this.restoreImages(item.spec, mod.topicId, i, `update_document „${mod.title}“`));
            const errors = docSpec().validateDocSpec(item.spec);
            if (errors.length) {
              throw new BadRequestException(`operations[${i}] (update_document „${mod.title}“): Ungültige DocSpec – ${errors.join(' · ')}`);
            }
          }
          const nextTitle = item.title ? String(item.title).trim().slice(0, 200) : mod.title;
          const summary = item.spec === undefined && item.kind && !item.title
            ? `Dokument „${nextTitle}“: Art ${item.kind}`
            : `Dokument „${nextTitle}“ aktualisiert`;
          let drafted = false;
          if (!dryRun) {
            const oldTitle = mod.title;
            const oldContent = typeof mod.content === 'string' ? JSON.parse(mod.content) : structuredClone(mod.content);
            const nextContent = withBlockIds({
              ...(oldContent || { kind: 'arbeitsblatt' }),
              ...(item.spec !== undefined ? { spec: item.spec } : {}),
              ...(item.kind ? { kind: item.kind } : {}),
            });
            // Dauerhafter Zugang: Was Schüler gerade sehen, ändert sich erst beim Annehmen.
            if (session.persistent && await this.isLive(mod)) {
              await this.writeDraft(session.userId, mod, nextTitle, nextContent, run);
              drafted = true;
            }
          }
          if (!dryRun && drafted) {
            session.log.push({ at: new Date().toISOString(), op: item.op, summary: `${summary} (📝 Entwurf – Schüler sehen bis zum Annehmen den bisherigen Stand)` });
          } else if (!dryRun) {
            const oldTitle = mod.title;
            const oldContent = typeof mod.content === 'string' ? JSON.parse(mod.content) : structuredClone(mod.content);
            await this.saveDocumentVersionSnapshot(mod.id, oldTitle, oldContent);
            const nextContent = withBlockIds({
              ...(oldContent || { kind: 'arbeitsblatt' }),
              ...(item.spec !== undefined ? { spec: item.spec } : {}),
              ...(item.kind ? { kind: item.kind } : {}),
            });
            await this.topics.addModule(mod.topicId, user, {
              id: mod.id,
              type: 'document',
              title: nextTitle,
              content: nextContent,
            } as any);
            session.undoStack.push({
              kind: 'restore_module',
              topicId: mod.topicId,
              moduleId: mod.id,
              oldTitle,
              oldContent,
              label: summary,
            });
            session.log.push({ at: new Date().toISOString(), op: item.op, summary });
          }
          results.push({ index: i, op: item.op, ok: true, id: mod.id, summary: dryRun ? `[Vorschau] ${summary}` : summary });
          break;
        }

        case 'create_quiz': {
          this.requirePerm(session, byTeacher, 'writeDocs', i, item.op);
          const topicId = resolveRef(item.topicId)!;
          if (!topicId || !scopeSets.allowedTopics.has(topicId)) {
            throw new ForbiddenException(`operations[${i}]: Lernthema „${topicId}“ ist nicht im freigegebenen Bereich.`);
          }
          const title = String(item.title || '').trim().slice(0, 200);
          if (!title) throw new BadRequestException(`operations[${i}]: title fehlt.`);
          if (!topicId.startsWith('dry_')) item.content = await this.restoreImages(item.content, topicId, i, `create_quiz „${title}“`);
          const problems = quizProblems(item.type, item.content);
          if (problems.length) {
            throw new BadRequestException(`operations[${i}] (create_quiz „${title}“): ${problems.join(' · ')} – Format: GET /api/ai-bridge/reference/quiz?types=${item.type || ''}`);
          }
          const summary = `Quiz „${title}“ (${quizTypeName(item.type)}) angelegt`;
          if (dryRun) {
            const fakeId = `dry_quiz_${i}`;
            if (item.ref) refs.set(item.ref, fakeId);
            results.push({ index: i, op: item.op, ok: true, id: fakeId, summary: `[Vorschau] ${summary}` });
            break;
          }
          const saved = await this.topics.addModule(topicId, user, { type: item.type, title, moduleSelected: true, content: item.content } as any);
          if (item.ref) refs.set(item.ref, saved.id);
          session.undoStack.push({ kind: 'delete_module', topicId, moduleId: saved.id, label: summary });
          session.log.push({ at: new Date().toISOString(), op: item.op, summary });
          results.push({ index: i, op: item.op, ok: true, id: saved.id, summary });
          break;
        }

        case 'update_quiz': {
          this.requirePerm(session, byTeacher, 'writeDocs', i, item.op);
          const moduleId = resolveRef(item.moduleId)!;
          const mod = moduleId ? await this.moduleRepo.findOne({ where: { id: moduleId } }) : null;
          if (!mod || !isAiQuizType(mod.type)) {
            throw new NotFoundException(`operations[${i}]: Quiz „${moduleId}“ nicht gefunden (bearbeitbar: ${AI_QUIZ_TYPES.join(', ')}).`);
          }
          if (!scopeSets.allowedTopics.has(mod.topicId)) {
            throw new ForbiddenException(`operations[${i}]: Quiz „${mod.title}“ liegt außerhalb des freigegebenen Bereichs.`);
          }
          item.content = await this.restoreImages(item.content, mod.topicId, i, `update_quiz „${mod.title}“`);
          const problems = quizProblems(mod.type, item.content);
          if (problems.length) {
            throw new BadRequestException(`operations[${i}] (update_quiz „${mod.title}“): ${problems.join(' · ')} – Format: GET /api/ai-bridge/reference/quiz?types=${mod.type}`);
          }
          const nextTitle = item.title ? String(item.title).trim().slice(0, 200) : mod.title;
          const summary = `Quiz „${nextTitle}“ überarbeitet`;
          if (!dryRun && session.persistent && await this.isLive(mod)) {
            await this.writeDraft(session.userId, mod, nextTitle, item.content, run);
            session.log.push({ at: new Date().toISOString(), op: item.op, summary: `${summary} (📝 Entwurf – Schüler sehen bis zum Annehmen den bisherigen Stand)` });
          } else if (!dryRun) {
            const oldTitle = mod.title;
            const oldContent = typeof mod.content === 'string' ? JSON.parse(mod.content) : structuredClone(mod.content);
            await this.topics.addModule(mod.topicId, user, { id: mod.id, type: mod.type, title: nextTitle, content: item.content } as any);
            session.undoStack.push({ kind: 'restore_module', topicId: mod.topicId, moduleId: mod.id, oldTitle, oldContent, label: summary });
            session.log.push({ at: new Date().toISOString(), op: item.op, summary });
          }
          results.push({ index: i, op: item.op, ok: true, id: mod.id, summary: dryRun ? `[Vorschau] ${summary}` : summary });
          break;
        }

        default:
          throw new BadRequestException(`operations[${i}]: Unbekannte Operation „${(item as any).op}“.`);
      }
    }

    return {
      ok: true,
      dryRun,
      count: results.length,
      results,
      session: this.publicSession(session),
    };
  }

  private requirePerm(session: AiBridgeSession, byTeacher: boolean, perm: keyof AiBridgePermissions, index: number, op: string) {
    if (!byTeacher && !session.scope.permissions[perm]) {
      throw new ForbiddenException(`operations[${index}] (${op}): Das Recht „${perm}“ ist für dieses KI-Token nicht freigeschaltet.`);
    }
  }

  private async saveDocumentVersionSnapshot(moduleId: string, title: string, content: any) {
    try {
      const payload = JSON.stringify({ title, content, embedded: null });
      const id = sha256(payload);
      const exists = await this.versionRepo.findOne({ where: { id } });
      if (!exists) {
        await this.versionRepo.save(this.versionRepo.create({ id, moduleId, title, content, embedded: null }));
      }
    } catch {
      // Snapshot in DocumentVersion ist optionaler Zusatz zum In-Memory-UndoStack
    }
  }

  private async applyUndo(userId: string, action: UndoAction) {
    const user = { userId };
    switch (action.kind) {
      case 'delete_nb_node':
        await this.notebooks.deleteNode(action.id, user);
        break;
      case 'rename_nb_node':
        await this.notebooks.updateNode(action.id, user, { title: action.oldTitle });
        break;
      case 'restore_doc_settings':
        await this.nbNodeRepo.update({ id: action.id, ownerId: userId }, { docSettings: action.old });
        break;
      case 'move_topic':
        if (action.existed) {
          await this.notebooks.move(user, { type: 'topic', id: action.topicId, parentId: action.oldNodeId, index: action.oldOrderIndex });
        } else {
          await this.nbPlaceRepo.delete({ ownerId: userId, topicId: action.topicId });
        }
        break;
      case 'delete_nb_link':
        await this.notebooks.removeLink(user, action.id).catch(() => { /* schon weg */ });
        break;
      case 'restore_nb_link':
        await this.notebooks.createLink(user, action.topicId, action.nodeId, action.orderIndex).catch(() => { /* Original weg oder Link schon da */ });
        break;
      case 'move_modules':
        await this.topics.transferModules(action.toTopicId, action.fromTopicId, action.moduleIds, 'move', user, { allowSeveralDocs: true });
        // Alte Reihenfolge im Quellthema wiederherstellen (das Zurückschieben hängt sonst hinten an).
        for (const o of action.oldOrder) {
          await this.moduleRepo.update({ id: o.id, topicId: action.fromTopicId }, { orderIndex: o.orderIndex, parentId: o.parentId as any });
        }
        break;
      case 'delete_plan_node':
        await this.plans.deleteNode(user, action.id);
        break;
      case 'rename_plan_node':
        await this.plans.renameNode(user, action.id, action.oldTitle);
        break;
      case 'delete_plan_entries':
        for (const id of action.ids) await this.planEntryRepo.delete({ id, ownerId: userId });
        break;
      case 'restore_plan_entry':
        await this.planEntryRepo.save(this.planEntryRepo.create(action.entry));
        break;
      case 'delete_topic':
        await this.topics.remove(action.id, user);
        break;
      case 'rename_topic':
        await this.topics.update(action.topicId, user, { title: action.oldTitle, description: action.oldDescription } as any);
        if (action.doc) await this.moduleRepo.update({ id: action.doc.id, topicId: action.topicId }, { title: action.doc.title });
        break;
      case 'delete_module':
        await this.moduleRepo.delete({ id: action.moduleId, topicId: action.topicId });
        break;
      case 'restore_module':
        await this.moduleRepo.update({ id: action.moduleId, topicId: action.topicId }, { title: action.oldTitle, content: action.oldContent });
        break;
    }
  }

  // ---- KI-verständliche Anleitung (Selbstbeschreibung + Prompt) ----

  async getInstructionsForAi(session: AiBridgeSession, baseUrl: string) {
    const tree = await this.scopedTree(session);
    return {
      description: 'LearningModules AI-Bridge – Zeitbeschränkte Schnittstelle zur Sortierung, Unterrichtsplanung und Dokument-Aufbereitung.',
      session: this.publicSession(session),
      authentication: 'Header "Authorization: Bearer <token>" (Schreiben nur so; Lesen notfalls auch mit ?token=).',
      endpoints: {
        instructions: `GET ${baseUrl}/api/ai-bridge/instructions`,
        tree: `GET ${baseUrl}/api/ai-bridge/tree`,
        topicDetail: `GET ${baseUrl}/api/ai-bridge/topics/:topicId`,
        document: `GET ${baseUrl}/api/ai-bridge/documents/:moduleId`,
        batch: `POST ${baseUrl}/api/ai-bridge/batch`,
      },
      // Formate zum Nachschlagen – nur holen, was gerade gebraucht wird.
      references: {
        docSpec: `GET ${baseUrl}/api/ai-bridge/reference/docspec`,
        quiz: `GET ${baseUrl}/api/ai-bridge/reference/quiz?types=${AI_QUIZ_TYPES.join(',')}`,
      },
      quizTypes: Object.fromEntries(AI_QUIZ_TYPES.map((t) => [t, quizTypeName(t)])),
      images: IMAGE_RULE,
      operationSchema: this.operationReference(),
      currentTree: tree,
    };
  }

  private operationReference() {
    return [
      {
        op: 'create_notebook_node',
        description: 'Legt im Lernnotizbuch ein Book (nur oben), einen Bereich (area) oder einen Abschnitt (section, unterste Ordnerebene für Lernthemen) an. Optional "ref": "$mein_knoten" vergeben, um in nachfolgenden Operationen desselben Aufrufs darauf zu verweisen.',
        example: { op: 'create_notebook_node', kind: 'section', title: 'Grundschaltungen', parentId: '<book-oder-area-id>', ref: '$sec_grund' },
      },
      {
        op: 'set_doc_settings',
        description: 'Kurs, Kopfzeile (titelmuster) und Nummerierung eines Ordners: numbering flat (durchgezählt 1, 2, 3 …), tree (gegliedert 1.1 …), off, inherit (wie darüber). Übrige Einstellungen bleiben; rückgängig machbar.',
        example: { op: 'set_doc_settings', id: '<section-id>', kurs: 'BPE 8', numbering: 'flat' },
      },
      {
        op: 'move_topic',
        description: 'Verschiebt ein Lernthema im Lernnotizbuch in einen Abschnitt/Bereich (targetNodeId darf auch ein "$ref" sein).',
        example: { op: 'move_topic', topicId: '<topic-id>', targetNodeId: '$sec_grund' },
      },
      {
        op: 'create_link',
        description: '🔗 Link: zeigt ein eigenes Lernthema zusätzlich in einem weiteren Abschnitt/Bereich – gepflegt wird nur das Original (Dokument, Quizze, Schülerarbeiten). Nicht neben dem Original. Rückgängig machbar.',
        example: { op: 'create_link', topicId: '<topic-id>', targetNodeId: '<section-id>' },
      },
      {
        op: 'delete_link',
        description: 'Entfernt einen 🔗 Link (id aus notebook.links in GET /tree); das Original bleibt.',
        example: { op: 'delete_link', linkId: '<link-id>' },
      },
      {
        op: 'rename_topic',
        description: 'Benennt ein Lernthema um (description optional). Hat es genau ein Dokument, das bisher gleich hieß, heißt das Dokument mit – wie „Umbenennen“ im Notizbuch. Rückgängig machbar.',
        example: { op: 'rename_topic', topicId: '<topic-id>', title: 'Anlassverfahren – Überblick, Simulation und Rechnen' },
      },
      {
        op: 'move_modules',
        description: 'Verschiebt Dokumente/Quizze (moduleIds, Reihenfolge bleibt) ans Ende eines anderen Lernthemas (topicId darf ein "$ref" aus create_topic sein). Eingebettete Quizze mit verschieben.',
        example: { op: 'move_modules', moduleIds: ['<module-id>', '<quiz-id>'], topicId: '$top_ohm' },
      },
      {
        op: 'create_plan_node',
        description: 'Legt in der Planung einen Ordner (folder), Plan (plan), Bereich (area) oder Abschnitt (section) an.',
        example: { op: 'create_plan_node', kind: 'area', title: 'LF 1: Elektrotechnische Systeme analysieren', parentId: '<plan-id>', ref: '$lf1' },
      },
      {
        op: 'link_to_plan',
        description: 'Projiziert Lernthemen (type: "topic") oder ganze Notizbuch-Ordner (type: "nbnode") als Verweis in einen Plan-Bereich/-Abschnitt.',
        example: { op: 'link_to_plan', parentId: '$lf1', items: [{ type: 'topic', id: '<topic-id>' }] },
      },
      {
        op: 'create_topic',
        description: 'Legt ein neues Lernthema im Lernnotizbuch an.',
        example: { op: 'create_topic', title: 'Ohmsches Gesetz', targetNodeId: '$sec_grund', ref: '$top_ohm' },
      },
      {
        op: 'create_document',
        description: 'Legt ein editierbares Arbeitsblatt (DocSpec) in einem Lernthema an.',
        example: {
          op: 'create_document',
          topicId: '$top_ohm',
          title: 'AB 1: Ohmsches Gesetz',
          kind: 'arbeitsblatt',
          spec: {
            content: [
              { type: 'section', text: 'Zusammenhang zwischen Spannung, Strom und Widerstand' },
              { type: 'text', text: 'In einem metallischen Leiter ist die Stromstärke $I$ proportional zur Spannung $U$.' },
              { type: 'formula', latex: 'I = \\frac{U}{R}' },
              {
                type: 'task',
                title: 'Stromstärke berechnen',
                points: 4,
                text: 'An einem Widerstand $R = 100\\,\\Omega$ liegt $U = 12\\,\\text{V}$ an. Berechne $I$.',
                blocks: [
                  { type: 'karo', lines: 4 },
                  { type: 'solution', blocks: [{ type: 'text', text: '$I = \\frac{12\\,\\text{V}}{100\\,\\Omega} = 0{,}12\\,\\text{A}$' }] },
                ],
              },
            ],
          },
        },
      },
      {
        op: 'update_document',
        description: 'Aktualisiert die DocSpec (und optional Titel und Dokument-Art kind: arbeitsblatt | klassenarbeit | text) eines bestehenden Dokument-Moduls. Ohne spec bleibt der Inhalt. Nummeriert werden nur Arbeitsblätter. Vorab wird automatisch eine Sicherung für 1-Klick-Undo angelegt.',
        example: { op: 'update_document', moduleId: '<module-id>', title: 'Überarbeiteter Titel', spec: { content: [] } },
      },
      {
        op: 'create_attachment',
        description: 'Legt einen Anhang (Modultyp „Anhang“) mit Dateien an, die schon in der Nextcloud der Lehrkraft liegen (Links …/api/nextcloud/…). Wie ein Dokument: hat das Ziel schon eines, entsteht ein eigenes Lernthema direkt dahinter. teacherOnly: true = 🔒 nur Lehrkraft (z. B. Lösungen).',
        example: { op: 'create_attachment', topicId: '<topic-id>', title: '20 Lösung Reihenschaltung', files: [{ url: 'https://…/api/nextcloud/files/<link>/<Ordner>/loesung.zip', name: 'loesung.zip', size: 2048 }], teacherOnly: true },
      },
      {
        op: 'create_quiz',
        description: `Legt ein Quiz im Lernthema an (type: ${AI_QUIZ_TYPES.join(', ')}). Format von "content" je Typ: GET /reference/quiz?types=<typ>. Mit "ref" lässt es sich im selben Aufruf in ein Dokument einbetten: Block { "type": "quiz", "module": "$q1" }.`,
        example: { op: 'create_quiz', topicId: '<topic-id|$ref>', type: 'multipleChoice', title: 'Ohmsches Gesetz', ref: '$q1', content: { question: 'Wie groß ist I bei U = 12 V und R = 6 Ω?', answers: [{ text: '0,5 A', correct: false }, { text: '2 A', correct: true }, { text: '72 A', correct: false }], singleAnswer: true, randomAnswers: true } },
      },
      {
        op: 'update_quiz',
        description: 'Überarbeitet Inhalt (und optional Titel) eines vorhandenen Quiz – der Typ bleibt. Vorher mit GET /topics/<id> lesen; rückgängig machbar.',
        example: { op: 'update_quiz', moduleId: '<module-id>', content: { question: '…', answers: [] } },
      },
    ];
  }

  /** Nachschlagen: das Format der Arbeitsblätter (GET /reference/docspec). */
  getDocSpecReference() {
    return { ...this.docSpecReference(), quizBlock: '{ type: "quiz", module: "<Quiz-Modul-ID oder $ref aus create_quiz>" } – bettet ein Quiz ins Blatt ein', labBlock: LAB_REFERENCE, images: IMAGE_RULE };
  }

  /** Nachschlagen: das Format der Quiz-Typen (GET /reference/quiz?types=…) – nur die gewünschten. */
  getQuizReference(types: string) {
    const wanted = String(types || '').split(',').map((t) => t.trim()).filter(isAiQuizType);
    return quizFormat(wanted.length ? wanted : [...AI_QUIZ_TYPES]);
  }

  private docSpecReference() {
    return {
      format: 'Objekt { orientation?: "portrait"|"landscape", content: Block[] }',
      inlineMarkup: '**fett**, *kursiv*, ++unterstrichen++, `Code`, $LaTeX-Formel$, x^{2}, R_{1}',
      blocks: {
        section: '{ type: "section", text: "Abschnittsüberschrift (1., 2., …)", blocks?: Block[] }',
        task: '{ type: "task", title: "Aufgabentitel (1.1, 1.2, …)", text?: "Aufgabenstellung", points?: number, blocks?: Block[] }',
        subtask: '{ type: "subtask", title: "Teilaufgabe (1.1.1 / a))", text?: "...", points?: number, blocks?: Block[] }',
        heading: '{ type: "heading", level?: 1|2|3, text: "Überschrift ohne Nummerierung" }',
        text: '{ type: "text", text: "Absatztext", align?: "left"|"center"|"right"|"justify" }',
        list: '{ type: "list", ordered?: boolean, items: Array<string | { text: string, items: ... }> }',
        table: '{ type: "table", header?: string[], rows: string[][], widths?: string[], border?: boolean }',
        formula: '{ type: "formula", latex: "I = \\\\frac{U}{R}", align?: "left" }',
        karo: '{ type: "karo", lines: 1..60, pattern?: "karo"|"linien"|"leer"|"frei", width?: "10cm" }',
        solution: '{ type: "solution", blocks: Block[] } (darf keine weiteren solution- oder quiz-Blöcke enthalten)',
        box: '{ type: "box", title?: "Merke", shaded?: boolean, blocks: Block[] }',
        orientation: '{ type: "orientation", orientation: "landscape"|"portrait", blocks: Block[] } – nur in der obersten Ebene: diese Bausteine auf eigenen Seiten im anderen Format (Querformat-Bereich in einem Hochformat-Blatt), gleiche Kopf-/Fußzeile',
        columns: '{ type: "columns", blocks: [{ type: "column", width?: "8cm", blocks: Block[] }, { type: "column", blocks: Block[] }] }',
        code: '{ type: "code", code: "void setup() {}", size?: 8|9|10, run?: true (Python im Browser ausführbar), view?: "result" (nur mit run) }',
      },
      interactivePython: 'Interaktive Darstellung (Zeigerdiagramm, Kennlinie, Bode-Diagramm …): { type: "code", run: true, view: "result", code } – Code versteckt, nur das Ergebnis mit Bedienelementen; im Druck steht ein Hinweis. '
        + 'Im Code: numpy, matplotlib (plt.show()); regler(name, von, bis, start, schritt=None, einheit="", log=False) → Zahl; '
        + 'auswahl(name, ["a", "b"] oder {"Text": Wert}, start=None) → Wert; schalter(name, start=False) → bool; '
        + 'Abläufe in der Zeit (Anlauf, Schaltvorgänge, Regelkreise): from lm import Zeitsimulation – sim = Zeitsimulation("Zeit t", dauer, zeitlupe=20, max_umlauf=0); '
        + 'd = sim.rechne(simuliere, *einstellungen) (je Einstellung einmal, dict mit "t" und Verläufen); fig, teile = sim.figur(baue, d) (baue(fig, d) → teile, einmal); '
        + 'j = sim.index(d["t"]); nur Zeitabhängiges nachführen (set_data …); sim.drehzeiger(ax, d["t"], winkel_grad, farbe, laenge) für Zeiger, die mit der Simulationszeit drehen; sim.zeige(fig). '
        + 'Zeitregler mit ▶ ⏸ ⏹ und Zeitlupe kommt dabei von selbst. '
        + 'from lm import zeiger, polar, grad – zeiger(z, start=0, name="$U_R$", farbe=None, ax=None, seite=1) zeichnet den komplexen Zeiger z und gibt sein Ende zurück. '
        + 'Feste Achsengrenzen setzen, damit das Bild beim Ziehen nicht springt; gut als Lösung (solution) unter der Aufgabe.',
    };
  }

  /** Zugang per HTTP – Token im Header, damit er nicht in Server- und Proxy-Protokollen steht. */
  private httpLines(baseUrl: string, rawToken: string, extra: string[] = []): string[] {
    return [
      '### Falls du direkten Web-/HTTP-Zugriff hast (z. B. Claude Code, Agent, Python):',
      `- Bei jeder Anfrage den Header \`Authorization: Bearer ${rawToken}\` mitschicken.`,
      `- Regeln & aktuellen Baum: \`GET ${baseUrl}/api/ai-bridge/instructions\``,
      `- Lernthema mit Inhalten: \`GET ${baseUrl}/api/ai-bridge/topics/<topicId>\``,
      ...extra,
      `- Änderungen prüfen (Probelauf): \`POST ${baseUrl}/api/ai-bridge/batch\` mit \`{ "dryRun": true, "operations": [...] }\``,
      `- Änderungen ausführen: \`POST ${baseUrl}/api/ai-bridge/batch\` mit \`{ "operations": [...] }\``,
      '- Meldet der Server einen Fehler (z. B. ungültige DocSpec), korrigiere und sende erneut.',
      `- Nur wenn dein Werkzeug keine Header setzen kann: Lesen geht auch mit \`?token=${rawToken}\` an der Adresse.`,
    ];
  }

  /**
   * Anleitung „Blatt neu aufbereiten“: das Original (liegt der KI als PDF/Bild
   * vor) in ein sauberes Arbeitsblatt überführen, Inhalte und Reihenfolge wie im
   * Original, Grafiken mitnehmen. Der jetzige Stand steht mit Bild-Verweisen darin,
   * damit es auch ohne HTTP-Zugriff geht.
   */
  async buildRegeneratePrompt(session: AiBridgeSession, rawToken: string, baseUrl: string): Promise<string> {
    const expiresTime = new Date(session.expiresAt).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    const docs = await Promise.all((session.scope.moduleIds || []).map((id) => this.getScopedDocument(session, id)));
    return [
      `# Arbeitsblatt${docs.length === 1 ? '' : 'er'} neu aufbereiten (LearningModules)`,
      '',
      `Ich gebe dir ${docs.length === 1 ? 'das Original' : 'die Originale'} (PDF/Word/Bild) als Anhang. Der Import in LearningModules hat ${docs.length === 1 ? 'es' : 'sie'} nur unvollständig übernommen.`,
      `Bitte bereite ${docs.length === 1 ? 'das Blatt' : 'jedes Blatt'} als sauberes, editierbares Arbeitsblatt (DocSpec) neu auf und überschreibe damit das vorhandene Dokument (\`update_document\`).`,
      '',
      '## Regeln',
      '- **Inhalte und Reihenfolge wie im Original.** Nicht umschreiben, nicht kürzen, keine eigenen Zusatzaufgaben. Formulierungen und Anrede (du/Sie) bleiben.',
      '- Information, Aufgaben und Lösungen gehören auf ein Blatt: Aufgaben als `task`/`subtask` (Punkte nur, wenn das Original welche nennt), Lösungen in `solution`-Blöcken direkt bei der Aufgabe.',
      '- Schreibfelder (`karo`) dort, wo im Original Platz zum Schreiben ist – Länge passend zur Lösung.',
      '- **Grafiken mitnehmen:** Bilder und gezeichnete Grafiken (Pfeile, Klammern, Skizzen, Schaltpläne) gehören zum Blatt. Vorhandene Bilder stehen als `lm-img:…` im jetzigen Stand – diese Verweise an die passende Stelle übernehmen. Fehlt eine Grafik und kannst du sie aus dem Original ausschneiden, als `data:image/png;base64,…` einfügen. Sonst an der Stelle einen Kasten `{"type":"box","title":"📌 Grafik aus dem Original","blocks":[{"type":"text","text":"<was dort zu sehen ist>"}]}` setzen, damit ich sie nachtrage.',
      '- Formeln als LaTeX (`$…$` im Text, `formula`-Block für abgesetzte Formeln), Tabellen als `table`, Programmcode als `code`.',
      '- Keine Seitenbegrenzung – lieber vollständig als kurz.',
      '',
      ...(rawToken ? [
        '## Zugang',
        `- **Gültig bis:** ${expiresTime} Uhr · Rechte: nur diese Dokumente überarbeiten. Vorher wird jeweils eine Fassung gesichert; ich kann alles rückgängig machen.`,
        `- **Basis-URL:** \`${baseUrl}/api/ai-bridge\` · **Token:** \`${rawToken}\``,
        '',
        ...this.httpLines(baseUrl, rawToken, [`- Ein Dokument mit DocSpec und Bild-Verweisen: \`GET ${baseUrl}/api/ai-bridge/documents/<moduleId>\``]),
        '- Erst mit `"dryRun": true` prüfen, dann ausführen.',
        '',
        '### Falls du KEINEN HTTP-Zugriff hast (normaler KI-Chat):',
      ] : ['## Deine Antwort']),
      '- Antworte mit genau einem ```json-Codeblock `{ "operations": [ { "op": "update_document", "moduleId": "…", "spec": { "content": [ … ] } } ] }`. Ich füge ihn in LearningModules ein; Fehler melde ich dir zurück.',
      '',
      '## Format (DocSpec, Kurzreferenz)',
      ...Object.entries(this.docSpecReference().blocks).map(([, v]) => `- \`${v}\``),
      `- Inline: ${this.docSpecReference().inlineMarkup}`,
      `- Bilder: ${IMAGE_RULE}`,
      '',
      `## ${docs.length === 1 ? 'Das Dokument' : 'Die Dokumente'} (jetziger Stand)`,
      ...docs.flatMap((d) => [
        '',
        `### „${d.title}“ – moduleId \`${d.id}\`, Art: ${d.kind}`,
        d.images.length ? `Bilder darin: ${d.images.map((im) => `\`${im.ref}\` (${im.mime}, ${im.kb} KB)`).join(', ')}` : 'Bisher keine Bilder darin.',
        '```json',
        JSON.stringify(d.spec),
        '```',
      ]),
      '',
      '## Mein Zusatzwunsch (optional):',
      '',
    ].join('\n');
  }

  /**
   * Anleitung „Quiz überarbeiten“: der jetzige Stand je Quiz und das Format nur seiner Typen –
   * so passt alles in einen Chat, auch ohne HTTP-Zugriff.
   */
  async buildQuizRevisePrompt(session: AiBridgeSession, rawToken: string, baseUrl: string): Promise<string> {
    const expiresTime = new Date(session.expiresAt).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    const mods = (await this.moduleRepo.find({ where: { id: In(session.scope.moduleIds || []) } })).filter((m) => isAiQuizType(m.type));
    const one = mods.length === 1;
    return [
      `# ${one ? 'Quiz' : 'Quizze'} überarbeiten (LearningModules)`,
      '',
      `Bitte überarbeite ${one ? 'dieses Quiz' : 'diese Quizze'} (\`update_quiz\`). Der Typ bleibt. Sag mir unten, was dir auffällt, wenn ich keinen Wunsch nenne: unklare Fragen, unplausible Ablenker, Fehler in der Lösung.`,
      '',
      ...(rawToken ? [
        '## Zugang',
        `- **Gültig bis:** ${expiresTime} Uhr · Rechte: nur ${one ? 'dieses Quiz' : 'diese Quizze'} überarbeiten. Ich kann alles rückgängig machen.`,
        `- **Basis-URL:** \`${baseUrl}/api/ai-bridge\` · **Token:** \`${rawToken}\``,
        '',
        ...this.httpLines(baseUrl, rawToken),
        '- Erst mit `"dryRun": true` prüfen, dann ausführen.',
        '',
        '### Falls du KEINEN HTTP-Zugriff hast (normaler KI-Chat):',
      ] : ['## Deine Antwort']),
      '- Antworte mit genau einem ```json-Codeblock `{ "operations": [ { "op": "update_quiz", "moduleId": "…", "content": { … } } ] }`. Ich füge ihn in LearningModules ein; Fehler melde ich dir zurück.',
      '',
      quizFormat([...new Set(mods.map((m) => m.type))]).replace(/^# /, '## '),
      '',
      `## ${one ? 'Das Quiz' : 'Die Quizze'} (jetziger Stand)`,
      ...mods.flatMap((m) => {
        const { value } = maskImages(this.parsed(m.content));
        return ['', `### „${m.title}“ – moduleId \`${m.id}\`, Typ: ${m.type}`, '```json', JSON.stringify(value), '```'];
      }),
      '',
      '## Mein Wunsch (optional):',
      '',
    ].join('\n');
  }

  /**
   * Kurzanleitung für die KI der Lehrkraft: Zugang, Rechte, Ablauf, nur die erlaubten
   * Operationen und eine knappe Gliederung des freigegebenen Bereichs (ohne Module).
   * Alles Weitere – vollständiger Baum, DocSpec-Referenz – holt eine KI mit Webzugriff
   * über GET /instructions bzw. /tree. Bewusst kurz: Die Anleitung muss in einen Chat passen.
   */
  buildTeacherPrompt(session: AiBridgeSession, rawToken: string, baseUrl: string, tree: any, { quizFormats = false } = {}): string {
    const expiresTime = new Date(session.expiresAt).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    const { organize, writeDocs } = session.scope.permissions;
    const rights = !organize && !writeDocs
      ? '**Nur lesen** – du änderst nichts selbst, sondern schlägst `{"operations": [...]}` vor; ich prüfe und führe aus.'
      : `Lesen${organize ? ', ordnen (Ordner anlegen/umbenennen, Lernthemen verschieben, in Pläne eintragen)' : ''}${writeDocs ? ', Inhalte anlegen (Lernthemen, Arbeitsblätter anlegen und überarbeiten)' : ''}.`;
    const ops = [
      ...(organize ? [
        '`{"op":"create_notebook_node","kind":"area"|"section","title":"…","parentId":"<id|$ref>","ref":"$a1"}` – section ist die unterste Ordnerebene für Lernthemen',
        '`{"op":"rename_notebook_node","id":"<id>","title":"…"}`',
        '`{"op":"set_doc_settings","id":"<nodeId>","kurs":"BPE 8","numbering":"flat"}` – Kurs/Kopfzeile und Nummerierung (flat durchgezählt, tree gegliedert, off, inherit)',
        '`{"op":"move_topic","topicId":"<id>","targetNodeId":"<id|$ref>"}`',
        '`{"op":"create_link","topicId":"<id>","targetNodeId":"<id|$ref>"}` / `{"op":"delete_link","linkId":"<id>"}` – 🔗 Lernthema zusätzlich an einer weiteren Stelle (nur das Original wird gepflegt)',
        '`{"op":"rename_topic","topicId":"<id>","title":"…","description":"…"}` – Lernthema umbenennen (description optional); ein einzelnes, gleich benanntes Dokument heißt mit',
        '`{"op":"move_modules","moduleIds":["<id>",…],"topicId":"<id|$ref>"}` – Dokumente/Quizze in ein anderes Lernthema (in eines ohne Dokument)',
        '`{"op":"create_plan_node","kind":"folder"|"plan"|"area"|"section","title":"…","parentId":"<id|$ref|null>","ref":"$p1"}`',
        '`{"op":"rename_plan_node","id":"<id>","title":"…"}`',
        '`{"op":"link_to_plan","parentId":"<planNodeId|$ref>","items":[{"type":"topic"|"nbnode","id":"<id>"}]}`',
        '`{"op":"remove_plan_entry","entryId":"<id>"}`',
      ] : []),
      ...(writeDocs ? [
        '`{"op":"create_topic","title":"…","targetNodeId":"<sectionId|$ref>","ref":"$t1"}`',
        '`{"op":"create_document","topicId":"<id|$ref>","title":"…","kind":"arbeitsblatt","spec":{"content":[…]}}` – ein Dokument je Lernthema: je Blatt erst create_topic; hat das Ziel schon eines, entsteht ein eigenes Lernthema dahinter',
        '`{"op":"update_document","moduleId":"<id>","title":"…","spec":{"content":[…]}}` – vorher mit GET /documents/<id> lesen',
        '`{"op":"create_attachment","topicId":"<id|$ref>","title":"…","files":[{"url":"…/api/nextcloud/…","name":"x.zip","size":123}],"teacherOnly":true}` – Anhang mit Dateien, die schon in der Nextcloud der Lehrkraft liegen; eigenes Lernthema dahinter',
        `\`{"op":"create_quiz","topicId":"<id|$ref>","type":"<Typ>","title":"…","content":{…},"ref":"$q1"}\` – Typen: ${AI_QUIZ_TYPES.map((t) => `${t} (${quizTypeName(t)})`).join(', ')}`,
        '`{"op":"update_quiz","moduleId":"<id>","title":"…","content":{…}}` – Typ bleibt; vorher mit GET /topics/<id> lesen',
      ] : []),
    ];
    const docSpec = writeDocs ? [
      '',
      '## Arbeitsblätter (`spec.content`), kurz',
      '- `section` (1.), `task` mit `title`/`points`/`text`/`blocks` (1.1), `subtask` (a); ohne Nummer: `heading` mit `level` 1–3',
      '- `text` (Markdown: **fett**, *kursiv*, $Formel$), `formula` (`latex`), `table` (`header`, `rows`), `box` (`title`, `blocks`), `columns`',
      '- `karo` (`lines`, `pattern` karo|linien|leer|frei) als Schreibfeld, `solution` (`blocks`) als ausgeblendete Musterlösung',
      `- Bilder: ${IMAGE_RULE}`,
      '- Quiz ins Blatt einbetten: `{"type":"quiz","module":"<id|$q1>"}`.',
      rawToken
        ? `- Nachschlagen: vollständige Referenz \`GET ${baseUrl}/api/ai-bridge/reference/docspec\`; Quiz-Format nur der gebrauchten Typen \`GET ${baseUrl}/api/ai-bridge/reference/quiz?types=multipleChoice,trueFalse\`. Der Server prüft alles und meldet Fehler genau.`
        : '- LearningModules prüft alles und meldet Fehler genau – die Meldung gebe ich dir zurück.',
      ...(quizFormats ? ['', quizFormat([...AI_QUIZ_TYPES]).replace(/^# /, '## ')] : []),
    ] : [];

    return [
      '# Auftrag für meinen LearningModules-Assistenten',
      '',
      'LearningModules sammelt Material im **Lernnotizbuch** (Book → Bereich (area) → Abschnitt (section) → Lernthema → Module wie Arbeitsblätter) und verweist von dort in **Pläne** (Ordner → Plan → Bereich → Abschnitt).',
      '',
      ...(rawToken ? [] : [
        '## So arbeiten wir',
        '- Du hast keinen direkten Zugriff. Antworte mit genau einem ```json-Block `{"operations": [...]}` – ich füge ihn in LearningModules ein, sehe die Vorschau und melde dir Fehler zurück. Danach nehme ich die Änderungen an oder lehne sie ab.',
        `- Rechte: ${rights} Nur im freigegebenen Bereich, nie Schülerdaten.`,
        '- Mit `"ref": "$name"` verweisen spätere Operationen derselben Antwort auf Neues.',
        '- Den Inhalt vorhandener Dokumente und Quizze kennst du hier nicht: Zum Überarbeiten wähle ich sie einzeln aus und gebe dir ihren Stand.',
      ]),
      ...(rawToken ? ['## Zugang'] : []),
      ...(!rawToken ? [] : [session.persistent
        ? `- Basis-URL: \`${baseUrl}/api/ai-bridge\` · Token: \`${rawToken}\` · **dauerhaft** – ich schalte den Zugang jeweils für eine Weile ein. Meldet der Server „ausgeschaltet“, bitte mich, ihn einzuschalten.`
        : `- Basis-URL: \`${baseUrl}/api/ai-bridge\` · Token: \`${rawToken}\` · gültig bis ${expiresTime} Uhr`,
      `- Rechte: ${rights} Nur im freigegebenen Bereich, nie Schülerdaten.`,
      session.persistent
        ? `- Deine Änderungen sind **vorläufig**: Ich nehme jeden Aufruf an oder lehne ihn ab (dann wird er zurückgenommen). Was Schüler gerade sehen, wird ein Entwurf – beim Lesen mit \`"pending": true\`; ab dort weiterarbeiten. Höchstens ${MAX_OPS_PER_SESSION} offene Operationen.`
        : `- Höchstens ${MAX_OPS_PER_SESSION} Operationen je Sitzung. Ich kann alles mit einem Klick rückgängig machen.`]),
      ...(!rawToken ? [] : [
      '',
      '## Ablauf',
      `1. Mit HTTP-Zugriff (z. B. Claude Code): Header \`Authorization: Bearer ${rawToken}\` bei jeder Anfrage. Baum: \`GET ${baseUrl}/api/ai-bridge/tree\`, Lernthema: \`GET …/topics/<id>\`, Dokument: \`GET …/documents/<id>\`.`,
      `2. Erst prüfen: \`POST ${baseUrl}/api/ai-bridge/batch\` mit \`{"dryRun": true, "operations": [...]}\`, dann ohne \`dryRun\` ausführen. Mit \`"ref": "$name"\` verweisen spätere Operationen desselben Aufrufs auf Neues.`,
      '3. Große Inhalte (Arbeitsblätter mit Bildern) einzeln je Aufruf schicken. Bei einer Fehlermeldung korrigieren und erneut senden.',
      '4. Ohne HTTP-Zugriff: antworte mit genau einem ```json-Block `{"operations": [...]}` – ich füge ihn im KI-Dialog ein.',
      ]),
      ...(ops.length ? ['', '## Erlaubte Operationen', ...(rawToken ? ops : ops.filter((o) => !/"op":"update_(document|quiz)"/.test(o))).map((o) => `- ${o}`)] : []),
      ...docSpec,
      '',
      '## Freigegebener Bereich (Gliederung mit IDs, ohne Module)',
      this.outline(tree),
      '',
      '## Mein Auftrag',
      '',
    ].join('\n');
  }

  /** Knappe Gliederung des Baums für die Anleitung – höchstens etwa `max` Zeichen, Rest per GET /tree. */
  private outline(tree: any, max = 6000): string {
    const lines: string[] = [];
    let links: any[] = [];
    const walk = (nodes: any[], topics: any[], parentId: string | null, depth: number) => {
      for (const n of nodes.filter((x) => (x.parentId ?? null) === parentId).sort((a, b) => a.orderIndex - b.orderIndex)) {
        lines.push(`${'  '.repeat(depth)}- ${n.kind} „${n.title}“ \`${n.id}\``);
        const here = [
          ...topics.filter((x) => x.nodeId === n.id).map((t) => ({ o: t.orderIndex, line: `Lernthema „${t.title}“ \`${t.topicId}\` (${(t.modules || []).length} Module)` })),
          ...links.filter((x) => x.nodeId === n.id).map((l) => ({ o: l.orderIndex, line: `🔗 Link auf „${l.title}“ \`${l.topicId}\` (Link \`${l.id}\`)` })),
        ].sort((a, b) => a.o - b.o);
        for (const t of here) lines.push(`${'  '.repeat(depth + 1)}- ${t.line}`);
        walk(nodes, topics, n.id, depth + 1);
      }
    };
    const nb = tree?.notebook || {};
    links = nb.links || [];
    lines.push('Lernnotizbuch:');
    walk(nb.nodes || [], nb.topics || [], null, 0);
    const unsorted = (nb.topics || []).filter((t: any) => !t.nodeId && !t.outsideScope);
    if (unsorted.length) lines.push(`- Unsortiert: ${unsorted.length} Lernthemen`);
    const outside = (nb.topics || []).filter((t: any) => t.outsideScope);
    if (outside.length) lines.push(`- Nur per 🔗 Link im Bereich (Original woanders): ${outside.map((t: any) => `„${t.title}“`).join(', ')}`);
    links = [];
    if ((tree?.plans?.nodes || []).length) {
      lines.push('Planung:');
      walk(tree.plans.nodes, [], null, 0);
    }
    let text = '';
    for (const l of lines) {
      if (text.length + l.length > max) return `${text}… (gekürzt – vollständig per GET /tree)`;
      text += (text ? '\n' : '') + l;
    }
    return text;
  }
}
