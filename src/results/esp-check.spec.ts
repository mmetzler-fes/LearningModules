import { verifyEspAnswers, runEspJobs } from './esp-check';

const SOLUTION = `void setup() {
  Serial.begin(115200);
  pinMode(5, INPUT_PULLUP);
}
void loop() {
  if (digitalRead(5) == LOW) { Serial.println("gedrueckt"); delay(300); }
}`;
const lab = {
  type: 'lab', id: 'e1', lab: 'esp32',
  preset: {
    code: 'void setup() {}\nvoid loop() {}',
    tests: [
      { id: 't1', label: 'S1 meldet sich', points: 2, steps: [{ t: 100, set: { S1: true } }, { t: 100, expect: { serial: 'gedrueckt' } }] },
      { id: 't2', label: 'ohne Druck still', steps: [{ t: 500, within: 0, expect: { led12: 0 } }] },
    ],
  },
};
const doc = { id: 'd1', content: { spec: { content: [{ type: 'task', title: 'A', points: 3, blocks: [lab] }] } } };
const answer = (code: string, extra: any = {}) => ({ moduleId: 'lab:e1', moduleType: 'codeLab', codeLang: 'esp32', inDoc: 'd1', userAnswer: code, ...extra });

describe('ESP32-Labor: Prüfung auf dem Server', () => {
  it('bewertet nach dem Programm, nicht nach den Punkten aus dem Browser', async () => {
    const forged = answer('void setup() {}\nvoid loop() {}', { points: 1, isCorrect: true, score: '2 von 2 Prüfungen bestanden' });
    const good = answer(SOLUTION, { pending: true, points: 0 });
    const r = await verifyEspAnswers([forged, good, { moduleId: 'q1', isCorrect: true, points: 1 }], [doc]);
    expect(r.changed).toBe(true);
    expect(r.details[0]).toMatchObject({ isCorrect: false, serverChecked: true, score: '1 von 2 Prüfungen bestanden' });
    expect(r.details[0].points).toBeCloseTo(1 / 3);
    expect(r.details[0].codeItems[0]).toMatchObject({ label: 'S1 meldet sich', ok: false });
    expect(r.details[1]).toMatchObject({ isCorrect: true, points: 1, pending: false, serverChecked: true });
    expect(r.details[2]).toEqual({ moduleId: 'q1', isCorrect: true, points: 1 });
  }, 30000);

  it('ohne Prüfungen im Dokument: offen für die Lehrkraft', async () => {
    const plain = { id: 'd1', content: { spec: { content: [{ ...lab, preset: { code: '' } }] } } };
    const r = await verifyEspAnswers([answer(SOLUTION, { points: 1, isCorrect: true })], [plain]);
    expect(r.details[0]).toMatchObject({ pending: true, points: 0, isCorrect: false });
  });

  it('Endlosschleife und Zugriff auf Node werden abgefangen', async () => {
    const tests = [{ id: 'a', steps: [{ t: 100, expect: { led12: 1 } }] }];
    const runs = await runEspJobs([
      { code: 'void setup() { while (true) { } }\nvoid loop() {}', preset: { tests } },
      { code: 'void setup() { process.exit(1); }\nvoid loop() {}', preset: { tests } },
    ], { budgetMs: 500 });
    expect(runs[0].items?.[0].ok).toBe(false);
    expect(runs[1].items?.[0].msg).toMatch(/übersetzen/);
  }, 30000);
});
