import * as fs from 'fs';
import * as path from 'path';
import { pathToFileURL } from 'url';
import { Worker } from 'worker_threads';

/**
 * ESP32-Labor: Prüfungen bei der Abgabe auf dem Server noch einmal laufen lassen (Klassenarbeit, Übungen über
 * einen Link). Was der Browser als Punkte schickt, zählt dann nicht – nur das Programm. Dieselbe Prüfung wie im
 * Labor (lm-editor src/labs/esp-test.js), mit den Prüfungen aus dem gespeicherten Dokument, nicht aus der Abgabe.
 *
 * Das Schülerprogramm läuft in einem eigenen Worker-Thread (Speichergrenze, harte Zeitgrenze) und darin in einem
 * leeren vm-Kontext ohne require/process. Höchstens zwei Prüfläufe gleichzeitig; die übrigen warten.
 */

const LAB_FILE = 'esp-test.js';
function labUrl(): string | null {
  const candidates = [
    path.resolve(__dirname, '../../src/renderer/lm-editor/src/labs', LAB_FILE), // dist/results → src/…
    path.resolve(process.cwd(), 'src/renderer/lm-editor/src/labs', LAB_FILE),
    path.resolve(__dirname, '../renderer/lm-editor/src/labs', LAB_FILE), // src/results (Tests)
  ];
  const file = candidates.find((f) => fs.existsSync(f));
  return file ? pathToFileURL(file).href : null;
}

const WORKER_CODE = `
const { parentPort, workerData } = require('worker_threads');
const vm = require('vm');
(async () => {
  const { runEspTests } = await import(workerData.url);
  const make = (js) => vm.compileFunction(js, ['RT'], { parsingContext: vm.createContext(Object.create(null)) });
  const out = workerData.jobs.map((j) => {
    try { return runEspTests(j.code, j.preset, { make, budgetMs: workerData.budgetMs }); }
    catch (e) { return { error: String((e && e.message) || e) }; }
  });
  parentPort.postMessage(out);
})().catch((e) => parentPort.postMessage({ error: String((e && e.message) || e) }));
`;

export interface EspJob { code: string; preset: { tests: any[]; board?: any; inputs?: any } }
export interface EspRun { ok?: boolean; items?: Array<{ id: string; ok: boolean; msg: string }>; score?: { earned: number; total: number; fraction: number; passed: number; count: number }; error?: string }

let active = 0;
const queue: Array<() => void> = [];
const MAX_PARALLEL = 2;
async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= MAX_PARALLEL) await new Promise<void>((resolve) => queue.push(resolve));
  active++;
  try { return await fn(); } finally { active--; queue.shift()?.(); }
}

/** Prüfläufe in einem Worker; bei Zeitüberschreitung oder Absturz: { error } je Job. */
export function runEspJobs(jobs: EspJob[], { budgetMs = 4000, hardMs = 30000 } = {}): Promise<EspRun[]> {
  const url = labUrl();
  if (!url) return Promise.resolve(jobs.map(() => ({ error: 'Prüfung des ESP32-Labors nicht gefunden.' })));
  if (!jobs.length) return Promise.resolve([]);
  return slot(() => new Promise<EspRun[]>((resolve) => {
    let done = false;
    const finish = (r: EspRun[]) => { if (done) return; done = true; clearTimeout(timer); void worker.terminate(); resolve(r); };
    const fail = (msg: string) => finish(jobs.map(() => ({ error: msg })));
    const worker = new Worker(WORKER_CODE, { eval: true, workerData: { url, jobs, budgetMs }, resourceLimits: { maxOldGenerationSizeMb: 128, maxYoungGenerationSizeMb: 32 } });
    const timer = setTimeout(() => fail('Zeitgrenze der Prüfung überschritten.'), hardMs);
    worker.on('message', (m: any) => (Array.isArray(m) ? finish(m) : fail(m?.error || 'Prüfung fehlgeschlagen.')));
    worker.on('error', (e) => fail(e?.message || 'Prüfung abgebrochen.'));
    worker.on('exit', () => fail('Prüfung abgebrochen.'));
  }));
}

/** Labor-Baustein `blockId` im Dokument (Aufgaben, Kästen, Tabellenzellen). */
export function findLab(content: any, blockId: string): any {
  let found: any = null;
  const walk = (v: any) => {
    if (found || !v || typeof v !== 'object') return;
    if (Array.isArray(v)) { v.forEach(walk); return; }
    if (v.type === 'lab' && v.id === blockId) { found = v; return; }
    for (const x of Object.values(v)) walk(x);
  };
  walk(content?.spec?.content ?? content);
  return found;
}

const contentOf = (m: any) => {
  let c = m?.content || {};
  if (typeof c === 'string') { try { c = JSON.parse(c); } catch { c = {}; } }
  return c;
};

/**
 * Antworten aus ESP32-Laboren (codeLang 'esp32', moduleId 'lab:<id>', inDoc) neu bewerten.
 * → { details, changed } – geänderte Antworten tragen `serverChecked: true`; scheitert die Prüfung auf dem
 * Server, bleibt die Antwort offen (pending) und die Lehrkraft bewertet sie.
 */
export async function verifyEspAnswers(details: any[], docs: any[]): Promise<{ details: any[]; changed: boolean }> {
  const list = Array.isArray(details) ? details : [];
  const byDoc = new Map(docs.map((d) => [String(d.id), d]));
  const todo: Array<{ i: number; lab: any }> = [];
  list.forEach((d, i) => {
    if (!d || d.codeLang !== 'esp32' || !String(d.moduleId || '').startsWith('lab:') || !d.inDoc) return;
    const doc = byDoc.get(String(d.inDoc));
    const lab = doc ? findLab(contentOf(doc), String(d.moduleId).slice(4)) : null;
    if (lab?.lab === 'esp32') todo.push({ i, lab });
  });
  if (!todo.length) return { details: list, changed: false };
  const out = list.slice();
  const withTests = todo.filter((x) => Array.isArray(x.lab.preset?.tests) && x.lab.preset.tests.length);
  // Ohne Prüfungen: die Lehrkraft bewertet – auch wenn der Browser etwas anderes schickt.
  for (const { i } of todo.filter((x) => !withTests.includes(x))) {
    out[i] = { ...out[i], pending: true, isCorrect: false, points: 0, score: 'wird von der Lehrkraft bewertet', codeItems: undefined, serverChecked: true };
  }
  const jobs: EspJob[] = withTests.map(({ i, lab }) => {
    const code = list[i].userAnswer === '(leer)' ? '' : String(list[i].userAnswer ?? '');
    const p = lab.preset || {};
    return { code, preset: { tests: p.tests, board: p.board, inputs: p.inputs } };
  });
  const runs = await runEspJobs(jobs);
  withTests.forEach(({ i, lab }, k) => {
    const r = runs[k] || { error: 'keine Antwort' };
    const tests: any[] = lab.preset.tests;
    if (r.error || !r.items || !r.score) {
      out[i] = { ...out[i], pending: true, isCorrect: false, points: 0, score: `Prüfung auf dem Server nicht möglich (${r.error || 'Fehler'}) – bewertet die Lehrkraft`, serverChecked: true };
      return;
    }
    const by = new Map(r.items.map((x) => [x.id, x]));
    const code = jobs[k].code;
    const sc = r.score;
    out[i] = {
      ...out[i],
      pending: false,
      isCorrect: sc.count > 0 && sc.passed === sc.count,
      points: code.trim() ? sc.fraction : 0,
      score: `${sc.passed} von ${sc.count} Prüfungen bestanden`,
      codeItems: tests.map((t, n) => ({ label: t.label || `Ablauf ${n + 1}`, ok: !!by.get(t.id)?.ok, msg: by.get(t.id)?.msg || '' })),
      serverChecked: true,
    };
  });
  return { details: out, changed: true };
}
