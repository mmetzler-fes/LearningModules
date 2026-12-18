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
    if (lab?.lab !== 'logik' || !lab.preset?.timing) return d;
    // Schaltung immer aus dem Dokument; Eingänge aus der Abgabe nur mit freeInputs (labMerge).
    const st = c.labMerge('logik', lab.preset, { ...lab.preset, answers: strMap(d.logik?.answers), signals: strMap(d.logik?.signals) });
    const sim = c.logikTiming(st);
    const sc = c.logikScore(st, sim);
    changed = true;
    return {
      ...d, pending: false, isCorrect: sc.total > 0 && sc.fraction === 1, points: sc.fraction, score: sc.label,
      userAnswer: c.logikAnswerText(st, 'answer', sim), correctAnswer: c.logikAnswerText(st, 'sim', sim), serverChecked: true,
    };
  });
  return { details: out, changed };
}
