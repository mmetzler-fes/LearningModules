import { verifyLogikAnswers } from './logik-check';

const preset = {
  timing: true, steps: 6,
  parts: [{ id: 's1', type: 'in', label: 'S1' }, { id: 's2', type: 'in', label: 'S2' }, { id: 'f', type: 'sr', label: 'Q1' }],
  wires: [{ from: 's1', to: 'f', pin: 0 }, { from: 's2', to: 'f', pin: 1 }],
  signals: { s1: '010000', s2: '000100' },
};
const doc = { id: 'd1', content: { kind: 'klassenarbeit', spec: { content: [{ type: 'task', title: 'A', points: 4, blocks: [{ type: 'lab', id: 'b1', lab: 'logik', preset }] }] } } };

describe('Logik-Labor: Punkte auf dem Server nachrechnen', () => {
  it('zählt die gezeichneten Ausgänge gegen die Schaltung im Dokument – nicht die Punkte aus dem Browser', () => {
    // Soll Q1 = 011000; gezeichnet 011100 (ein Feld falsch), der Browser behauptet „alles richtig“
    const details = [{ moduleId: 'lab:b1', moduleType: 'logikLab', inDoc: 'd1', points: 1, isCorrect: true, logik: { answers: { f: '011100' } } }];
    const v = verifyLogikAnswers(details, [doc]);
    expect(v.changed).toBe(true);
    expect(v.details[0].points).toBeCloseTo(5 / 6);
    expect(v.details[0].isCorrect).toBe(false);
    expect(v.details[0].score).toBe('5 von 6 Feldern richtig');
    expect(v.details[0].correctAnswer).toBe('Q1: ▁▔▔▁▁▁');
    expect(v.details[0].serverChecked).toBe(true);
  });

  it('Eingänge aus dem Browser zählen nur, wenn die Vorgabe sie freigibt', () => {
    const forged = [{ moduleId: 'lab:b1', moduleType: 'logikLab', inDoc: 'd1', logik: { answers: { f: '111111' }, signals: { s1: '111111', s2: '000000' } } }];
    expect(verifyLogikAnswers(forged, [doc]).details[0].points).toBeCloseTo(2 / 6);
    const free = { ...doc, content: { ...doc.content, spec: { content: [{ type: 'lab', id: 'b1', lab: 'logik', preset: { ...preset, freeInputs: true } }] } } };
    expect(verifyLogikAnswers(forged, [free]).details[0].points).toBe(1);
  });

  it('lässt andere Antworten und fehlende Dokumente unverändert', () => {
    const other = [{ moduleId: 'q1', moduleType: 'singleChoice', points: 1 }];
    expect(verifyLogikAnswers(other, [doc]).changed).toBe(false);
    const missing = [{ moduleId: 'lab:b1', moduleType: 'logikLab', inDoc: 'nicht-da', points: 1 }];
    expect(verifyLogikAnswers(missing, []).details[0].points).toBe(1);
  });
});
