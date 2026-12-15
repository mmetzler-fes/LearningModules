import { embeddedQuizIds, forStudents, hasSolutionBlocks, studentModule, withoutSolutionBlocks } from './student-view';

describe('Eingebettete Quizze eines Dokuments', () => {
  it('findet Quiz-Blöcke auch in Aufgaben und Kästen, jedes einmal', () => {
    const doc = {
      type: 'document',
      content: JSON.stringify({
        spec: {
          content: [
            { type: 'quiz', module: 'q1' },
            { type: 'task', title: 'A', blocks: [{ type: 'box', blocks: [{ type: 'quiz', module: 'q2' }, { type: 'quiz', module: 'q1' }] }] },
          ],
        },
      }),
    };
    expect(embeddedQuizIds(doc)).toEqual(['q1', 'q2']);
  });

  it('andere Modultypen betten nichts ein', () => {
    expect(embeddedQuizIds({ type: 'quiz', content: { spec: { content: [{ type: 'quiz', module: 'x' }] } } })).toEqual([]);
  });
});

describe('Lösungen für Schüler', () => {
  const spec = { content: [
    { type: 'text', text: 'Aufgabe' },
    { type: 'solution', blocks: [{ type: 'text', text: 'GEHEIM' }] },
    { type: 'task', blocks: [{ type: 'box', blocks: [{ type: 'solution', blocks: [{ type: 'text', text: 'GEHEIM' }] }, { type: 'text', text: 'bleibt' }] }] },
    { type: 'table', rows: [[{ blocks: [{ type: 'solution', blocks: [{ type: 'text', text: 'GEHEIM' }] }] }]] },
  ] };
  const doc = { id: 'd', type: 'document', content: { kind: 'arbeitsblatt', spec, legacyHtml: '<p>GEHEIM</p>' } };

  it('entfernt Lösungen überall und das alte HTML', () => {
    const out = JSON.stringify(forStudents(doc));
    expect(out).not.toContain('GEHEIM');
    expect(out).toContain('bleibt');
    expect(out).toContain('arbeitsblatt');
  });
  it('liest gespeicherten JSON-Text', () => {
    expect(JSON.stringify(forStudents({ ...doc, content: JSON.stringify(doc.content) }))).not.toContain('GEHEIM');
  });
  it('freigegebene Lösung bleibt, das alte HTML nicht', () => {
    const out = JSON.stringify(studentModule((m) => m.id === 'd')(doc));
    expect(out.match(/GEHEIM/g)).toHaveLength(3);
    expect(out).not.toContain('legacyHtml');
  });
  it('gilt auch für Untermodule', () => {
    expect(JSON.stringify(forStudents({ id: 'r', type: 'x', subModules: [doc] }))).not.toContain('GEHEIM');
  });
  it('lässt sich direkt an map geben', () => {
    expect(JSON.stringify([doc].map(forStudents))).not.toContain('GEHEIM');
  });
  it('erkennt Dokumente mit Lösung', () => {
    expect(hasSolutionBlocks(doc)).toBe(true);
    expect(hasSolutionBlocks({ type: 'document', content: { spec: withoutSolutionBlocks(spec) } })).toBe(false);
    expect(hasSolutionBlocks({ type: 'text', content: { spec } })).toBe(false);
  });
  it('Audio Recorder weiter ohne Zugang', () => {
    const out: any = forStudents({ type: 'audioRecorder', content: { uploadUrl: 'u', uploadPassword: 'p', a: 1 } });
    expect(out.content).toEqual({ a: 1, uploadConfigured: true });
  });
});

describe('SQL-Labor: Musterlösung ist eine Lösung', () => {
  const lab = { type: 'lab', lab: 'sql', id: 'l1', preset: { db: 'kino_1', solution: 'SELECT * FROM kinofilme', check: { v: 1, cols: 10, rows: 9 } } };
  const doc = { id: 'd1', type: 'document', content: { spec: { content: [{ type: 'task', blocks: [lab] }] } } };

  it('für Schüler ohne preset.solution, der Fingerabdruck (check) bleibt', () => {
    const seen = forStudents(doc).content.spec.content[0].blocks[0];
    expect(seen.preset.solution).toBeUndefined();
    expect(seen.preset.check).toEqual({ v: 1, cols: 10, rows: 9 });
    expect(seen.preset.db).toBe('kino_1');
  });

  it('mit 💡 (freigegeben) bleibt sie; zählt als Lösung (💡 erscheint)', () => {
    expect(studentModule(() => true)(doc).content.spec.content[0].blocks[0].preset.solution).toBe('SELECT * FROM kinofilme');
    expect(hasSolutionBlocks(doc)).toBe(true);
    expect(hasSolutionBlocks({ type: 'document', content: { spec: { content: [{ ...lab, preset: { db: 'kino_1' } }] } } })).toBe(false);
  });
});

describe('Struktogramm / PAP', () => {
  const block = { type: 'lab', lab: 'struktogramm', id: 's1', preset: { fest: true, tree: [{ id: 'b1', type: 'cmd', text: '', gap: true }], solution: { tree: [{ id: 'b1', type: 'cmd', text: 'summe = 0' }] } } };
  it('Schüler bekommen die Musterlösung (Bausteine) erst mit 💡', () => {
    const doc = { type: 'document', content: { spec: { content: [block] } } };
    expect(hasSolutionBlocks(doc)).toBe(true);
    expect(JSON.stringify(forStudents(doc))).not.toContain('summe = 0');
    expect(JSON.stringify(studentModule(() => true)(doc))).toContain('summe = 0');
  });
});
