import { loadBrowserModule } from '../core/browser-module';
import { findLab } from './esp-check';

/**
 * Logik-Labor mit Zeitdiagramm: Punkte bei der Abgabe auf dem Server nachrechnen. Gezählt werden die gezeichneten
 * Ausgänge der Abgabe gegen die Schaltung aus dem gespeicherten Dokument – Schaltung, Eingänge und Punkte-Art
 * kommen aus dem Dokument, nicht aus dem Browser (dieselbe Rechnung wie im Labor, lab-core.js logikScore).
 */
interface LogikCore {
  labMerge(name: string, preset: unknown, state: unknown): any;
  logikTiming(st: unknown): any;
  logikScore(st: unknown, sim?: unknown): { fraction: number; right: number; total: number; label: string };
  logikAnswerText(st: unknown, which?: string, sim?: unknown): string;
  logikExamScore(st: unknown): { fraction: number; label: string; userAnswer: string; correctAnswer: string; builds: boolean } | null;
}
const core = (): LogikCore => loadBrowserModule<LogikCore>('../lm-editor/src/labs/lab-core.js');

const contentOf = (m: any) => {
  let c = m?.content || {};
  if (typeof c === 'string') { try { c = JSON.parse(c); } catch { c = {}; } }
  return c;
};
const strMap = (v: any): Record<string, string> => {
  const out: Record<string, string> = {};
  if (v && typeof v === 'object' && !Array.isArray(v)) for (const [k, x] of Object.entries(v)) if (typeof x === 'string' && x.length <= 400) out[k] = x;
  return out;
};

/** Gebaute Schaltung aus der Abgabe: nur Listen aus Objekten, begrenzt (die festen Teile setzt labMerge aus dem Dokument). */
const objList = (v: any, max: number): any[] | undefined => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object' && !Array.isArray(x)).slice(0, max) : undefined);

/** Antworten aus Logik-Laboren (moduleType 'logikLab', moduleId 'lab:<id>', inDoc) neu bewerten → { details, changed }. */
export function verifyLogikAnswers(details: any[], docs: any[]): { details: any[]; changed: boolean } {
  const list = Array.isArray(details) ? details : [];
  if (!list.some((d) => d?.moduleType === 'logikLab')) return { details: list, changed: false };
  const byDoc = new Map(docs.map((d) => [String(d.id), d]));
  const c = core();
  let changed = false;
  const out = list.map((d) => {
    if (!d || d.moduleType !== 'logikLab' || !String(d.moduleId || '').startsWith('lab:') || !d.inDoc) return d;
    const doc = byDoc.get(String(d.inDoc));
    const lab = doc ? findLab(contentOf(doc), String(d.moduleId).slice(4)) : null;
    const builds = !!lab?.preset?.goal && !lab.preset.lockAll;
    if (lab?.lab !== 'logik' || !(lab.preset?.timing || builds)) return d;
    // Schaltung bedienen: Schaltung aus dem Dokument. Schaltung bauen: die gebaute aus der Abgabe, feste Teile, Soll,
    // Eingänge und Punkte-Art aus dem Dokument (labMerge). Eingänge aus der Abgabe nur mit freeInputs.
    const own = builds ? { parts: objList(d.logik?.parts, 200) ?? [], wires: objList(d.logik?.wires, 400) ?? [] } : {};
    const st = c.labMerge('logik', lab.preset, { ...lab.preset, ...own, answers: strMap(d.logik?.answers), signals: strMap(d.logik?.signals) });
    const sc = c.logikExamScore(st);
    if (!sc) return d;
    changed = true;
    return {
      ...d, pending: false, isCorrect: sc.fraction === 1, points: sc.fraction, score: sc.label,
      userAnswer: sc.userAnswer, correctAnswer: sc.correctAnswer, serverChecked: true,
    };
  });
  return { details: out, changed };
}
