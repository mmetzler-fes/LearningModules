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

  describe('Schaltung selbst bauen (Soll-Schaltung)', () => {
    const io = [
      { id: 's1', type: 'in', label: 'S1', locked: true }, { id: 's2', type: 'in', label: 'S2', locked: true },
      { id: 's3', type: 'in', label: 'S3', locked: true }, { id: 'h1', type: 'out', label: 'H1', locked: true },
    ];
    const goal = {
      parts: [...io.map(({ locked: _l, ...p }) => p), { id: 'g1', type: 'or' }, { id: 'g2', type: 'and' }],
      wires: [{ from: 's1', to: 'g1', pin: 0 }, { from: 's2', to: 'g1', pin: 1 }, { from: 'g1', to: 'g2', pin: 0 }, { from: 's3', to: 'g2', pin: 1 }, { from: 'g2', to: 'h1', pin: 0 }],
    };
    const right = { parts: [...io, { id: 'a', type: 'or' }, { id: 'b', type: 'and' }], wires: [{ from: 's1', to: 'a', pin: 0 }, { from: 's2', to: 'a', pin: 1 }, { from: 'a', to: 'b', pin: 0 }, { from: 's3', to: 'b', pin: 1 }, { from: 'b', to: 'h1', pin: 0 }] };
    const wrong = { parts: [...io, { id: 'x', type: 'and' }], wires: [{ from: 's1', to: 'x', pin: 0 }, { from: 's3', to: 'x', pin: 1 }, { from: 'x', to: 'h1', pin: 0 }] };
    const docOf = (preset: any) => ({ id: 'd2', content: { kind: 'klassenarbeit', spec: { content: [{ type: 'lab', id: 'b2', lab: 'logik', preset }] } } });
    const det = (logik: any) => [{ moduleId: 'lab:b2', moduleType: 'logikLab', inDoc: 'd2', points: 1, isCorrect: true, logik }];

    it('ohne Zeitdiagramm: gebaute Schaltung gegen das Soll, Formeln für die Ergebnisansicht', () => {
      const doc = docOf({ parts: io, wires: [], goal });
      const ok = verifyLogikAnswers(det(right), [doc]).details[0];
      expect(ok.points).toBe(1);
      expect(ok.isCorrect).toBe(true);
      expect(ok.correctAnswer).toContain('H1 = (S1 ∨ S2) ∧ S3');
      const bad = verifyLogikAnswers(det(wrong), [doc]).details[0];
      expect(bad.points).toBeCloseTo(7 / 8);
      expect(bad.score).toBe('Schaltung: 7 von 8 Fällen richtig');
      expect(bad.userAnswer).toContain('H1 = S1 ∧ S3');
      // nichts gebaut
      expect(verifyLogikAnswers(det({ parts: io, wires: [] }), [doc]).details[0].points).toBe(0);
    });

    it('mit Zeitdiagramm: Schaltung und gezeichnete Ausgänge gegen das Soll, je zur Hälfte', () => {
      const doc = docOf({ parts: io, wires: [], goal, timing: true, steps: 8, signals: { s1: '01100000', s2: '00001100', s3: '01111110' } });
      // Soll H1 = 01101100; falsch gebaut, aber richtig gezeichnet → Schaltung 7/8, Diagramm 8/8
      const v = verifyLogikAnswers(det({ ...wrong, answers: { h1: '01101100' } }), [doc]).details[0];
      expect(v.points).toBeCloseTo((7 / 8 + 1) / 2);
      expect(v.score).toBe('Schaltung: 7 von 8 Fällen richtig · Diagramm: 8 von 8 Feldern richtig');
    });

    it('feste Teile aus der Abgabe zählen nicht – sie kommen aus dem Dokument', () => {
      const doc = docOf({ parts: io, wires: [], goal });
      // H1 als „Eingang“ ausgegeben und direkt auf 1: Der feste Ausgang bleibt ein Ausgang, die Schaltung ist offen.
      const forged = { parts: [...io.slice(0, 3), { id: 'h1', type: 'in', label: 'H1', locked: true }], wires: [] };
      expect(verifyLogikAnswers(det(forged), [doc]).details[0].points).toBe(0);
    });
  });
});
