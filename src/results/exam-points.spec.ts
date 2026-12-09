import { rescoreExam } from './exam-points';

const ka = { id: 'ka', type: 'document', content: { spec: { content: [
  { type: 'task', title: 'Umwandeln', points: 6, blocks: [{ type: 'quiz', module: 'q1' }] },
  { type: 'task', title: 'Aussagen', points: 2, blocks: [{ type: 'quiz', module: 'tf' }] },
] } } };

describe('Klassenarbeit nach Aufgabenpunkten nachrechnen', () => {
  it('aus je Frage 1 werden die Aufgabenpunkte', () => {
    const details = [
      { moduleId: 'q1', inDoc: 'ka', points: 0.5 },
      { moduleId: 'tf', inDoc: 'ka', isCorrect: true }, { moduleId: 'tf', inDoc: 'ka', isCorrect: false },
      { moduleId: 'info', informational: true },
    ];
    const next = rescoreExam({ score: 1.5, maxScore: 3, payload: { details } }, [ka]);
    expect(next).toMatchObject({ score: 4, maxScore: 8, percentage: 50, changed: true });
    expect(next.details.map((d: any) => d.pts)).toEqual([{ earned: 3, max: 6 }, { earned: 1, max: 1 }, { earned: 0, max: 1 }, undefined]);
  });

  it('ohne Aufgabenpunkte bleibt es, wie es war', () => {
    const details = [{ moduleId: 'x', isCorrect: true }, { moduleId: 'y', isCorrect: false }];
    expect(rescoreExam({ score: 1, maxScore: 2, payload: { details } }, [])).toMatchObject({ changed: false });
  });
});

describe('Klassenarbeit: Wörter ziehen anteilig, halbe Punkte abgerundet (rückwirkend)', () => {
  it('älteres „Wörter ziehen“ (nur percent) zählt anteilig', () => {
    const doc = { id: 'ka', type: 'document', content: { spec: { content: [{ type: 'task', title: 'IPv4', points: 5, blocks: [{ type: 'quiz', module: 'dtw' }] }] } } };
    const details = [{ moduleId: 'dtw', moduleType: 'dragTheWords', inDoc: 'ka', isCorrect: false, points: 0, percent: 40 }];
    expect(rescoreExam({ score: 0, maxScore: 5, payload: { details } }, [doc])).toMatchObject({ score: 2, maxScore: 5, changed: true });
  });
});

describe('Klassenarbeit: Punkte der Lehrkraft (Antwortfeld, SQL nachbessern)', () => {
  const doc = { id: 'ka3', type: 'document', content: { spec: { content: [
    { type: 'task', title: 'Relationen', points: 4, blocks: [{ type: 'lab', lab: 'antwort', id: 'b1' }] },
    { type: 'task', title: 'SQL', points: 4, blocks: [{ type: 'lab', lab: 'sql', id: 's1', preset: { solution: 'SELECT 1', check: { rows: 1 } } }] },
  ] } } };
  const details = [
    { moduleId: 'lab:b1', inDoc: 'ka3', pending: true, points: 0, moduleType: 'textAnswer' },
    { moduleId: 'lab:s1', inDoc: 'ka3', isCorrect: false, points: 0, moduleType: 'sqlLab' },
  ];
  it('offen zählt 0; Lehrkraft-Punkte absolut, auch Teilpunkte beim SQL', () => {
    expect(rescoreExam({ score: 0, maxScore: 8, payload: { details } }, [doc])).toMatchObject({ score: 0, maxScore: 8 });
    const next = rescoreExam({ score: 0, maxScore: 8, payload: { details, grading: { 'lab:b1': { earned: 3.5, comment: 'FK fehlt' }, 'lab:s1': { earned: 2 } } } }, [doc]);
    expect(next).toMatchObject({ score: 5.5, maxScore: 8 });
    expect(next.details[0]).toMatchObject({ graded: true, gradedPts: 3.5, comment: 'FK fehlt', pts: { earned: 3.5, max: 4 } });
  });
  it('volle Punkte der Lehrkraft: Antwort gilt als richtig', () => {
    const next = rescoreExam({ score: 0, maxScore: 8, payload: { details, grading: { 'lab:b1': { earned: 4 }, 'lab:s1': { earned: 0 } } } }, [doc]);
    expect(next.details[0]).toMatchObject({ isCorrect: true, graded: true });
    expect(next.details[1]).toMatchObject({ isCorrect: false });
  });
});
