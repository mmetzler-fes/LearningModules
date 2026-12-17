import { loadBrowserModule } from '../core/browser-module';

type HeadingNumber = (type: string, counters: number[]) => string;
const headingNumber: HeadingNumber = (type, c) =>
  loadBrowserModule<{ headingNumber: HeadingNumber }>('../lm-editor/src/doc/docspec.js').headingNumber(type, c);

/** Überschrift des Blatts (Abschnitt, Aufgabe, Teilaufgabe) mit ihrem Text – ohne Lösungen, Labore und Schreibfelder. */
export interface ExamTask {
  key: string;
  /** Nummer wie im Blatt: „1.“, „1.1“, „1.1.1“ (leer bei einfachen Überschriften). */
  no: string;
  title: string;
  points: number | null;
  blocks: any[];
  /** key der Aufgabe bzw. des Abschnitts darüber. */
  parent: string | null;
}

const LEVELS = ['section', 'task', 'subtask'];
/** Gehört nicht zum Aufgabentext: Antworten, Lösungen, Platz zum Schreiben. */
const SKIP = new Set(['solution', 'lab', 'quiz', 'karo', 'spacer', 'pagebreak', 'toc']);

const childLists = (b: any): any[][] => {
  const out: any[][] = [];
  if (Array.isArray(b?.blocks)) out.push(b.blocks);
  if (b?.type === 'table') {
    for (const row of [b.header, ...(b.rows || [])]) {
      if (!Array.isArray(row)) continue;
      for (const c of row) {
        if (typeof c === 'string') out.push([c]);
        else if (c && typeof c === 'object') out.push([...(typeof c.text === 'string' && c.text ? [c.text] : []), ...(Array.isArray(c.blocks) ? c.blocks : [])]);
      }
    }
  }
  return out;
};

/**
 * Zu welcher Aufgabe gehört welche Antwort? Für die Ergebnisse einer Klassenarbeit: Aufgaben der Dokumente in
 * Blattreihenfolge und `byModule` (Quiz-ID bzw. „lab:<Baustein>“ → key der nächsten Überschrift davor).
 * Geliefert werden nur Aufgaben mit Antworten und die Ebenen darüber.
 */
export function examTasks(docs: any[]): { tasks: ExamTask[]; byModule: Record<string, string> } {
  const all = new Map<string, ExamTask>();
  const byModule: Record<string, string> = {};
  for (const doc of docs || []) {
    let content: any = doc?.content || {};
    if (typeof content === 'string') { try { content = JSON.parse(content); } catch { content = {}; } }
    const spec = content?.spec?.content;
    const has = (blocks: any, test: (b: any) => boolean): boolean => (Array.isArray(blocks) ? blocks : [])
      .some((b: any) => b && typeof b === 'object' && b.type !== 'solution' && (test(b) || childLists(b).some((l) => has(l, test))));
    // Blätter ganz ohne nummerierte Aufgaben: einfache Überschriften („Aufgabe 1“) teilen sie ein.
    const plain = !has(spec, (b) => LEVELS.includes(b.type));
    const isHead = (b: any) => LEVELS.includes(b.type) || (plain && b.type === 'heading');
    const counters = [0, 0, 0];
    const open: Array<ExamTask | null> = [null, null, null];
    let current: ExamTask | null = null;
    let n = 0;
    const walk = (blocks: any) => {
      for (const b of Array.isArray(blocks) ? blocks : []) {
        if (!b) continue;
        if (typeof b !== 'object') { if (typeof b === 'string' && b.trim()) current?.blocks.push({ type: 'text', text: b }); continue; }
        if (isHead(b)) {
          const level = Math.max(0, LEVELS.indexOf(b.type));
          const task: ExamTask = {
            key: `${doc.id || ''}#${n++}`,
            no: LEVELS.includes(b.type) ? headingNumber(b.type, counters) : '',
            title: String(b.title ?? b.text ?? ''),
            points: typeof b.points === 'number' && b.points > 0 ? b.points : null,
            // Wie im Blatt: Mit eigener Überschrift ist `text` schon der erste Absatz.
            blocks: b.title !== undefined && typeof b.text === 'string' && b.text ? [{ type: 'text', text: b.text }] : [],
            parent: open.slice(0, level).filter(Boolean).pop()?.key ?? null,
          };
          all.set(task.key, task);
          open[level] = task;
          open.fill(null, level + 1);
          current = task;
          walk(b.blocks);
          continue;
        }
        if (current && b.type === 'quiz' && b.module) byModule[String(b.module)] = current.key;
        if (current && b.type === 'lab' && b.id) byModule[`lab:${b.id}`] = current.key;
        if (SKIP.has(b.type)) continue;
        // Behälter (Spalten, Kasten, Tabelle …) mit Aufgaben, Antworten oder Lösungen darin: einzeln durchgehen.
        const lists = childLists(b);
        if (lists.some((l) => l.some((x) => x?.type === 'solution') || has(l, (x) => isHead(x) || SKIP.has(x.type)))) lists.forEach(walk);
        else current?.blocks.push(b);
      }
    };
    walk(spec);
  }
  const used = new Set<string>();
  for (const key of Object.values(byModule)) {
    for (let k: string | null = key; k && !used.has(k); k = all.get(k)?.parent ?? null) used.add(k);
  }
  return { tasks: [...all.values()].filter((t) => used.has(t.key)), byModule };
}
