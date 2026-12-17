import { examTasks } from './exam-tasks';

const doc = (content: any[], id = 'd1') => ({ id, content: { kind: 'klassenarbeit', spec: { content } } });

describe('examTasks', () => {
  it('ordnet Antworten der Aufgabe mit Nummer wie im Blatt zu, Lösungen bleiben draußen', () => {
    const { tasks, byModule } = examTasks([doc([
      { type: 'section', text: 'Datenbanken' },
      { type: 'task', title: 'ERM' },
      { type: 'text', text: 'Ein Ferienzentrum …' },
      { type: 'subtask', title: 'Zeichnen Sie.', points: 8 },
      { type: 'text', text: 'Hinweis' },
      { type: 'lab', id: 'z', lab: 'zeichnung' },
      { type: 'solution', blocks: [{ type: 'text', text: 'GEHEIM' }] },
      { type: 'subtask', title: 'Relationen', points: 4 },
      { type: 'quiz', module: 'q1' },
      { type: 'section', text: 'Ohne Antwort' },
    ])]);
    expect(tasks.map((t) => [t.no, t.title, t.points])).toEqual([['1.', 'Datenbanken', null], ['1.1', 'ERM', null], ['1.1.1', 'Zeichnen Sie.', 8], ['1.1.2', 'Relationen', 4]]);
    expect(byModule).toEqual({ 'lab:z': tasks[2].key, q1: tasks[3].key });
    expect(tasks[3].parent).toBe(tasks[1].key);
    expect(tasks[1].blocks).toEqual([{ type: 'text', text: 'Ein Ferienzentrum …' }]);
    expect(JSON.stringify(tasks)).not.toContain('GEHEIM');
  });

  it('verschachtelte Aufgaben, Tabellen und Lösungen in Kästen', () => {
    const { tasks, byModule } = examTasks([doc([
      { type: 'task', title: 'A', text: 'Einleitung', blocks: [
        { type: 'table', header: ['Frage', 'SQL'], rows: [['Wie viele?', { blocks: [{ type: 'lab', id: 's', lab: 'sql' }] }]] },
        { type: 'box', blocks: [{ type: 'text', text: 'im Kasten' }, { type: 'solution', text: 'GEHEIM' }] },
        { type: 'table', rows: [['1', '2']] },
      ] },
    ])]);
    expect(byModule['lab:s']).toBe(tasks[0].key);
    expect(tasks[0].no).toBe('1.1');
    expect(tasks[0].blocks.map((b) => b.text ?? b.type)).toEqual(['Einleitung', 'Frage', 'SQL', 'Wie viele?', 'im Kasten', 'table']);
  });

  it('einfache Überschriften gelten nur, wenn es keine Aufgaben gibt; kaputter Inhalt liefert nichts', () => {
    const r = examTasks([doc([{ type: 'heading', text: 'Aufgabe 1' }, { type: 'quiz', module: 'q' }])]);
    expect(r.tasks).toMatchObject([{ no: '', title: 'Aufgabe 1' }]);
    expect(examTasks([{ id: 'x', content: '{' }, null])).toEqual({ tasks: [], byModule: {} });
  });
});
